import argparse
import json
import random
import shutil
import zipfile
from pathlib import Path, PurePosixPath

import numpy as np
import torch
from PIL import Image
from torch import nn
from torch.nn import functional as F
from torch.utils.data import DataLoader, Dataset


BASE = Path(__file__).parent
DATA_DIR = BASE / "data" / "garment-mask-prototype"
MODEL_PATH = BASE / "models" / "garment-mask-prototype.pt"
METRICS_PATH = BASE / "models" / "garment-mask-metrics.json"
DEFAULT_SIZE = 64


def collect_pairs(zip_path, split_name, edge_folder, mask_folder):
    with zipfile.ZipFile(zip_path) as archive:
        edge_entries = {}
        mask_entries = {}

        for entry in archive.infolist():
            path = PurePosixPath(entry.filename)
            if entry.is_dir() or len(path.parts) != 3 or path.parts[0] != split_name:
                continue
            if path.suffix.lower() not in {".jpg", ".jpeg", ".png"}:
                continue
            if path.parts[1] == edge_folder:
                edge_entries[path.name] = entry
            elif path.parts[1] == mask_folder:
                mask_entries[path.name] = entry

        pairs = sorted(set(edge_entries) & set(mask_entries))
        if not pairs:
            raise ValueError(
                f"No matching {edge_folder}/{mask_folder} image pairs found in {zip_path}."
            )

        return [
            (edge_entries[name], mask_entries[name])
            for name in pairs
        ]


def extract_split(zip_path, split_name, edge_folder, mask_folder, output_dir, limit=0, seed=7):
    pairs = collect_pairs(zip_path, split_name, edge_folder, mask_folder)
    if limit and len(pairs) > limit:
        pairs = sorted(
            random.Random(seed).sample(pairs, limit),
            key=lambda pair: pair[0].filename,
        )
    edge_dir = output_dir / "edge"
    mask_dir = output_dir / "mask"
    edge_dir.mkdir(parents=True, exist_ok=True)
    mask_dir.mkdir(parents=True, exist_ok=True)

    with zipfile.ZipFile(zip_path) as archive:
        for edge_entry, mask_entry in pairs:
            for entry, destination in (
                (edge_entry, edge_dir / Path(edge_entry.filename).name),
                (mask_entry, mask_dir / Path(mask_entry.filename).name),
            ):
                with archive.open(entry) as source, destination.open("wb") as target:
                    shutil.copyfileobj(source, target)

    return edge_dir, mask_dir, [edge_entry.filename.rsplit("/", 1)[-1] for edge_entry, _ in pairs]


class EdgeMaskDataset(Dataset):
    def __init__(self, edge_dir, mask_dir, image_size, limit=0, seed=7, names=None):
        edge_files = {path.name: path for path in edge_dir.glob("*") if path.is_file()}
        mask_files = {path.name: path for path in mask_dir.glob("*") if path.is_file()}
        names = sorted(set(edge_files) & set(mask_files)) if names is None else sorted(set(names))
        names = [name for name in names if name in edge_files and name in mask_files]
        if limit and len(names) > limit:
            names = sorted(random.Random(seed).sample(names, limit))
        if not names:
            raise ValueError(f"No matching edge/mask pairs found in {edge_dir} and {mask_dir}.")
        self.pairs = [(edge_files[name], mask_files[name]) for name in names]
        self.image_size = image_size

    def __len__(self):
        return len(self.pairs)

    def __getitem__(self, index):
        edge_path, mask_path = self.pairs[index]
        edge = Image.open(edge_path).convert("L").resize(
            (self.image_size, self.image_size), Image.Resampling.BILINEAR
        )
        mask = Image.open(mask_path).convert("L").resize(
            (self.image_size, self.image_size), Image.Resampling.NEAREST
        )
        edge_tensor = torch.from_numpy(np.asarray(edge, dtype=np.float32).copy() / 255.0)
        mask_array = (np.asarray(mask, dtype=np.uint8) > 127).astype(np.float32)
        mask_tensor = torch.from_numpy(mask_array.copy())
        return edge_tensor.unsqueeze(0), mask_tensor.unsqueeze(0)


def conv_block(input_channels, output_channels):
    return nn.Sequential(
        nn.Conv2d(input_channels, output_channels, kernel_size=3, padding=1),
        nn.ReLU(inplace=True),
        nn.Conv2d(output_channels, output_channels, kernel_size=3, padding=1),
        nn.ReLU(inplace=True),
    )


class GarmentMaskNet(nn.Module):
    def __init__(self):
        super().__init__()
        self.enc1 = conv_block(1, 8)
        self.enc2 = conv_block(8, 16)
        self.enc3 = conv_block(16, 24)
        self.bottleneck = conv_block(24, 32)
        self.dec3 = conv_block(32 + 24, 24)
        self.dec2 = conv_block(24 + 16, 16)
        self.dec1 = conv_block(16 + 8, 8)
        self.output = nn.Conv2d(8, 1, kernel_size=1)
        self.pool = nn.MaxPool2d(2)

    def forward(self, inputs):
        enc1 = self.enc1(inputs)
        enc2 = self.enc2(self.pool(enc1))
        enc3 = self.enc3(self.pool(enc2))
        encoded = self.bottleneck(self.pool(enc3))
        decoded = F.interpolate(encoded, size=enc3.shape[-2:], mode="bilinear", align_corners=False)
        decoded = self.dec3(torch.cat((decoded, enc3), dim=1))
        decoded = F.interpolate(decoded, size=enc2.shape[-2:], mode="bilinear", align_corners=False)
        decoded = self.dec2(torch.cat((decoded, enc2), dim=1))
        decoded = F.interpolate(decoded, size=enc1.shape[-2:], mode="bilinear", align_corners=False)
        decoded = self.dec1(torch.cat((decoded, enc1), dim=1))
        return self.output(decoded)


def evaluate(model, loader, device):
    model.eval()
    intersection = 0
    union = 0
    predicted_pixels = 0
    target_pixels = 0
    correct_pixels = 0
    total_pixels = 0

    with torch.no_grad():
        for edges, masks in loader:
            edges = edges.to(device)
            masks = masks.to(device)
            predicted = torch.sigmoid(model(edges)) >= 0.5
            target = masks >= 0.5
            intersection += int((predicted & target).sum().item())
            union += int((predicted | target).sum().item())
            predicted_pixels += int(predicted.sum().item())
            target_pixels += int(target.sum().item())
            correct_pixels += int((predicted == target).sum().item())
            total_pixels += target.numel()

    epsilon = 1e-8
    return {
        "iou": intersection / (union + epsilon),
        "dice": (2 * intersection) / (predicted_pixels + target_pixels + epsilon),
        "pixel_accuracy": correct_pixels / max(total_pixels, 1),
    }


def main():
    parser = argparse.ArgumentParser(
        description="Train and evaluate a garment edge-to-silhouette segmentation prototype."
    )
    parser.add_argument("--train-zip", type=Path, required=True)
    parser.add_argument("--test-zip", type=Path, required=True)
    parser.add_argument("--epochs", type=int, default=3)
    parser.add_argument("--batch-size", type=int, default=16)
    parser.add_argument("--image-size", type=int, default=DEFAULT_SIZE)
    parser.add_argument("--max-train-samples", type=int, default=2048)
    parser.add_argument("--max-test-samples", type=int, default=0)
    parser.add_argument("--seed", type=int, default=7)
    parser.add_argument("--data-dir", type=Path, default=DATA_DIR)
    parser.add_argument("--model-path", type=Path, default=MODEL_PATH)
    args = parser.parse_args()

    if (
        args.epochs < 1
        or args.batch_size < 1
        or args.image_size < 16
        or args.max_train_samples < 0
        or args.max_test_samples < 0
    ):
        parser.error(
            "epochs and batch-size must be positive, image-size at least 16, "
            "and sample limits non-negative."
        )
    if not args.train_zip.is_file() or not args.test_zip.is_file():
        parser.error("Both ZIP file paths must exist.")

    random.seed(args.seed)
    np.random.seed(args.seed)
    torch.manual_seed(args.seed)
    if torch.cuda.is_available():
        torch.cuda.manual_seed_all(args.seed)

    train_edges, train_masks, train_names = extract_split(
        args.train_zip,
        "Train",
        "train_edge",
        "train_color",
        args.data_dir / "train",
        args.max_train_samples,
        args.seed,
    )
    test_edges, test_masks, test_names = extract_split(
        args.test_zip,
        "Test",
        "test_edge",
        "test_clothes",
        args.data_dir / "test",
        args.max_test_samples,
        args.seed,
    )
    train_set = EdgeMaskDataset(train_edges, train_masks, args.image_size, names=train_names)
    test_set = EdgeMaskDataset(test_edges, test_masks, args.image_size, names=test_names)
    train_loader = DataLoader(train_set, batch_size=args.batch_size, shuffle=True, num_workers=0)
    test_loader = DataLoader(test_set, batch_size=args.batch_size, shuffle=False, num_workers=0)
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    model = GarmentMaskNet().to(device)
    optimizer = torch.optim.Adam(model.parameters(), lr=0.001)
    loss_function = nn.BCEWithLogitsLoss()

    print(f"Training on {len(train_set)} pairs; evaluating on {len(test_set)} test pairs ({device}).")
    for epoch in range(1, args.epochs + 1):
        model.train()
        loss_total = 0.0
        for edges, masks in train_loader:
            edges = edges.to(device)
            masks = masks.to(device)
            optimizer.zero_grad(set_to_none=True)
            loss = loss_function(model(edges), masks)
            loss.backward()
            optimizer.step()
            loss_total += loss.item() * edges.size(0)
        print(f"Epoch {epoch}/{args.epochs} loss={loss_total / len(train_set):.4f}")

    metrics = evaluate(model, test_loader, device)
    args.model_path.parent.mkdir(parents=True, exist_ok=True)
    torch.save(
        {
            "state_dict": model.cpu().state_dict(),
            "image_size": args.image_size,
            "task": "garment-edge-to-silhouette",
        },
        args.model_path,
    )
    METRICS_PATH.parent.mkdir(parents=True, exist_ok=True)
    METRICS_PATH.write_text(
        json.dumps(
            {
                "task": "garment-edge-to-silhouette",
                "train_pairs": len(train_set),
                "test_pairs": len(test_set),
                "image_size": args.image_size,
                "metrics": metrics,
            },
            indent=2,
        ),
        encoding="utf-8",
    )
    print(f"Test metrics: {json.dumps(metrics, sort_keys=True)}")
    print(f"Saved model: {args.model_path}")
    print(f"Saved metrics: {METRICS_PATH}")


if __name__ == "__main__":
    main()

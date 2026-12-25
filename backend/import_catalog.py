import argparse
import json
import os
import urllib.parse
import urllib.request
from io import BytesIO
from pathlib import Path

from PIL import Image

from catalog_cutouts import CatalogCutoutGenerator


BASE = Path(__file__).parent
ASSET_DIR = BASE / "catalog_assets"
SOURCE_DIR = BASE / "catalog_sources"
MANIFEST_PATH = BASE / "catalog_items.json"
DATASET = "ashraq/fashion-product-images-small"
DATASET_URL = "https://www.kaggle.com/datasets/paramaggarwal/fashion-product-images-small"
MAX_CATALOG_ITEMS = 100
MAX_IMPORTED_ITEMS = MAX_CATALOG_ITEMS
PAGE_SIZE = 100


def request_json(url):
    request = urllib.request.Request(
        url,
        headers={"User-Agent": "ModeMirror-local-prototype/1.0 (catalog import)"},
    )
    with urllib.request.urlopen(request, timeout=40) as response:
        return json.load(response)


def fetch_gender_rows(offset):
    query = urllib.parse.urlencode(
        {
            "dataset": DATASET,
            "config": "default",
            "split": "train",
            "offset": offset,
            "length": PAGE_SIZE,
        }
    )
    response = request_json(f"https://datasets-server.huggingface.co/rows?{query}")
    return [record["row"] for record in response.get("rows", [])]


def is_upper_body_row(row):
    image = row.get("image")
    return (
        row.get("gender") in {"Men", "Women"}
        and row.get("masterCategory") == "Apparel"
        and row.get("subCategory") == "Topwear"
        and isinstance(row.get("articleType"), str)
        and row["articleType"] not in {"Dresses", "Dupatta"}
        and isinstance(image, dict)
        and bool(image.get("src"))
    )


def import_catalog(per_gender):
    remaining = min(per_gender * 2, MAX_IMPORTED_ITEMS)
    per_gender = min(per_gender, remaining // 2)
    selected = {"Men": [], "Women": []}
    offset = 0

    while min(len(selected["Men"]), len(selected["Women"])) < per_gender:
        rows = fetch_gender_rows(offset)
        if not rows:
            break
        for row in rows:
            gender = row.get("gender")
            if (
                is_upper_body_row(row)
                and len(selected[gender]) < per_gender
            ):
                selected[gender].append(row)
        offset += len(rows)

    if any(len(rows) < per_gender for rows in selected.values()):
        raise RuntimeError(
            "The public dataset did not return enough Men/Women upper-body rows "
            f"(Men={len(selected['Men'])}, Women={len(selected['Women'])}, needed={per_gender} each)."
        )

    ASSET_DIR.mkdir(parents=True, exist_ok=True)
    SOURCE_DIR.mkdir(parents=True, exist_ok=True)
    cutout_generator = CatalogCutoutGenerator()
    items = []
    for gender in ("Women", "Men"):
        for row in selected[gender]:
            item_id = f"catalog-{gender.lower()}-{row['id']}"
            filename = f"{item_id}.png"
            source_filename = f"{item_id}.jpg"
            request = urllib.request.Request(
                row["image"]["src"],
                headers={"User-Agent": "ModeMirror-local-prototype/1.0 (catalog import)"},
            )
            with urllib.request.urlopen(request, timeout=40) as response:
                image_bytes = response.read(5 * 1024 * 1024 + 1)
            if len(image_bytes) > 5 * 1024 * 1024:
                raise ValueError(f"Dataset image {row['id']} exceeded the 5 MB limit.")
            with Image.open(BytesIO(image_bytes)) as image:
                image.verify()
            with Image.open(BytesIO(image_bytes)) as image:
                cutout = cutout_generator.create(image, row["articleType"])
            (SOURCE_DIR / source_filename).write_bytes(image_bytes)
            cutout.save(ASSET_DIR / filename, optimize=True)

            items.append(
                {
                    "id": item_id,
                    "name": row["productDisplayName"],
                    "category": row["articleType"],
                    "file": filename,
                    "kind": "upper_body",
                    "subCategory": "Topwear",
                    "gender": gender,
                    "image": f"/catalog/{filename}",
                    "sourceImage": source_filename,
                    "source": DATASET_URL,
                    "sourceId": row["id"],
                    "license": "MIT (as declared on the Kaggle dataset page)",
                    "sourceAuthor": "Param Aggarwal",
                }
            )

    if len(items) > MAX_CATALOG_ITEMS:
        raise ValueError("Imported catalog would exceed the 100-item limit.")
    temporary_manifest = MANIFEST_PATH.with_suffix(".json.tmp")
    temporary_manifest.write_text(json.dumps(items, indent=2), encoding="utf-8")
    os.replace(temporary_manifest, MANIFEST_PATH)
    return len(items)


def main():
    parser = argparse.ArgumentParser(
        description="Import a balanced, cutout upper-body Men/Women catalog from Fashion Product Images (Small)."
    )
    parser.add_argument("--per-gender", type=int, default=47)
    args = parser.parse_args()
    if args.per_gender < 1 or args.per_gender > MAX_IMPORTED_ITEMS // 2:
        parser.error(f"--per-gender must be between 1 and {MAX_IMPORTED_ITEMS // 2}.")
    count = import_catalog(args.per_gender)
    print(
        f"Imported {count} product images ({count // 2} per gender). "
        f"Total upper-body catalog size: {count}/{MAX_CATALOG_ITEMS}."
    )


if __name__ == "__main__":
    main()

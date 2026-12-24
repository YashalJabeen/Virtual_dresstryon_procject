import tempfile
import unittest
import zipfile
from pathlib import Path

import torch

from train_prototype import GarmentMaskNet, collect_pairs


class TrainingPipelineTests(unittest.TestCase):
    def test_collect_pairs_uses_matching_edge_and_mask_names_only(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            archive_path = Path(temp_dir) / "train.zip"
            with zipfile.ZipFile(archive_path, "w") as archive:
                archive.writestr("Train/train_edge/000001_1.jpg", b"edge")
                archive.writestr("Train/train_color/000001_1.jpg", b"mask")
                archive.writestr("Train/train_edge/000002_1.jpg", b"unpaired edge")
                archive.writestr("Train/train_color/000003_1.jpg", b"unpaired mask")
                archive.writestr("Train/.cache/train_edge/000004_1.jpg", b"cache")

            pairs = collect_pairs(archive_path, "Train", "train_edge", "train_color")

            self.assertEqual(len(pairs), 1)
            self.assertEqual(pairs[0][0].filename, "Train/train_edge/000001_1.jpg")
            self.assertEqual(pairs[0][1].filename, "Train/train_color/000001_1.jpg")

    def test_model_returns_a_mask_logit_for_each_input_pixel(self):
        model = GarmentMaskNet()
        output = model(torch.zeros((2, 1, 64, 64)))

        self.assertEqual(tuple(output.shape), (2, 1, 64, 64))


if __name__ == "__main__":
    unittest.main()

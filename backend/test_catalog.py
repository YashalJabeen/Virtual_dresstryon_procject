import unittest
from collections import Counter

import main


class CatalogTests(unittest.TestCase):
    def test_collection_contains_both_genders_and_never_exceeds_limit(self):
        items = main.dresses()
        genders = Counter(item["gender"] for item in items)

        self.assertLessEqual(len(items), main.MAX_CATALOG_ITEMS)
        self.assertGreater(genders["Men"], 0)
        self.assertGreater(genders["Women"], 0)

    def test_all_catalog_image_paths_exist(self):
        for item in main.CATALOG:
            asset_dir = main.CATALOG_ASSET_DIR if item.get("source") else main.DRESS_DIR
            self.assertTrue((asset_dir / item["file"]).is_file(), item["file"])


if __name__ == "__main__":
    unittest.main()

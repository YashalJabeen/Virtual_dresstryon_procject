import unittest
from collections import Counter

import main
from import_catalog import is_upper_body_row
from PIL import Image
from starlette.routing import Mount


class CatalogTests(unittest.TestCase):
    def test_collection_contains_both_genders_and_never_exceeds_limit(self):
        items = main.dresses()
        genders = Counter(item["gender"] for item in items)

        self.assertLessEqual(len(items), main.MAX_CATALOG_ITEMS)
        self.assertGreater(genders["Men"], 0)
        self.assertGreater(genders["Women"], 0)
        self.assertTrue(all(item["kind"] == "upper_body" for item in items))
        self.assertTrue(all(item["subCategory"] == "Topwear" for item in items))
        self.assertTrue(all(item["category"] not in {"Dresses", "Dupatta"} for item in items))
        self.assertTrue(all(item["image"].startswith("/catalog/") for item in items))

    def test_all_catalog_image_paths_exist(self):
        for item in main.CATALOG:
            self.assertTrue((main.CATALOG_ASSET_DIR / item["file"]).is_file(), item["file"])

    def test_imported_cutouts_are_transparent_uniformly_framed_and_keep_sources(self):
        imported = [item for item in main.CATALOG if item.get("source")]
        self.assertTrue(imported)

        for item in imported:
            image_path = main.CATALOG_ASSET_DIR / item["file"]
            original_path = main.CATALOG_SOURCE_DIR / item["sourceImage"]
            with Image.open(image_path) as image:
                self.assertEqual(image.mode, "RGBA", item["file"])
                self.assertEqual(image.size, (300, 400), item["file"])
                alpha = image.getchannel("A")
                self.assertEqual(alpha.getextrema()[0], 0, item["file"])
                self.assertGreater(alpha.getextrema()[1], 0, item["file"])
            self.assertTrue(original_path.is_file(), item["file"])

    def test_only_cutouts_and_tryon_results_are_web_served(self):
        mounts = {
                route.path
                for route in main.app.routes
                if isinstance(route, Mount)
        }

        self.assertIn("/catalog", mounts)
        self.assertIn("/static/results", mounts)
        self.assertNotIn("/static", mounts)
        self.assertTrue(all(path.suffix.lower() == ".png" for path in main.CATALOG_ASSET_DIR.iterdir()))

    def test_import_filter_accepts_only_supported_upper_body_products(self):
        shirt = {
                "gender": "Men",
                "masterCategory": "Apparel",
                "subCategory": "Topwear",
                "articleType": "Shirts",
                "image": {"src": "https://example.test/shirt.jpg"},
        }
        self.assertTrue(is_upper_body_row(shirt))
        self.assertFalse(is_upper_body_row({**shirt, "subCategory": "Other"}))
        self.assertFalse(is_upper_body_row({**shirt, "articleType": "Dresses"}))
        self.assertFalse(is_upper_body_row({**shirt, "articleType": "Dupatta"}))
        self.assertFalse(is_upper_body_row({**shirt, "image": None}))


if __name__ == "__main__":
    unittest.main()

import importlib.util
import pathlib
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location("publish_data", ROOT / "tools" / "publish-data.py")
PUBLISH = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(PUBLISH)


class PublicSnapshotTests(unittest.TestCase):
    def test_private_notebook_and_writing_are_excluded(self):
        source = {
            "app": "shelf-marks",
            "books": [{
                "id": "b1", "title": "A Book", "author": "An Author",
                "notes": "A private note that should never appear in public data.",
                "review": "A private review that should never appear in public data.",
            }],
            "notebook": [{
                "id": "n1", "title": "Private diary title",
                "body": "A private diary passage that must not be published.",
            }],
            "settingsTextStyles": {"secret": "private"},
            "layouts": [{
                "id": "home",
                "sections": [
                    {"id": "public", "type": "hero", "title": "Welcome"},
                    {"id": "private", "type": "notebookFeature", "body": "private section"},
                ],
            }],
            "canvas": [],
            "assets": [],
        }
        public = PUBLISH.public_snapshot(source)
        PUBLISH.verify_public_snapshot(source, public)
        self.assertNotIn("notebook", public)
        self.assertNotIn("settingsTextStyles", public)
        self.assertNotIn("notes", public["books"][0])
        self.assertNotIn("review", public["books"][0])
        self.assertEqual([s["id"] for s in public["layouts"][0]["sections"]], ["public"])

    def test_private_writing_duplicated_into_public_layout_is_rejected(self):
        private_text = "This is a long private journal passage that should never be duplicated."
        source = {
            "app": "shelf-marks",
            "books": [{"id": "b1", "title": "A Book", "notes": private_text}],
            "layouts": [{"id": "home", "sections": [
                {"id": "hero", "type": "hero", "description": private_text}
            ]}],
            "canvas": [],
            "assets": [],
        }
        public = PUBLISH.public_snapshot(source)
        with self.assertRaisesRegex(ValueError, "private writing"):
            PUBLISH.verify_public_snapshot(source, public)

    def test_private_page_is_not_published(self):
        source = {
            "app": "shelf-marks", "books": [],
            "layouts": [{"id": "notebook", "sections": [{"id": "s", "type": "hero"}]}],
            "canvas": [], "assets": [],
        }
        public = PUBLISH.public_snapshot(source)
        self.assertEqual(public["layouts"], [])
        PUBLISH.verify_public_snapshot(source, public)

    def test_wrong_app_is_rejected(self):
        with self.assertRaisesRegex(ValueError, "valid Shelf Marks backup"):
            PUBLISH.public_snapshot({"app": "other", "books": []})


if __name__ == "__main__":
    unittest.main()

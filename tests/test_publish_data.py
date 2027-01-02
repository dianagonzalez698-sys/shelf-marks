import importlib.util
import pathlib
import unittest
import tempfile
import shutil
from unittest.mock import patch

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

    def test_artwork_referenced_only_by_private_section_is_excluded(self):
        source = {
            "app": "shelf-marks",
            "books": [],
            "layouts": [{
                "id": "home",
                "sections": [
                    {"id": "public", "type": "hero", "title": "Welcome"},
                    {"id": "private", "type": "journalEntries", "assetId": "private-art"},
                ],
            }],
            "canvas": [],
            "assets": [{"id": "private-art", "kind": "artwork", "dataUrl": "data:image/png;base64,AAAA"}],
        }
        public = PUBLISH.public_snapshot(source)
        self.assertEqual(public["assets"], [])
        self.assertEqual([s["id"] for s in public["layouts"][0]["sections"]], ["public"])
        PUBLISH.verify_public_snapshot(source, public)

    def test_wrong_app_is_rejected(self):
        with self.assertRaisesRegex(ValueError, "valid Shelf Marks backup"):
            PUBLISH.public_snapshot({"app": "other", "books": []})


    def test_count_reduction_guard_detects_only_decreases(self):
        reductions = PUBLISH.count_reductions(
            {"books": [1, 2, 3], "words": [1], "layouts": [1, 2]},
            {"books": [1, 2, 3, 4], "words": [], "layouts": [1]},
        )
        self.assertEqual(reductions, {"words": (1, 0), "layouts": (2, 1)})

    def test_public_output_replacement_restores_old_output_on_failure(self):
        with tempfile.TemporaryDirectory() as root:
            staged = pathlib.Path(root) / "staged"
            repo = pathlib.Path(root) / "repo"
            (staged / "assets" / "published").mkdir(parents=True)
            (staged / "data").mkdir(parents=True)
            (repo / "assets" / "published").mkdir(parents=True)
            (repo / "data").mkdir(parents=True)
            (staged / "assets" / "published" / "new.txt").write_text("new")
            (staged / "data" / "published.json").write_text("new-data")
            (staged / "data" / "published-theme.css").write_text("new-theme")
            old_file = repo / "assets" / "published" / "old.txt"
            old_file.write_text("old")
            original_move = shutil.move
            calls = {"count": 0}

            def fail_second_move(src, dst, *args, **kwargs):
                calls["count"] += 1
                if calls["count"] == 2:
                    raise OSError("simulated replacement failure")
                return original_move(src, dst, *args, **kwargs)

            with patch.object(PUBLISH.shutil, "move", side_effect=fail_second_move):
                with self.assertRaisesRegex(OSError, "simulated replacement failure"):
                    PUBLISH.replace_public_outputs(str(staged), str(repo))

            self.assertTrue(old_file.exists())
            self.assertEqual(old_file.read_text(), "old")
            self.assertFalse((repo / "data" / "published.json").exists())

if __name__ == "__main__":
    unittest.main()

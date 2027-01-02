import pathlib
import re
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]


class ServiceWorkerPrecacheTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        source = (ROOT / "sw.js").read_text(encoding="utf-8")
        match = re.search(r"const SHELL = \[(.*?)\];", source, re.S)
        if not match:
            raise AssertionError("Could not find the service-worker SHELL list")
        cls.paths = re.findall(r"'(\./[^']+)'", match.group(1))

    def test_every_javascript_module_is_precached(self):
        precached = {path.removeprefix("./") for path in self.paths}
        modules = {
            path.relative_to(ROOT).as_posix()
            for path in (ROOT / "js").rglob("*.js")
        }
        self.assertEqual(modules - precached, set(), "JavaScript modules missing from the offline shell")

    def test_every_precache_file_exists(self):
        missing = []
        for relative in self.paths:
            path = (ROOT / relative.removeprefix("./")).resolve()
            if relative == "./":
                continue
            if not path.is_file():
                missing.append(relative)
        self.assertEqual(missing, [], "Service-worker shell contains missing paths")


if __name__ == "__main__":
    unittest.main()

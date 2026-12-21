import stat
import tempfile
import unittest
from pathlib import Path
from zipfile import ZipFile, ZipInfo

from tools.validation.preview import REQUIRED, stage


class PreviewArchive(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.archive = Path(temp.name) / "site.zip"
        self.public = Path(temp.name) / "public"

    def build(self, *extra):
        with ZipFile(self.archive, "w") as archive:
            for name in [*REQUIRED, "CNAME", ".nojekyll", "assets/", *extra]:
                archive.writestr(name, b"content")

    def test_preserve_static_assets_without_production_metadata(self):
        assets = ["assets/fonts/name.woff2", "assets/print-worker-R6XS.js",
                  "vendor/three.js", "machines/example.glb"]
        self.build(*assets)
        stage(self.archive, self.public)
        files = {str(f.relative_to(self.public)): f.read_bytes()
                 for f in self.public.rglob("*") if f.is_file()}
        self.assertEqual(files, dict.fromkeys([*assets, *REQUIRED], b"content"))

    def test_reject_untrusted_paths_before_extraction(self):
        link = ZipInfo("assets/linked.js")
        link.external_attr = (stat.S_IFLNK | 0o777) << 16
        for entry in ["../outside", "/tmp/file.js", "assets/../file.js", "assets/evil\\name.js",
                      "_worker.js", "_worker.js/index.js", "functions/index.js", "_redirects",
                      "_routes.json", "_headers", ".env", "wrangler.toml", "package.json",
                      "assets/WORKSHOP.js", link]:
            with self.subTest(entry=entry):
                self.build(entry)
                with self.assertRaises(ValueError):
                    stage(self.archive, self.public)
                self.assertFalse(self.public.exists())


if __name__ == "__main__":
    unittest.main()

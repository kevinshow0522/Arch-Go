"""在临时目录里核对独立 SVG 及内容文件到放映、打印的衔接。"""
import base64
import json
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import unittest
from xml.etree import ElementTree

KIT = Path(__file__).resolve().parents[1]


class DrawingExport(unittest.TestCase):
    def test_deck(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp)
            subprocess.run([sys.executable, KIT / "scripts/build.py", out, "--svg",
                            "--palette", "hanada"], check=True)
            figures = out / "figures"
            self.assertEqual({p.stem for p in figures.glob("*.svg")},
                             {"loc", "tra", "s1", "s2", "s3", "s4", "plan", "flow", "sect", "cut", "chart"})
            for path in figures.glob("*.svg"):
                with self.subTest(figure=path.name):
                    text = path.read_text(encoding="utf-8")
                    root = ElementTree.fromstring(text)
                    self.assertEqual(root.get("viewBox"), "0 0 1800 1200")
                    ids = [e.get("id") for e in root.iter() if e.get("id")]
                    self.assertEqual(len(ids), len(set(ids)))
                    self.assertIn("base", ids)
                    self.assertGreaterEqual(len(root.findall("{*}g[@id]")), 2)
                    refs = re.findall(r'(?:url\(#|href="#)([^")]+)', text)
                    self.assertFalse(set(refs) - set(ids))
                    if path.stem in ("tra", "loc"):
                        name = "dist.jpg" if path.stem == "tra" else "city.jpg"
                        image = root.find(".//{*}image").get("href")
                        self.assertTrue(image.startswith("data:image/jpeg;base64,"))
                        self.assertEqual(base64.b64decode(image.split(",")[1]), (KIT / "assets/base" / name).read_bytes())
            self.assertIn("#006284", (figures / "chart.svg").read_text(encoding="utf-8"))

            example = json.loads((KIT / "examples/内容.json").read_text(encoding="utf-8"))
            example["accent"] = "#006284"
            content = out / "内容.json"
            content.write_text(json.dumps(example), encoding="utf-8")
            deck = out / "展示.html"
            subprocess.run([sys.executable, KIT.parent / "scripts/build_deck.py", content, deck], check=True)
            html = deck.read_text(encoding="utf-8")
            self.assertIn('id="f1-walk" data-step="1"', html)
            self.assertIn('id="f1-compass" data-pin="br"', html)
            self.assertIn('viewBox="108 72 1584 1056"', html)
            self.assertEqual(html.count('data-print-of="1"'), 2)
            self.assertNotIn('href="base/', html)


if __name__ == "__main__":
    unittest.main()

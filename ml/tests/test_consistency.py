"""Checks that need no TensorFlow, dataset or GPU. Run from the repo root:

    python -m unittest discover -s ml/tests -v

The training and prediction scripts themselves are not executed here (they need the Kaggle
dataset and TensorFlow).
"""
import ast
import json
import py_compile
import re
import tempfile
import unittest
from pathlib import Path

ML = Path(__file__).resolve().parents[1]
SCRIPTS = sorted(ML.glob("*.py"))


def string_literals(path):
    tree = ast.parse(path.read_text(encoding="utf-8"), filename=str(path))
    return [n.value for n in ast.walk(tree) if isinstance(n, ast.Constant) and isinstance(n.value, str)]


def case_mismatches(script, folder):
    """Relative file names a script opens that exist in `folder` only under a different case.

    Such a name works on Windows and macOS (case-insensitive) and fails on Linux, which is
    where CI, Colab and most servers run. This is how treatments.JSON broke both scripts.
    """
    present = {p.name for p in folder.iterdir()}
    lower = {n.lower(): n for n in present}
    out = []
    for s in string_literals(script):
        if "/" in s or "\\" in s or not re.fullmatch(r"[\w.-]+\.\w{2,5}", s):
            continue
        if s not in present and s.lower() in lower:
            out.append((s, lower[s.lower()]))
    return out


class Scripts(unittest.TestCase):
    def test_every_script_compiles(self):
        self.assertTrue(SCRIPTS)
        for p in SCRIPTS:
            with self.subTest(p.name):
                py_compile.compile(str(p), cfile=str(Path(tempfile.gettempdir()) / (p.stem + ".pyc")), doraise=True)

    def test_no_file_name_depends_on_a_case_insensitive_filesystem(self):
        for p in SCRIPTS:
            with self.subTest(p.name):
                self.assertEqual(case_mismatches(p, ML), [])

    def test_the_case_check_catches_the_original_bug(self):
        with tempfile.TemporaryDirectory() as d:
            d = Path(d)
            (d / "treatments.JSON").write_text("{}", encoding="utf-8")
            script = d / "s.py"
            script.write_text('open("treatments.json")\n', encoding="utf-8")
            self.assertEqual(case_mismatches(script, d), [("treatments.json", "treatments.JSON")])

    def test_class_index_to_name_uses_sorted_order_like_keras(self):
        # Regression guard: flow_from_directory numbers classes alphabetically.
        for name in ("prediction_model.py", "model_building.py"):
            src = (ML / name).read_text(encoding="utf-8")
            self.assertRegex(src, r"class_names\s*=\s*sorted\(", name)


class Treatments(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.data = json.loads((ML / "treatments.json").read_text(encoding="utf-8"))
        tree = ast.parse((ML / "data_clean.py").read_text(encoding="utf-8"))
        cls.classes = next(ast.literal_eval(n.value) for n in ast.walk(tree)
                           if isinstance(n, ast.Assign) and getattr(n.targets[0], "id", "") == "valid_classes")

    def test_every_trained_class_has_advice_and_nothing_else(self):
        self.assertEqual(sorted(self.data), sorted(self.classes))

    def test_every_treatment_is_complete_and_sourced(self):
        for cls, entry in self.data.items():
            for t in entry["treatments"]:
                with self.subTest(cls=cls, treatment=t.get("name")):
                    for field in ("name", "description", "long_term_effectiveness"):
                        self.assertTrue(str(t.get(field, "")).strip(), field)
                    self.assertTrue(t["sources"])
                    for url in t["sources"]:
                        self.assertRegex(url, r"^https?://\S+$")


if __name__ == "__main__":
    unittest.main()

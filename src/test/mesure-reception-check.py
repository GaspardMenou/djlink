"""Vérifier la commande de mesure uniquement sur des données synthétiques."""

import subprocess
import sys
import tempfile
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
SCRIPT = ROOT / "scripts/mesure-reception.py"
HEADER = "base,evenement,reference_ms,receptions_ms\n"


class ReceptionCheck(unittest.TestCase):
    def invoke(self, content, confirm=True, filename="test.csv"):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / filename
            path.write_bytes(content.encode("utf-8"))
            command = [sys.executable, "-X", "utf8", str(SCRIPT)]
            if confirm:
                command.append("--horloge-commune")
            return subprocess.run(command + [str(path)], capture_output=True, encoding="utf-8")

    def output(self, content):
        result = self.invoke(content)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("Aucun verdict matériel", result.stdout)
        return result.stdout

    def test_documented_example(self):
        guide = (ROOT / "docs/mesure-reception.md").read_text(encoding="utf-8")
        example = guide.split("```csv\n", 1)[1].split("```", 1)[0]
        out = self.output(example)
        self.assertIn("synthetique-A", out)
        self.assertIn("Références=7  paires uniques=5  absences=1  réceptions multiples=1  copies en excès=1", out)
        self.assertIn("Retard signé (ms) — min=-3.000  p50=-1.000  p95=3.000  p99=3.000  max=3.000", out)
        self.assertIn("Écart absolu (ms) — min=1.000  p50=2.000", out)
        self.assertIn("première paire=-2.000 ms", out)
        self.assertIn("Dérive linéaire=1.000000 ms/min  variation ajustée=4.000 ms", out)
        self.assertIn("Gigue résiduelle absolue (ms) — min=1.000  p50=2.000  p95=2.000  p99=2.000  max=2.000", out)

    def test_no_pair(self):
        out = self.output(HEADER + "synthetique-A,a,0,\nsynthetique-A,b,1,1|1|2\n")
        self.assertIn("paires uniques=0  absences=1  réceptions multiples=1  copies en excès=2", out)
        self.assertNotIn("p50=", out)

    def test_one_pair(self):
        out = self.output("\ufeff" + HEADER + "synthetique-A,a,0.001,0\r\n")
        self.assertIn("p50=-0.001", out)
        self.assertIn("Une seule paire", out)
        self.assertNotIn("ms/min", out)

    def test_reordered_arrivals_are_never_rematched(self):
        out = self.output(HEADER + "synthetique-A,a,100,120\nsynthetique-A,b,101,98\n")
        self.assertIn("min=-3.000  p50=8.500  p95=20.000", out)
        self.assertIn("gigue indisponible", out)
        self.assertNotIn("Gigue résiduelle", out)

    def test_irregular_intervals_and_negative_drift(self):
        out = self.output(HEADER + "synthetique-A,a,999000000.125,999000002.125\n"
                          "synthetique-A,b,999120000.125,999119999.125\n"
                          "synthetique-A,c,999180000.125,999179997.625\n")
        self.assertIn("première paire=2.000 ms", out)
        self.assertIn("Dérive linéaire=-1.500000 ms/min  variation ajustée=-4.500 ms", out)
        self.assertIn("Gigue résiduelle absolue (ms) — min=0.000  p50=0.000  p95=0.000  p99=0.000  max=0.000", out)

    def test_constant_offset(self):
        out = self.output(HEADER + "".join(f"synthetique-A,e{i},{i},{i + 45}\n" for i in range(20)))
        self.assertIn("première paire=45.000 ms", out)
        self.assertIn("Dérive linéaire=0.000000", out)
        self.assertIn("Gigue résiduelle absolue (ms) — min=0.000  p50=0.000", out)
        self.assertIn("Moins de 100 paires", out)

    def test_percentile_ranks(self):
        out = self.output(HEADER + "".join(f"synthetique-A,e{i},{i},{2 * i}\n" for i in range(100)))
        self.assertIn("p50=49.500  p95=94.000  p99=98.000  max=99.000", out)
        self.assertNotIn("Moins de 100 paires", out)

    def test_clock_confirmation_required(self):
        result = self.invoke(HEADER + "synthetique-A,a,0,0\n", confirm=False)
        self.assertEqual(result.returncode, 2)
        self.assertIn("--horloge-commune", result.stderr)
        self.assertEqual(result.stdout, "")

    def test_csv_only(self):
        result = self.invoke(HEADER + "synthetique-A,a,0,0\n", filename="test.txt")
        self.assertEqual(result.returncode, 2)
        self.assertIn("extension .csv", result.stderr)
        self.assertEqual(result.stdout, "")

    def test_invalid_csv_never_prints_partial_results(self):
        first = HEADER + "synthetique-A,a,1,2\n"
        invalid = [
            "", HEADER, "evenement,reference_ms,receptions_ms\na,1,2\n",
            first + "synthetique-B,b,3,4", first + "prise-A,b,3,4", first + "A,b,3,4",
            first + "synthetique-A,a,3,4", first + "synthetique-A,,3,4",
            first + "synthetique-A,b,1,2", first + "synthetique-A,b,0,2",
            first + "synthetique-A,b,,2", first + "synthetique-A,b,2",
            first + "synthetique-A,b,2,2,3", first + 'synthetique-A,b,2,"3',
            first + "\n",
        ]
        for value in ("NaN", "inf", "1e9", "-1", " 2", "2.1234", "1000000000", "2|", "2||3", "2|NaN"):
            invalid.append(first + "synthetique-A,b,2," + value)
        for content in invalid:
            with self.subTest(content=content):
                result = self.invoke(content)
                self.assertEqual(result.returncode, 2, result.stderr)
                self.assertEqual(result.stdout, "")
                self.assertNotIn("Traceback", result.stderr)


if __name__ == "__main__":
    unittest.main()

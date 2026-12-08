# (c) 2026 No22net - Admin Smart Promo Use License v1.0 - origin-id: asp-7f3k9q2x
"""Shared vectors vs the Python reference algorithms (codes, SMS segments, peak hours)."""
import json, subprocess, sys, tempfile, unittest, os
from pathlib import Path

SK = Path(__file__).resolve().parent.parent / "admin-smart-promo"
sys.path.insert(0, str(SK / "scripts"))
import coupon_codes as cc  # noqa: E402
import sms_segments as ss  # noqa: E402

V = lambda n: json.loads((SK / "vectors" / f"{n}.json").read_text(encoding="utf-8"))


class Codes(unittest.TestCase):
    def test_check_chars_and_format(self):
        v = V("codes")
        for c in v["cases"]:
            self.assertEqual(cc.check_char(c["body"]), c["check"])
            self.assertEqual(cc.fmt(c["raw"]), c["display"])
            self.assertEqual(cc.fmt(c["raw"], "GOL"), c["displayPrefixed"])
            self.assertTrue(cc.verify(c["display"]))
        for bad in v["invalid"]:
            self.assertFalse(cc.verify(bad), bad)

    def test_generated_codes_verify(self):
        for c in cc.generate(200, prefix="GOL") if hasattr(cc, "generate") else []:
            self.assertTrue(cc.verify(c, "GOL"))


class Segments(unittest.TestCase):
    def test_vectors(self):
        for c in V("segments")["cases"]:
            r = ss.analyse(c["text"])
            self.assertEqual((r["encoding"], r["units"], r["segments"]), (c["encoding"], c["units"], c["segments"]), c["text"][:20])


class Peak(unittest.TestCase):
    def test_vectors(self):
        for c in V("peak")["cases"][:3]:
            with tempfile.NamedTemporaryFile("w", suffix=".txt", delete=False) as f:
                f.write("\n".join(map(str, c["timestamps"]))); p = f.name
            args = [sys.executable, str(SK / "scripts" / "peak_hours.py"), p, "--tz", c["tz"]]
            o = c["options"]
            if "windowHours" in o: args += ["--window", str(o["windowHours"])]
            if "top" in o: args += ["--top", str(o["top"])]
            out = json.loads(subprocess.check_output(args)); os.unlink(p)
            self.assertEqual(out["visits"], c["expect"]["visits"])
            self.assertEqual(out["matrix_weekday_by_hour"], c["expect"]["matrix"], c["name"])
            self.assertEqual([(w["start"], w["end"], w["visits"]) for w in out["peak_windows"]], [(w["start"], w["end"], w["visits"]) for w in c["expect"]["peak"]])


class Cli(unittest.TestCase):
    def run_cli(self, *a):
        return subprocess.run([sys.executable, str(SK / "scripts" / "promo.py"), *a], capture_output=True, text=True)

    def test_lint_passes(self):
        r = self.run_cli("lint"); self.assertEqual(r.returncode, 0, r.stdout + r.stderr)

    def test_plan_resolves_dependencies(self):
        r = self.run_cli("plan", "--modules", "automations"); self.assertEqual(r.returncode, 0)
        order = json.loads(r.stdout)["install_order"]
        self.assertLess(order.index("consent"), order.index("sms"))
        self.assertEqual(order[-1], "automations")
        self.assertEqual(self.run_cli("plan", "--modules", "nope").returncode, 1)

    def test_schema_prints_ddl(self):
        self.assertIn("CREATE TABLE IF NOT EXISTS promo_coupons", self.run_cli("schema").stdout)

    def test_doctor_flags_problems_and_accepts_good_project(self):
        with tempfile.TemporaryDirectory() as d:
            d = Path(d)
            r = self.run_cli("doctor", str(d)); self.assertEqual(r.returncode, 1)
            (d / "promo/core/db").mkdir(parents=True); (d / "promo/core/db/schema.ts").write_text("export const VERSION = '1.0.0';")
            (d / "promo/index.ts").write_text("export const p = createPromo({});")
            (d / "promo/auth.ts").write_text("export async function authorizeAdmin(){ return null; // deny everything until you wire your own check\n}")
            (d / "app").mkdir(); (d / "app/route.ts").write_text("await p.http({ method: 'GET' }); await x.hooks.onCouponApply(a); await x.hooks.onOrder(b); await x.hooks.onVisit(c); await x.hooks.onCartChanged(d)")
            (d / ".env.example").write_text("PROMO_CRON_SECRET=")
            (d / "config.ts").write_text("const k = 'SMS_API_KEY = \"abcdefghijklmnop1234\"'")
            out = self.run_cli("doctor", str(d)).stdout
            self.assertIn("deny-all stub", out); self.assertIn("possible committed secret", out)
            (d / "promo/auth.ts").write_text("export async function authorizeAdmin(){ const session = await getSession(); return session ? {actor:'a',permissions:['promo.view']} : null }")
            (d / "config.ts").write_text("const k = 1")
            r = self.run_cli("doctor", str(d)); self.assertEqual(r.returncode, 0, r.stdout)


if __name__ == "__main__":
    unittest.main()

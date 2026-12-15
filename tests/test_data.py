"""Checks on the published data files.  python3 -m unittest discover tests"""
import json, math, pathlib, unittest

DATA = pathlib.Path(__file__).resolve().parent.parent / "data"
load = lambda n: json.loads((DATA / f"{n}.json").read_text())
in_city = lambda x, y: -74.3 < x < -73.65 and 40.45 < y < 40.95


class DataTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.nta, cls.s = load("nta")["features"], load("summary")
        cls.ok = [f["properties"] for f in cls.nta if f["properties"]["ok"]]

    def test_neighborhoods_add_up_to_the_city(self):
        self.assertEqual(len({p["properties"]["nta"] for p in self.nta}), len(self.nta))
        total = sum(f["properties"]["pop"] for f in self.nta)
        self.assertLess(abs(total / self.s["city"]["pop"] - 1), 0.005)

    def test_median_method_matches_census(self):
        c = self.s["city"]
        self.assertLess(abs(c["income"] / c["income_published"] - 1), 0.02)

    def test_measures_are_in_range(self):
        for p in self.ok:
            for k in ("burden", "nocar", "transit", "college"):
                if k in p:
                    self.assertTrue(0 <= p[k] <= 100, (p["name"], k, p[k]))
            if "income" in p:
                self.assertTrue(10_000 <= p["income"] <= 200_000, p["name"])
            self.assertAlmostEqual(sum(p["race"]), 100, delta=0.5)

    def test_cartogram_circles_do_not_overlap(self):
        kx, ky = 111_320 * math.cos(math.radians(40.72)), 110_950
        c = [(p["dx"] * kx, p["dy"] * ky, p["dr"]) for p in self.ok]
        worst = max(a[2] + b[2] - math.dist(a[:2], b[:2]) for i, a in enumerate(c) for b in c[:i])
        self.assertLess(worst, 60, "metres of overlap")

    def test_dots_match_population(self):
        d = load("dots")
        n = sum(len(g) // 2 for g in d["dots"])
        self.assertLess(abs((n * d["per"] + self.s["dots"]["unplaced"]) / self.s["city"]["pop"] - 1), 0.01)
        for g in d["dots"]:
            for x, y in zip(g[::200], g[1::200]):
                self.assertTrue(in_city(x / 1e5, y / 1e5))

    def test_building_ages(self):
        a = load("age")
        last = len(a["decades"]) - 1
        self.assertEqual(sum(a["hist"]), self.s["age"]["total"])
        for f in a["hex"]["features"]:
            p = f["properties"]
            run = [p[f"c{i}"] for i in range(last + 1)]
            self.assertEqual(run, sorted(run))
            self.assertEqual(run[-1], p["n"])

    def test_subway(self):
        d, od = load("subway"), load("od")
        n = len(d["stations"])
        self.assertGreater(n, 420)
        for s in d["stations"]:
            self.assertTrue(len(s["wk"]) == len(s["we"]) == 24 and in_city(s["lon"], s["lat"]), s["name"])
        self.assertTrue(any(s["id"] == "611" for s in d["stations"]), "default station for trips")
        for o, v in od.items():
            self.assertTrue(v["top"] and all(0 <= i < n and i != int(o) for i, _ in v["top"]))
            self.assertLessEqual(sum(k for _, k in v["top"]), v["total"] + 40)

    def test_crashes(self):
        c, s = load("crashes"), self.s["crash"]
        self.assertEqual({len(v) for v in c.values()}, {s["mapped"]})
        self.assertEqual(s["mapped"] + s["unlocated"], s["crashes"])
        self.assertTrue(set(c["mode"]) <= {0, 1, 2} and set(c["hour"]) <= set(range(24)))

    def test_evacuation_zones(self):
        self.assertEqual([f["properties"]["zone"] for f in load("evac")["features"]], [1, 2, 3, 4, 5, 6])


if __name__ == "__main__":
    unittest.main()

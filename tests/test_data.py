"""Checks on the published data files.  python3 -m unittest discover tests"""
from collections import Counter
import base64, gzip, json, math, pathlib, re, unittest
from collections import Counter

DATA = pathlib.Path(__file__).resolve().parent.parent / "data"
load = lambda n: json.loads((DATA / f"{n}.json").read_text())
in_city = lambda x, y: -74.3 < x < -73.65 and 40.45 < y < 40.95


def contains(geometry, pt):
    """Point in (multi)polygon, by counting edge crossings."""
    x, y, inside = *pt, False
    polys = geometry["coordinates"] if geometry["type"] == "MultiPolygon" else [geometry["coordinates"]]
    for ring in (r for poly in polys for r in poly):
        for (x1, y1), (x2, y2) in zip(ring, ring[1:] + ring[:1]):
            if (y1 > y) != (y2 > y) and x < x1 + (y - y1) * (x2 - x1) / (y2 - y1):
                inside = not inside
    return inside



def read_features(path):
    """Yield (id, properties, drawing commands) for each feature in a map tile."""
    def fields(b):
        i = 0
        def var():
            nonlocal i
            n = shift = 0
            while True:
                c = b[i]; i += 1
                n |= (c & 127) << shift; shift += 7
                if c < 128:
                    return n
        while i < len(b):
            key = var()
            if key & 7 == 0:
                yield key >> 3, var()
            else:
                n = var(); i += n
                yield key >> 3, b[i - n:i]
    def ints(b):
        n = shift = 0
        for c in b:
            n |= (c & 127) << shift; shift += 7
            if c < 128:
                yield n
                n = shift = 0
    keys, vals, feats = [], [], []
    for k, v in fields(dict(fields(gzip.decompress(path.read_bytes())))[3]):
        if k == 2: feats.append(dict(fields(v)))
        elif k == 3: keys.append(v.decode())
        elif k == 4:
            t, x = next(fields(v)); vals.append(x.decode() if t == 1 else x)
    for f in feats:
        tags = list(ints(f.get(2, b"")))
        yield f.get(1), {keys[a]: vals[b] for a, b in zip(tags[::2], tags[1::2])}, list(ints(f[4]))


def walk(nums, x=0, y=0):
    zag = lambda v: (v >> 1) ^ -(v & 1)
    out = []
    for a, b in zip(nums[::2], nums[1::2]):
        x += zag(a); y += zag(b); out.append((x, y))
    return out


def read_tile(path):
    """Yield (id, properties, first ring) for each building."""
    for fid, p, g in read_features(path):
        start = walk(g[1:3])
        yield fid, p, start + walk(g[4:4 + 2 * (g[3] >> 3)], *start[0])


def read_dots(path):
    """Yield (properties, points) for each bundle of dots."""
    for _, p, g in read_features(path):
        yield p, walk(g[1:1 + 2 * (g[0] >> 3)])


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
            for k in ("burden", "nocar", "transit", "college", "poverty", "owners", "crowded", "offline", "foreign", "english", "children", "seniors", "walkbike", "home", "longtrip", "grocery"):
                self.assertIn(k, p, (p["name"], k))
                if k in p:
                    self.assertTrue(0 <= p[k] <= 100, (p["name"], k, p[k]))
            if "income" in p:
                self.assertTrue(10_000 <= p["income"] <= 200_000, p["name"])
            self.assertAlmostEqual(sum(p["race"]), 100, delta=0.5)

    def test_new_measures(self):
        c = self.s["city"]
        # the citywide grocery figure is the grocery map's, seen from the other side
        self.assertAlmostEqual(c["grocery"], 100 - self.s["groceries"]["quarter"]["away_pct"], delta=0.2)
        # published citywide figures, rounded: about 1 in 3 homes owned, about 1 in 3 people born abroad, about 1 in 6 people 65+
        for k, lo, hi in [("owners", 28, 38), ("foreign", 32, 40), ("seniors", 14, 20), ("children", 17, 23), ("poverty", 14, 22), ("home", 8, 25)]:
            self.assertTrue(lo <= c[k] <= hi, (k, c[k]))
        # each neighborhood's age groups and commutes cannot add to more than everyone
        for p in self.ok:
            self.assertLessEqual(p["children"] + p["seniors"], 100)
            self.assertLessEqual(p["transit"] + p["walkbike"] + p["home"], 100.1)

    def test_dots_match_population(self):
        d, s = load("dots"), self.s["dots"]
        self.assertLess(abs((s["n"] + s["unplaced"]) / self.s["city"]["pop"] - 1), 0.001)
        for g, n in enumerate(d["counts"]):
            self.assertAlmostEqual(100 * n / s["n"], self.s["city"]["race"][g], delta=0.5)
        for z, have in d["tiles"].items():       # each set holds its share of the people, group by group, all inside the city
            files = {f"{p.parent.name}/{p.name.split('.')[0]}" for p in (DATA / "dots" / z).glob("*/*.pbf.gz")}
            self.assertEqual(files, set(have))
            counts, by_age = [0] * len(d["groups"]), [0] * len(d["ages"])
            for t in have:
                x, y = map(int, t.split("/"))
                for p, pts in read_dots(DATA / "dots" / z / f"{t}.pbf.gz"):
                    counts[p["g"]] += len(pts); by_age[p["a"]] += len(pts)
                    for px, py in pts[::25]:
                        lon = (x + px / 8192) / 2 ** int(z) * 360 - 180
                        lat = math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * (y + py / 8192) / 2 ** int(z)))))
                        self.assertTrue(in_city(lon, lat), (t, lon, lat))
            per = d["per"][z]
            self.assertLessEqual(abs(sum(counts) - s["n"] / per), 1)
            for got, people in zip(counts + by_age, d["counts"] + d["age_counts"]):
                self.assertLess(abs(got * per / people - 1), .005 if per > 1 else 1e-9)

    def test_dot_ages(self):
        d, c = load("dots"), self.s["city"]
        self.assertEqual(sum(d["age_counts"]), self.s["dots"]["n"])
        # the citywide figures are from the one-year survey and the dots from the five-year one, so they differ a little
        self.assertAlmostEqual(100 * d["age_counts"][0] / sum(d["age_counts"]), c["children"], delta=1.2)
        self.assertAlmostEqual(100 * d["age_counts"][4] / sum(d["age_counts"]), c["seniors"], delta=1.2)
        for p in self.ok:
            a = d["by_nta"][p["nta"]]
            self.assertAlmostEqual(sum(a), 100, delta=.3)
            self.assertAlmostEqual(a[0], p["children"], delta=.2); self.assertAlmostEqual(a[4], p["seniors"], delta=.2)
        by = {p["name"]: d["by_nta"][p["nta"]] for p in self.ok}      # what "Places to look" says
        self.assertTrue(40 < by["Borough Park"][0] < 50 and 45 < by["Morningside Heights"][1] < 55)
        self.assertTrue(by["Coney Island-Sea Gate"][4] > 25 and by["Brighton Beach"][4] > 25 and 16 < c["seniors"] < 18)

    def test_every_tree(self):
        d, s = load("trees"), self.s["street_trees"]
        self.assertEqual(s["total"], self.s["trees_total"])                       # the neighborhood and tree maps count the same trees
        for k in ("kinds", "sizes"):
            self.assertEqual(sum(d[k]), s["total"])
        far, near = d["tiles"]
        seen, park = [0] * len(d["species"]), 0
        for z, have in d["tiles"].items():
            files = {f"{p.parent.name}/{p.name.split('.')[0]}" for p in (DATA / "trees" / z).glob("*/*.pbf.gz")}
            self.assertEqual(files, set(have))
        for t in d["tiles"][near]:
            for _, p, g in read_features(DATA / "trees" / near / f"{t}.pbf.gz"):
                if p["s"] == d["park"]["s"]:                                      # a scan of Central Park: height, but no kind or trunk
                    park += 1
                    self.assertEqual(p["g"], 35)
                    self.assertTrue(8 <= p["d"] < 150, p)
                    continue
                seen[p["s"]] += 1
                inches, size = p["d"], p["g"] % 6
                self.assertEqual(p["g"] // 6, d["species"][p["s"]][2])            # color agrees with the name shown
                self.assertEqual(size, 5 if not inches else sum(inches >= e for e in d["edges"]))
        self.assertEqual(seen, [x[3] for x in d["species"]])
        self.assertEqual(park, d["park"]["n"])
        self.assertGreater(park, 9000)
        drawn = sum(len(pts) for t in d["tiles"][far] for _, pts in read_dots(DATA / "trees" / far / f"{t}.pbf.gz"))
        self.assertAlmostEqual(drawn / (s["total"] + park), 1 / d["share"], delta=0.005)

    def test_parks(self):
        d, s = load("parks"), self.s["parks"]
        F = d["parks"]["features"]
        self.assertEqual(len(F), s["n"] + s["schoolyards"])
        self.assertEqual([sum(f["properties"]["k"] == k for f in F) for k in range(5)], d["kinds"])
        big = {f["properties"]["n"]: f["properties"]["a"] for f in F}
        self.assertAlmostEqual(big["Central Park"], 840, delta=5)
        self.assertTrue(80 < s["homes_near_pct"] < 92)                            # the City reports about 85% of residents
        self.assertTrue(all(f["geometry"]["coordinates"] for f in F))

    def test_zoning(self):
        d, s = load("zoning"), self.s["zoning"]
        codes = {c[0]: c for c in d["codes"]}
        self.assertEqual(codes["R5"][1:5], [0, 1.5, 0, 0])                         # spot checks against the City's lot file
        self.assertEqual(codes["C5-3"][1:5], [1, 10, 15, 0])
        self.assertEqual(codes["M3-1"][1:5], [2, 0, 2, 2])
        for c in d["codes"]:
            self.assertTrue(c[1] >= 4 or max(c[2:5]) > 0, c)                      # every buildable district has a limit
        F = d["zones"]["features"]
        for f in F:
            c = d["codes"][f["properties"]["z"]]
            self.assertEqual((f["properties"]["u"], f["properties"]["f"]), (c[1], max(c[2:5])))
        self.assertTrue(280 < sum(d["uses"]) < 320)                               # square miles of land in the city
        self.assertTrue(0 < s["no_homes_pct"] < 100 - s["homes_only_pct"])

    def test_building_ages(self):
        a = load("age")
        last = len(a["decades"]) - 1
        self.assertEqual(sum(a["hist"]), self.s["age"]["total"])
        for f in a["hex"]["features"]:
            p = f["properties"]
            run = [p[f"c{i}"] for i in range(last + 1)]
            self.assertEqual(run, sorted(run))
            self.assertEqual(run[-1], p["n"])

    def test_every_building_is_in_the_tiles(self):
        a, s = load("age"), self.s["age"]
        files = {f"{p.parent.name}/{p.name.split('.')[0]}" for p in (DATA / "buildings" / str(a["zoom"])).glob("*/*.pbf.gz")}
        self.assertEqual(files, set(a["tiles"]))
        seen, hist = {}, [0] * len(a["decades"])
        for t in a["tiles"]:
            x, y = map(int, t.split("/"))
            for fid, p, ring in read_tile(DATA / "buildings" / str(a["zoom"]) / f"{t}.pbf.gz"):
                seen[fid] = p
                lon = (x + ring[0][0] / 8192) / 2 ** a["zoom"] * 360 - 180
                lat = math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * (y + ring[0][1] / 8192) / 2 ** a["zoom"]))))
                if not in_city(lon, lat):
                    self.fail((t, fid, lon, lat))
                area = sum(q[0] * r[1] - r[0] * q[1] for q, r in zip(ring, ring[1:] + ring[:1]))
                self.assertGreater(area, 0, "outer rings must run clockwise on screen")
        self.assertGreater(len(seen) / s["drawn"], 0.9995)
        for p in seen.values():
            if "g" not in p and p["y"]:
                hist[max(0, min(len(hist) - 1, p["y"] // 10 - 189))] += 1
        for got, want in zip(hist, a["hist"]):
            self.assertLess(abs(got - want), 1 + want * 0.001)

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
            self.assertLessEqual(v["free"], v["total"])
        free, name = {s["id"]: s["free"] for s in d["stations"]}, {s["id"]: s["name"] for s in d["stations"]}
        for i, f in free.items():                                                   # a complex is step-free only if every part of it is
            self.assertEqual(f, (lambda a: a.pop() if len(a) == 1 else 2)({p["ada"] for p in d["ada"] if p["id"] == i}), name[i])
        self.assertEqual((free["611"], free["602"], free["609"]), (1, 2, 0))         # Times Square, Union Square, Bryant Park
        self.assertEqual(self.s["subway"]["free_stations"], list(free.values()).count(1))
        self.assertTrue(15 < self.s["subway"]["od_free_pct"] < 60)

    def test_crashes(self):
        c, s = load("crashes"), self.s["crash"]
        self.assertEqual({len(v) for v in c.values()}, {s["mapped"]})
        self.assertEqual(s["mapped"] + s["unlocated"], s["crashes"])
        self.assertTrue(set(c["mode"]) <= {0, 1, 2} and set(c["hour"]) <= set(range(24)))

    def test_lead_pipes(self):
        d, s, seen, n = load("lead"), self.s["lead"], [0] * 5, 0
        self.assertEqual(sum(d["counts"]), s["total"])
        for f in d["hex"]["features"]:
            p = f["properties"]
            self.assertTrue(0 <= p["bad"] and 0 <= p["unk"] and p["bad"] + p["unk"] <= p["n"])
        self.assertGreater(sum(f["properties"]["n"] for f in d["hex"]["features"]) / s["total"], .95)
        for t in d["tiles"][::6]:                                # the buildings carry their own pipe
            for _, p, g in read_features(DATA / "buildings" / str(d["zoom"]) / f"{t}.pbf.gz"):
                if "g" not in p:
                    n += 1; seen[p.get("l", 0) % 10] += 1
        self.assertGreater(sum(seen[1:]) / n, .9)

    def test_housing_adds_up(self):
        d, s = load("housing"), self.s["housing"]
        self.assertEqual(sum(d["total"]), s["net"])
        self.assertLess(abs(sum(sum(a["net"]) for a in d["areas"].values()) / s["net"] - 1), .01)
        p = d["points"]
        self.assertEqual({len(v) for v in p.values()}, {s["projects"]})
        self.assertTrue(all(in_city(x / 1e5, y / 1e5) for x, y in zip(p["lon"], p["lat"])))
        self.assertTrue(all(h > 0 and (y == 0 or d["from"] <= y <= d["to"]) for h, y in zip(p["homes"], p["year"])))

    def test_bus_speeds(self):
        d, s = load("bus_speed"), self.s["buses"]
        self.assertEqual(len(d["lines"]["features"]), s["segments"])
        self.assertLess(s["straight"] / s["segments"], .03, "most routes should follow their real path")
        self.assertTrue(all(5 < h < 16 for h in d["hours"]))
        for f in d["lines"]["features"]:
            self.assertEqual(len(f["properties"]["s"]), 24)
            self.assertLess(max(f["properties"]["s"]), 450, f["properties"])
            self.assertTrue(all(in_city(*c) for c in f["geometry"]["coordinates"]))

    def test_bikes(self):
        st, day, s = load("bikes"), load("bikes_day"), self.s["bikes"]
        self.assertEqual(len(st), s["stations"])
        self.assertTrue(all(x["name"] and in_city(*x["ll"]) and len(x["top"]) % 2 == 0 for x in st))
        self.assertTrue(all(0 <= k < len(st) and k != i for i, x in enumerate(st) for k in x["top"][::2]))
        read = lambda k, size: [int.from_bytes(b[i:i + size], "little") for b in [base64.b64decode(day[k])] for i in range(0, len(b), size)]
        a, b, took = read("from", 2), read("to", 2), read("took", 1)
        start = [m - day["lead"] for m, n in enumerate(day["per"]) for _ in range(n)]
        self.assertTrue(len(day["per"]) == 1440 + day["lead"] and len(a) == len(b) == len(took) == len(start))
        self.assertEqual(sum(m >= 0 for m in start), s["day_rides"] - s["day_loops"])
        self.assertTrue(max(a) < len(st) and max(b) < len(st) and all(x != y for x, y in zip(a, b)) and all(v & 127 for v in took))
        # the words on the map
        moving = lambda t: sum(m <= t < m + (v & 127) for m, v in zip(start, took))
        self.assertGreater(moving(830), 3800)
        self.assertGreater(moving(0), 20)                      # rides already under way at 4 am
        self.assertEqual(round(len(a), -3), 171000)
        jersey = [x["id"][0].isalpha() for x in st]
        self.assertEqual(sum(jersey[x] != jersey[y] for x, y in zip(a, b)), 38)
        busiest = max(st, key=lambda x: x["n"])
        far = max(math.hypot((busiest["ll"][0] - st[k]["ll"][0]) * 84.3, (busiest["ll"][1] - st[k]["ll"][1]) * 111) / 1.609 for k in busiest["top"][::2])
        self.assertTrue(busiest["id"] == "6140.05" and 590 < busiest["n"] < 610 and far < 1.5)

    def test_fountains(self):
        f = load("fountains")
        self.assertEqual((len(f), sum(x["fill"] for x in f)), (self.s["fountains"]["n"], self.s["fountains"]["fill"]))
        self.assertTrue(len(f) > 3000 and all(x["name"] and in_city(*x["ll"]) and 1 <= x["n"] <= 4 for x in f))
        park = [x for x in f if x["name"] == "Prospect Park"]                    # the words on the map
        self.assertTrue(45 <= len(park) <= 54 and sum(x["fill"] for x in park) == 9)

    def test_restrooms(self):
        r = load("restrooms")
        self.assertEqual(sum(x["s"] < 2 for x in r), self.s["restrooms"]["working"])
        new = [x for x in r if x["new"]]
        self.assertTrue(len(new) == self.s["restrooms"]["modular"] and all("Modular" in x["name"] for x in new))
        self.assertTrue(all(x["name"] and in_city(*x["ll"]) and (x["s"] < 2) == (not x["why"]) for x in r))

    def test_schools(self):
        d, s = load("schools"), self.s["schools"]
        self.assertEqual((sum(x["k"] < 4 for x in d), sum(x["k"] == 4 for x in d)), (s["k12"], s["colleges"]))
        self.assertTrue(all(x["name"] and in_city(*x["ll"]) and x["t"] in (0, 1, 2) for x in d))
        self.assertAlmostEqual(sum(s["pct"]), 100, delta=.2)
        self.assertEqual(len({tuple(x["ll"]) for x in d}), len(d), "two schools on one spot")
        at = lambda n: next(x for x in d if x["name"] == n)
        for name, t, k, grades in (("Stuyvesant High School", 0, 2, (9, 12)), ("Brearley School", 2, 3, (0, 12)), ("PS 234 Independence School", 0, 0, (0, 5)), ("CUNY Hunter College", 0, 4, None), ("Cornell Tech", 2, 4, None)):
            x = at(name)
            self.assertEqual((x["t"], x["k"], (x["lo"], x["hi"]) if grades else None), (t, k, grades), name)
        for x in d:
            if x["k"] < 4:
                self.assertTrue(0 <= x["lo"] <= x["hi"] <= 12 and x["n"] > 0 and x["e"] + x["m"] + x["h"] > 0, x)

    def test_safety(self):
        d, s = load("safety"), self.s["safety"]
        st = d["stations"]
        self.assertEqual(sum(x["k"] == "police" for x in st), 78)                # 77 numbered precincts and Central Park
        self.assertGreater(sum(x["k"] == "fire" for x in st), 200)
        for x in st:
            self.assertTrue(in_city(*x["ll"]), x["name"])
        ps = d["precincts"]["features"]
        self.assertEqual(sorted(f["id"] for f in ps), sorted(x["p"] for x in st if x["k"] == "police"))
        for f in ps:
            p = f["properties"]
            self.assertEqual(st[p["st"]]["p"], f["id"])                         # each precinct points at its own station house
            self.assertTrue(120 < p.get("fire", 200) < 600 and 240 < p.get("ems", 400) < 900, f["id"])
            self.assertTrue(contains(f["geometry"], p["at"]), f["id"])           # the label sits inside its precinct
        for f in d["companies"]["features"]:                                     # each fire company area points at the firehouse holding that company
            p = f["properties"]
            self.assertIn(f"{p['t']}{p['n']}", st[p["st"]]["units"])
        hosp = [x for x in st if x["k"] == "hosp"]
        self.assertEqual(s["er"], sum("ed" in x for x in hosp))
        self.assertTrue(45 <= s["er"] <= 60 and len(hosp) > s["er"])            # about 50 emergency rooms, and specialty hospitals without one
        self.assertEqual(len({x["name"] for x in hosp}), len(hosp))
        for name in ("Bellevue Hospital Center", "Kings County Hospital Center", "Elmhurst Hospital Center", "Jacobi Medical Center"):
            self.assertIn(name, {x["name"] for x in hosp if x.get("ed") and x.get("public")})
        self.assertNotIn("ed", next(x for x in hosp if x["name"] == "Hospital for Special Surgery"))
        for k in ("fire", "ems", "police"):
            self.assertEqual((len(s["hours"][k]), len(s["parts"][k])), (24, 4))
            self.assertTrue(min(s["hours"][k]) <= s[f"{k}_median"] <= max(s["hours"][k]))
            for f in ps:                                                         # the parts of the day add up to no more than the whole, with thin ones left out
                p = f["properties"]
                self.assertLessEqual(sum(p.get(f"{k}_n{i}", 0) for i in range(4)), p.get(f"{k}_n", 0))
                self.assertTrue(all(p[f"{k}_n{i}"] >= 30 for i in range(4) if f"{k}{i}" in p))
        self.assertTrue(240 < s["police_median"] < 340 and 50000 < s["police_calls"] < 56000)
        self.assertTrue(16 <= 100 / s["no_time_pct"] <= 18, "the map says about one call in 17")
        # a sanity range around the FDNY's own published figures, not a pinned value
        self.assertTrue(220 < s["fire_median"] < 330 and 380 < s["ems_median"] < 600)

    def test_pollution(self):
        d, s = load("pollution"), self.s["pollution"]
        a = d["air"]
        self.assertEqual(len(a["pm"]), a["w"] * a["h"])
        self.assertEqual(len(a["years"]), 16)
        cell = lambda c, r: [sum(k * t for k, t in zip(f, [1, c / a["w"], r / a["h"], (c / a["w"]) ** 2, c * r / a["w"] / a["h"], (r / a["h"]) ** 2])) for f in (a["fx"], a["fy"])]
        for i, v in enumerate(a["pm"]):                                          # every surveyed square lies in the city
            if v is not None:
                self.assertTrue(in_city(*cell(i % a["w"] + .5, i // a["w"] + .5)), i)
                self.assertTrue(3 < v < 15 and 5 < a["no2"][i] < 40, i)
        self.assertLess(s["pm_median"], s["pm_first"])                           # the air has improved since 2009
        # the highest fine particles are in Midtown Manhattan
        top = max(range(len(a["pm"])), key=lambda i: a["pm"][i] or 0)
        lng, lat = cell(top % a["w"] + .5, top // a["w"] + .5)
        self.assertTrue(-74.0 < lng < -73.96 and 40.74 < lat < 40.77, (lng, lat))
        self.assertEqual(sorted(f["properties"]["name"] for f in d["superfund"]["features"] if f["properties"]["listed"]),
                         ["Gowanus Canal", "Hudson River PCBs", "Meeker Avenue Plume", "Newtown Creek", "Wolff-Alport Chemical Company"])
        for x in d["sites"]:
            self.assertTrue(in_city(*x["ll"]) and 0 <= x["st"] <= 4, x["name"])
        self.assertIn("Gowanus Canal", {f["properties"]["name"] for f in d["waters"]["features"] if f["properties"]["use"] == 2})
        self.assertGreater(len(d["outfalls"]), 350)

    def test_museums(self):
        d, s = load("museums"), self.s["museums"]
        names = {m["name"] for m in d}
        for must in ("Metropolitan Museum of Art", "Museum of Modern Art", "American Museum of Natural History", "Brooklyn Museum", "Queens Museum",
                     "Bronx Museum of the Arts", "Staten Island Museum", "Cooper Hewitt, Smithsonian Design Museum", "Tenement Museum"):
            self.assertIn(must, names)
        for gone in ("Guggenheim Museum SoHo", "Paleozoic Museum", "Hayden Planetarium", "USS Intrepid"):    # closed, never built, or part of another
            self.assertNotIn(gone, names)
        self.assertEqual(len(names), len(d))
        for m in d:
            self.assertTrue(in_city(*m["ll"]) and 0 <= m["kind"] <= 4, m["name"])
        self.assertEqual(sum(s["by_boro"].values()), s["n"])
        self.assertGreaterEqual(s["cig"], 15)
        self.assertEqual(next(m for m in d if m["name"] == "American Museum of Natural History")["kind"], 2)

    def test_enclaves(self):
        d, s = load("enclaves"), self.s["enclaves"]
        G = [g["name"] for g in d["groups"]]
        self.assertEqual(len(set(G)), s["groups"])
        by = dict(zip(G, d["groups"]))
        self.assertTrue(550_000 < by["Chinese"]["n"] < 700_000 and 650_000 < by["Dominican"]["n"] < 780_000)      # near the published city totals
        menu = (DATA.parent / "js/layers/enclaves.js").read_text().split("const GROUPS = [")[1].split("];")[0]
        for region, line in enumerate(x for x in menu.strip().split("\n")):                                       # the menu matches the data
            self.assertEqual(line.strip().strip(",").strip("'").split(", "), sorted(g["name"] for g in d["groups"] if g["region"] == region))
        for e in d["each"] + d["main"]:
            self.assertTrue(e["moe"] <= e["n"] / 2 and e["n"] >= 500 and in_city(*e["ll"]) and "Rikers Island" not in e["where"], e["where"])
            self.assertGreaterEqual(e["share"] + 1, 2 * by[G[e["g"]]]["city"] if by[G[e["g"]]]["city"] < 5 else by[G[e["g"]]]["city"] + 5)
        for group, place in (("Chinese", "Flushing-Willets Point"), ("Yiddish-speaking", "Borough Park"), ("Haitian", "Flatbush"), ("Italian", "Great Kills-Eltingville"), ("Korean", "Murray Hill-Broadway Flushing")):
            self.assertTrue(any(G[e["g"]] == group and place in e["where"] for e in d["each"]), group)
        for f in d["tracts"]["features"]:
            self.assertTrue(all(0 <= v <= 100 for k, v in f["properties"].items() if k[0] == "g"))
        self.assertTrue(all(in_city(*p["ll"]) and p["note"] for p in d["named"]))

    def test_restaurants(self):
        d, s = load("restaurants"), self.s["restaurants"]
        by = {r["name"]: r for r in d}
        self.assertEqual(len(by), len(d))
        self.assertEqual(sorted(r["nyt"] for r in d if "nyt" in r), list(range(1, 101)))
        self.assertEqual([sum(r.get("michelin") == k for r in d) for k in (3, 2, 1, 0)], [5, 15, 51, 76])     # as announced, less two upstate
        self.assertEqual((sum("fifty" in r for r in d), sum("eater" in r for r in d)), (13, 38))
        self.assertEqual((by["Kabawa"]["nyt"], by["Le Bernardin"]["michelin"], by["Atomix"]["fifty"], by["Le Bernardin"]["lists"]), (1, 3, 7, 4))
        for gone in ("Blue Hill at Stone Barns", "La Bastide by Andrea Calstier", "Dubrovnik"):     # not in the city
            self.assertNotIn(gone, by)
        for r in d:
            self.assertTrue(in_city(*r["ll"]) and r["cuisine"] and 1 <= r["lists"] <= 5, r["name"])
        self.assertEqual(s["nyt_outside"], sum("nyt" in r and r["boro"] != "Manhattan" for r in d))
        self.assertEqual({r["name"] for r in d if r["lists"] == 4}, {"Le Bernardin", "Kabawa", "Lei", "Le Veau d’Or"})     # named in a view

    def test_venues(self):
        d, s = load("venues"), self.s["venues"]
        names = {v["name"] for v in d}
        self.assertEqual(len(names), len(d))
        for must in ("Carnegie Hall", "Village Vanguard", "Apollo Theater", "Comedy Cellar", "The Joyce Theater", "Madison Square Garden", "St. George Theatre", "Lehman Center for the Performing Arts"):
            self.assertIn(must, names)
        for gone in ("Music Hall of Williamsburg", "Rockwood Music Hall", "Brooklyn Made", "B.B. King Blues Club & Grill", "PlayStation Theater"):    # closed
            self.assertNotIn(gone, names)
        broadway = [v for v in d if v["kind"] == 0]
        self.assertEqual((len(broadway), s["on_broadway"]), (41, 3))
        self.assertTrue(all(500 <= v["seats"] <= 2000 and v["boro"] == "Manhattan" for v in broadway))
        self.assertEqual({v["kind"] for v in d}, set(range(7)))
        self.assertEqual(set(s["by_boro"].values()) & {0}, set())
        self.assertEqual(sum(s["by_boro"].values()), len(d))
        for v in d:
            self.assertTrue(in_city(*v["ll"]) and v.get("web", "https://").startswith("http"), v["name"])
            self.assertNotIn("fordamphitheater", v.get("web", ""))                 # its old address now leads to a gambling site

    def test_every_module_is_preloaded(self):
        root = DATA.parent
        seen, queue = set(), [root / "js/app.js"]
        while queue:
            f = queue.pop().resolve()
            if f not in seen:
                seen.add(f)
                queue += [f.parent / m for m in re.findall(r"""(?:from |import\()'(\.[^']+)'""", f.read_text())]
        listed = re.findall(r'<link rel="modulepreload" href="([^"]+)">', (root / "index.html").read_text())
        self.assertEqual(sorted(listed), sorted(str(f.relative_to(root.resolve())) for f in seen), "update the modulepreload list in index.html")

    def test_inspections(self):
        d, s = load("inspections"), self.s["inspections"]
        n = len(d["n"])
        self.assertTrue(all(len(d[k]) == n for k in "axybcgsd"))
        self.assertEqual((n, sum(s["grades"])), (s["n"], n))
        self.assertGreater(n, 28000)
        self.assertLess(s["lost"], .03 * n)
        self.assertTrue(all(in_city(x, y) for x, y in zip(d["x"], d["y"])))
        for g, p, when, i in zip(d["g"], d["s"], d["d"], range(n)):
            self.assertTrue(when == 0 or 80000 < when <= int(s["asof"].replace("-", "")[2:]), when)
            if when == 0:
                self.assertEqual((g, p), (4, None))
        # The letter follows from the points, but for a handful the City has since changed
        off = sum(p is not None and "ABC"[g] != ("A" if p < 14 else "B" if p < 28 else "C") for g, p in zip(d["g"], d["s"]) if g < 3)
        self.assertLess(off, 20)
        self.assertEqual({f for _, f in d["cuisines"]}, set(range(len(d["families"]))))
        self.assertEqual(len({c for c, _ in d["cuisines"]}), len(d["cuisines"]))
        names = set(d["n"])
        self.assertTrue({"McDonald\u2019s", "Starbucks", "Katz\u2019s Delicatessen"} <= names, [x for x in names if "Katz" in x])
        self.assertGreater(s["a_pct"], 80)

    def test_national_parks(self):
        d = load("nps")
        codes = {f["properties"]["code"] for f in d["units"]["features"]}
        for f in d["units"]["features"]:
            self.assertTrue(in_city(*f["properties"]["at"]), f["properties"]["name"])
        self.assertEqual(len(d["gateway"]), 10)
        nps = {f["properties"]["code"] for f in d["units"]["features"] if f["properties"]["agency"] == "nps"}
        state = codes - nps
        self.assertEqual(nps, {"GATE", "STLI", "GOIS", "CACL", "FEHA", "AFBG", "STON", "THRB", "HAGR", "GEGR"})
        self.assertTrue({"shirley-chisholm", "clay-pit-ponds", "denny-farrell-riverbank", "roberto-clemente", "hudson-river-park"} <= state)
        self.assertNotIn("valley-stream", state)                                 # in Nassau County
        js = (DATA.parent / "js/layers/park-sites.js").read_text()
        self.assertEqual(set(re.findall(r"^  ([A-Z]{4}): \{ since", js, re.M)), nps)            # every site has its description
        self.assertEqual(set(re.findall(r"^  '([a-z-]+)': '", js, re.M)), state)
        # Hamilton Grange: the house in St. Nicholas Park and its old lot on Convent Avenue, not the stray lot at West 130th Street
        hg = next(f for f in d["units"]["features"] if f["properties"]["code"] == "HAGR")["geometry"]
        parts = hg["coordinates"] if hg["type"] == "MultiPolygon" else [hg["coordinates"]]
        self.assertEqual(len(parts), 2)
        self.assertTrue(all(min(p[1] for p in part[0]) > 40.82 for part in parts))

    def test_utilities(self):
        d, s = load("utilities"), self.s["utilities"]
        plants = {p["name"]: p for p in d["plants"]}
        self.assertEqual(len(plants), len(d["plants"]))
        self.assertGreater(plants["Ravenswood"]["mw"], 1500)
        for p in d["plants"] + d["subs"] + d["steam"] + d["users"]:
            self.assertTrue(in_city(*p["ll"]), p)
        self.assertTrue({"Champlain Hudson Power Express"} <= {f["properties"].get("name") for f in d["lines"]["features"]})
        self.assertTrue(all(f["properties"]["kv"] >= 69 for f in d["lines"]["features"]))
        who = lambda k, ll: {f["properties"]["name"] for f in d[k]["features"] if contains(f["geometry"], ll)}
        for ll, electric, gas in (([-73.985, 40.748], "Con Edison", "Con Edison"), ([-73.95, 40.65], "Con Edison", "National Grid"), ([-74.15, 40.58], "Con Edison", "National Grid"),
                                  ([-73.755, 40.603], "PSEG Long Island", "National Grid"), ([-73.89, 40.85], "Con Edison", "Con Edison")):    # midtown, Flatbush, Staten Island, Far Rockaway, Bronx
            self.assertEqual((who("electric", ll), who("gas", ll)), ({electric}, {gas}), ll)
        self.assertEqual(len(d["steam"]), 6)
        self.assertTrue(all(u["ll"][1] < 40.796 for u in d["users"]))               # Con Edison's steam stops at 96th Street
        self.assertGreater(s["steam_users"], 1000)
        self.assertEqual(s["reservoirs"], 19)
        self.assertTrue({"City Tunnel 1", "City Tunnel 2", "City Tunnel 3"} <= {f["properties"]["name"] for f in d["tunnels"]["features"]})

    def test_art(self):
        d = load("art")
        self.assertEqual(set(d), {"film", "picture", "haunt", "outdoor", "transit", "museum"})
        for k, xs in d.items():
            for x in xs:
                self.assertTrue(in_city(*x["ll"]), x)
                self.assertTrue(x["name"].strip() and (x.get("works") or x["text"].strip()), x)
        text = json.dumps(d, ensure_ascii=False)
        for bad in ("\ufffd", "Ã", "â€", "NULL", "<br", '"Q1'):
            self.assertNotIn(bad, text)
        at = {(k, x["name"]): x["ll"] for k, xs in d.items() for x in xs}
        for key, (lon, lat) in {("picture", "A Great Day in Harlem"): (-73.941, 40.807), ("picture", "Ramones"): (-73.991, 40.725), ("haunt", "Apollo Theater"): (-73.950, 40.810), ("outdoor", "Balto"): (-73.971, 40.770),
                                ("museum", "Museum of Modern Art"): (-73.978, 40.761), ("transit", "Times Sq-42 St"): (-73.987, 40.755)}.items():
            self.assertTrue(abs(at[key][0] - lon) < .003 and abs(at[key][1] - lat) < .003, (key, at[key]))
        films = {(x["name"], tuple(x["ll"])) for x in d["film"]}
        self.assertEqual(len({(x["name"], x["text"]) for x in d["film"]}), len(d["film"]))
        self.assertGreater(len(films), 350)
        many = Counter(x["name"] for x in d["film"])
        self.assertTrue(many["Hitch"] >= 7 and many["The Marvelous Mrs. Maisel"] >= 6 and many["The Godfather"] >= 3, many.most_common(5))
        self.assertGreater(sum(x["by"] == "TV series" for x in d["film"]), 30)
        for name, lon, lat in (("Men in Black", -73.8444, 40.744), ("Seinfeld", -73.908, 40.773), ("Joker", -73.9239, 40.8359), ("Joker", -73.9943, 40.6463), ("The Godfather", -74.1267, 40.6044), ("Marty", -73.887, 40.855)):
            self.assertTrue(any(n == name and abs(x - lon) < .002 and abs(y - lat) < .002 for n, (x, y) in films), name)      # one in each borough or more
        self.assertGreater(len(d["outdoor"]), 400)
        self.assertGreater(len(d["transit"]), 250)

    def test_votes(self):
        races, s = load("votes")["races"], self.s["votes"]
        self.assertEqual(len(races), s["races"])
        # published citywide results, rounded: Harris 68%, Trump 30% (2024); Biden 76% (2020); Mamdani 51% (2025)
        share = lambda r, i: 100 * r["city"][i] / sum(r["city"])
        by = {r["id"]: r for r in races}
        for key, i, want in [("pres24", 0, 68.1), ("pres24", 1, 30.0), ("pres20", 0, 76.2), ("mayor25", 0, 50.8)]:
            self.assertAlmostEqual(share(by[key], i), want, delta=0.3, msg=key)
        props = {y: load(f"votes/{y}") for y in ("prop25", "prop26")}
        self.assertEqual([k for p in props.values() for k in p["ids"]], [r["id"] for r in races if r["kind"] == "question"])
        self.assertEqual([len(p["ids"]) for p in props.values()], [6, 5])
        # citywide Yes shares, pinned from the first build so a changed download shows up.
        # 2025: 2 to 5 passed in the city, 1 and 6 did not. 2026: all five charter amendments passed.
        for k, want in zip(props["prop25"]["ids"] + props["prop26"]["ids"], [45.5, 58.5, 56.9, 58.5, 73.6, 47.2, 63.6, 62.0, 65.9, 67.9, 72.7]):
            self.assertAlmostEqual(share(by[k], 0), want, delta=0.3, msg=k)
        for r in races:
            if r["kind"] == "question":
                p = props[r["id"].split("_")[0]]
                j = p["ids"].index(r["id"])
                eds = [e | {"v": e["vs"][j] + [0]} for e in p["eds"]]
            else:
                eds = load(f"votes/{r['id']}")["eds"]
            self.assertEqual(len(eds), r["eds"])
            self.assertEqual([sum(e["v"][i] for e in eds) for i in range(len(r["city"]))], r["city"], r["id"])      # districts add up to the city
            self.assertEqual(sum(e["b"] for e in eds), r["ballots"])
            self.assertLess(r["lost"] / sum(r["city"]), 0.001, r["id"])                                            # votes in districts with no outline
            self.assertEqual({sum(r["boros"][b]) > 0 for b in r["boros"]}, {True})
            for e in eds:
                self.assertTrue(e["g"] and all(len(ring) >= 8 for poly in e["g"] for ring in poly), (r["id"], e["ad"], e["ed"]))
                self.assertLessEqual(sum(e["v"]), e["b"] + 5, (r["id"], e["ad"], e["ed"]))                          # no more votes than ballots
                if "s" in e:
                    self.assertTrue(-100 < e["s"] < 100)
            if r["before"]:
                self.assertGreater(r["moved"], 99)                                                                  # the earlier votes all land somewhere
                self.assertGreater(sum("s" in e for e in eds) / len(eds), 0.9)

    def test_streets(self):
        s, d = load("summary")["streets"], load("streets")
        self.assertEqual(len(d["streets"]), s["segments"])
        x0, y0 = d["origin"]
        for rows in (d["streets"], d["bikes"], d["buses"]):
            self.assertTrue(rows and all(in_city(x0 + r[0] / 1e5, y0 + r[1] / 1e5) for r in rows[::50]))
        widths = [r[3] for r in d["streets"] if r[3]]
        self.assertTrue(20 <= sorted(widths)[len(widths) // 2] <= 40)            # most city streets are 20 to 40 feet across
        walks = sorted(v for r in d["streets"] for v in r[4:6] if v)
        self.assertTrue(6 <= walks[len(walks) // 2] <= 16, walks[len(walks) // 2])
        self.assertTrue(40 < s["road_pct"] < 85 and 0 < s["no_sidewalk_pct"] < 30)
        self.assertTrue(all(v > 0 for v in s["bike_miles"] + s["bus_miles"]))
        for z, have in d["tiles"].items():
            files = {f"{p.parent.name}/{p.name.split('.')[0]}" for p in (DATA / "streets" / z).glob("*/*.pbf.gz")}
            self.assertEqual(files, set(have))

    def test_libraries(self):
        s, libs = load("summary")["libraries"], load("libraries")
        self.assertEqual(len(libs), s["n"])
        self.assertEqual([sum(b["sys"] == i for b in libs) for i in range(3)], s["by_system"])
        self.assertTrue(all(b["name"] and in_city(*b["ll"]) for b in libs))
        names = {b["name"] for b in libs}
        for n in ("Stephen A. Schwarzman Building", "Central Library", "Central Library, Jamaica", "St. George Library Center"):
            self.assertIn(n, names)
        self.assertFalse(any("Learning Center" in n or "Future" in n for n in names))
        self.assertTrue(s["quarter_pct"] < s["half_pct"] < 100)
        self.assertEqual(load("libraries_far")["type"], "Feature")
        books = load("bookstores")
        self.assertEqual(len(books), s["bookstores"])
        self.assertEqual(sum(v["bookstores"] for v in s["per_boro"].values()), len(books))
        self.assertTrue(all(b["name"] and in_city(*b["ll"]) for b in books))
        self.assertTrue(any("Strand" in b["name"] for b in books))
        self.assertFalse(any("Moleskine" in b["name"] for b in books))

    def test_groceries(self):
        d, s = load("groceries"), self.s["groceries"]
        self.assertEqual((len(d), sum(x["big"] for x in d)), (s["stores"], s["big"]))
        self.assertTrue(all(x["name"] and in_city(*x["ll"]) for x in d))
        big = {x["name"] for x in d if x["big"]}
        self.assertTrue({"Key Food", "Trader Joe’s", "Whole Foods Market", "Einhorn’s"} <= big, big)
        self.assertFalse({x["name"] for x in d if re.search(r"CVS|Duane Reade|Walgreens|Dollar|Gopuff|Chocola", x["name"])} & big)
        for w in ("half", "quarter"):
            self.assertLess(s[w]["desert_pct"], s[w]["away_pct"])
        self.assertLess(s["half"]["away_pct"], s["quarter"]["away_pct"])
        m = load("farmers_markets")
        self.assertEqual(len(m), s["markets"])
        self.assertTrue(all(x["name"] and x["days"] and in_city(*x["ll"]) for x in m))
        self.assertTrue(any(x["name"] == "Union Square Greenmarket" and x["all_year"] for x in m))
        far = load("groceries_far")
        self.assertEqual(set(far), {"half", "quarter"})

    def test_districts(self):
        d = load("districts")
        self.assertEqual([f["id"] for f in d["council"]["features"]], list(range(1, 52)))
        self.assertTrue(all(f["properties"]["who"] for k in ("council", "congress") for f in d[k]["features"]))
        self.assertEqual(self.s["districts"]["counts"]["community"], 59)
        self.assertFalse([f for f in d["council"]["features"] if any(w in f["properties"]["who"] for w in ("Speaker", "Leader", "Whip", "Dr."))])

    def test_growth(self):
        d, s = load("growth"), self.s["growth"]
        js = (DATA.parent / "js" / "layers" / "growth.js").read_text(encoding="utf-8")
        self.assertEqual(d["steps"], [int(y) for y in re.search(r"STEPS = \[([^\]]+)\]", js)[1].split(",")])
        text = re.sub(r"(.)~(\d+)~", lambda m: m[1] * int(m[2]), d["cells"])
        self.assertEqual(len(text), d["w"] * d["h"])
        self.assertEqual(len(text) - text.count("."), s["cells"])
        self.assertEqual(sum(map(sum, d["count"])), s["cells"])
        share = {int(y): v for y, v in s["share"].items()}
        self.assertEqual(sorted(share.values()), list(share.values()))
        self.assertTrue(12 < share[1900] < 20 and share[1930] > 50 and share[1660] < .1, share)
        self.assertTrue(10 < s["estimated"] < 17, "the map says about one square in seven")
        by = dict(zip(d["boros"], d["count"])); at = d["steps"].index
        # a square mile is 1,036 squares. Manhattan was mostly built by 1910, and Staten Island grew most after its bridge
        self.assertGreater(sum(by["Manhattan"][:at(1910) + 1]) / sum(by["Manhattan"]), .7)
        self.assertEqual(max(by["Staten Island"]), by["Staten Island"][at(1970)])
        P = {r[0]: sum(r[1:]) for r in d["people"]}
        self.assertEqual((P[1790], P[2020]), (49, 8804))
        self.assertTrue(all(abs(P[y] - n) <= 3 for y, n in ((1900, 3437), (1930, 6930), (1950, 7892), (1980, 7072), (2010, 8175))), P)
        self.assertTrue(all(in_city(*e["ll"]) or e["name"] == "Holland Tunnel" for e in d["events"]))
        self.assertEqual([e["y"] for e in d["events"]], sorted(e["y"] for e in d["events"]))
        lines = {(f["properties"]["n"], f["properties"]["y"]) for f in d["rail"]["features"]}
        self.assertIn(("IRT Third Avenue Line", 1878), lines)
        self.assertTrue(all(f["properties"]["y"] >= 1830 and f["properties"]["e"] >= f["properties"]["y"] for f in d["rail"]["features"]))
        self.assertEqual([f["properties"]["y"] for f in d["limits"]["features"]], [1660, 1874, 1895, 1898])
        self.assertIn("Collect Pond", {f["properties"].get("n") for f in d["shore"]["features"]})

    def test_flooding(self):
        d, s = load("flooding"), self.s["flooding"]
        text = re.sub(r"(.)~(\d+)~", lambda m: m[1] * int(m[2]), d["cells"])
        self.assertEqual(len(text), d["w"] * d["h"])
        self.assertTrue(set(text) <= set(".ABCDEFGHIJKLMNOP"))
        self.assertFalse(any((ord(c) - 65) % 4 == 3 for c in set(text) - {"."}), "today's sea does not flood")
        any_now, deep_now, any_later, deep_later, tide = s["streets"]
        self.assertTrue(deep_now < any_now < any_later and deep_now < deep_later < any_later and 0 < tide < 10, s)
        self.assertTrue(all(len(v) == 5 and v[1] <= v[0] and v[3] <= v[2] and max(v) <= 100 for v in d["by_nta"].values()))
        at = lambda lon, lat: text[int((d["north"] - lat) / d["dy"]) * d["w"] + int((lon - d["west"]) / d["dx"])]
        self.assertEqual(at(-73.829, 40.653), "M", "Hamilton Beach: tide by 2080")
        self.assertEqual(at(-74.01, 40.62), ".")
        n = {f["properties"]["name"]: f["properties"]["nta"] for f in load("nta")["features"]}
        self.assertTrue(20 < d["by_nta"][n["South Williamsburg"]][0] < 25, "the map says nearly a quarter")
        self.assertTrue(all(45 < d["by_nta"][n[k]][2] < 60 for k in ("Midwood", "Gravesend (South)", "Gravesend (West)")), "the map says about half")
        self.assertTrue(all(d["by_nta"][n[k]][4] > 50 for k in ("Breezy Point-Belle Harbor-Rockaway Park-Broad Channel", "Rockaway Beach-Arverne-Edgemere")))
        for i, sets in enumerate(d["tiles"]):
            self.assertTrue(all((DATA / f"flooding-{i}" / z / f"{t}.pbf.gz").exists() for z, have in sets.items() for t in have))

    def test_energy(self):
        d, s = load("energy"), self.s["energy"]
        p = d["points"]
        self.assertEqual({len(v) for v in p.values()}, {s["reports"]})
        self.assertTrue(all(5 <= e <= 1000 for e in p["eui"]) and all(0 <= x <= 100 for x in p["score"]) and set(p["kind"]) == set(range(9)))
        self.assertTrue(all(-7427000 < x < -7369000 for x in p["lon"]) and all(4049000 < y < 4092000 for y in p["lat"]))
        count = lambda lo, hi: sum(lo <= x < hi for x in p["score"])
        self.assertEqual(s["grades"], [count(85, 101), count(70, 85), count(55, 70), count(1, 55)])
        self.assertEqual([sum(g[i] for g in d["grades"]) for i in range(4)], s["grades"])
        t = dict(zip(d["kinds"], d["typical"]))
        self.assertEqual(max(t, key=t.get), "Hospitals")
        self.assertTrue(3.5 < t["Hospitals"] / t["Offices"] < 4.5)
        self.assertTrue(5500 < d["grades"][0][3] < 6500, "the map says around six thousand apartment buildings")
        esb = [i for i in range(s["reports"]) if abs(p["lon"][i] + 7398566) < 40 and abs(p["lat"][i] - 4074844) < 40]
        self.assertEqual([p["score"][i] for i in esb], [79], "Empire State Building")

    def test_sun(self):
        d, s = load("sun"), self.s["sun"]
        self.assertEqual(d["tiles"], sorted(load("age")["tiles"]))              # it reads heights from the building tiles
        grids = []
        for k in range(7):
            text = re.sub(r"(.)~(\d+)~", lambda m: m[1] * int(m[2]), load(f"sun-{k}")["cells"])
            self.assertEqual(len(text), d["w"] * d["h"])
            grids.append([-1 if c == "." else (ord(c) - 65 if c < "a" else ord(c) - 71) / 2 for c in text])
        land = [i for i, v in enumerate(grids[0]) if v >= 0]
        self.assertEqual(len(land), s["squares"])
        for k, g in enumerate(grids):
            v = [g[i] for i in land]
            self.assertLess(max(v), s["day"][k] + .6, "never more sun than daylight")
            self.assertAlmostEqual(sum(v) / len(v), s["city"][k], delta=.1)
            self.assertAlmostEqual(100 * sum(x < 2 for x in v) / len(v), s["dark_pct"][k], delta=5)      # the squares are rounded to half hours
        self.assertEqual(s["city"], sorted(s["city"], reverse=True))            # shorter days, longer shadows
        n = {f["properties"]["name"]: f["properties"]["nta"] for f in load("nta")["features"]}
        self.assertLess(d["by_nta"][n["Midtown-Times Square"]][6], 1)
        self.assertGreater(d["by_nta"][n["Central Park"]][6], 6)

    def test_upkeep(self):
        d, s = load("upkeep"), self.s["upkeep"]
        kinds = list(d["kinds"])
        for f in d["hex"]["features"]:
            p = f["properties"]
            self.assertGreaterEqual(p["u"], 20)
            self.assertLessEqual(p.get("clean", 0), p["n"])
            self.assertEqual(sum(p.get(k, 0) for k in kinds), p.get("B", 0) + p.get("C", 0))      # each violation is one kind and one class
        self.assertEqual(sum(s["kinds"].values()), s["open"])
        self.assertLess(s["open"], s["all_open"])
        self.assertAlmostEqual(10 * s["open"] / s["homes"], s["per10"], delta=.01)
        self.assertTrue(2_300_000 < s["homes"] < 3_000_000 and s["unplaced"] < .02 * s["drawn"])
        self.assertEqual(sorted(s["kinds"], key=s["kinds"].get)[-3:], ["pest", "fire", "wall"], "the finding names them in this order")
        n = {f["properties"]["name"]: f["properties"]["nta"] for f in load("nta")["features"]}
        rate = {k: 10 * (v["B"] + v["C"]) / v["u"] for k, v in d["by_nta"].items()}
        self.assertEqual({k for k, v in rate.items() if v > 10}, {n["Belmont"], n["Fordham Heights"]}, "the map says these have the most")
        town = d["by_nta"][n["Stuyvesant Town-Peter Cooper Village"]]
        self.assertTrue(town["u"] > 11000 and 45 <= town["B"] + town["C"] <= 55, "the map says about 50")
        self.assertTrue(all((DATA / "upkeep" / str(d["zoom"]) / f"{t}.pbf.gz").exists() for t in d["tiles"]))

    def test_trash(self):
        d, s = load("trash"), self.s["trash"]
        D, stops, ends = [f["properties"] for f in d["districts"]["features"]], d["stops"], d["ends"]
        self.assertEqual(len(D), 59)
        for p in D:
            self.assertEqual(set(p["to"]), {"refuse", "paper", "mgp", "food"})
            self.assertTrue(stops[p["to"]["refuse"]]["out"], "every district's trash has somewhere to end up")
        for x in stops:
            self.assertTrue(-74.3 < x["at"][0] < -73.7 and 40.5 < x["at"][1] < 41)
            if "out" in x:
                self.assertAlmostEqual(sum(o[1] for o in x["out"]), 1, delta=.002)
                for e, _, miles, how in x["out"]:                                       # never shorter than a straight line
                    a, b = x["at"], ends[e]["at"]
                    self.assertGreater(miles + (0 if how else 5), .89 * math.hypot((a[0] - b[0]) * math.cos(math.radians((a[1] + b[1]) / 2)), a[1] - b[1]) * 69)
        self.assertEqual(s["sent"], sum(x.get("tons", 0) for x in stops))
        self.assertAlmostEqual(sum(e["tons"] for e in ends), s["sent"], delta=20)
        self.assertLess(abs(s["sent"] / s["tons"]["refuse"] - 1), .1, "tons received and tons collected are counted separately, a few months apart")
        self.assertAlmostEqual(100 * sum(e["tons"] for e in ends if e["burn"]) / s["sent"], s["burn_pct"], delta=.1)
        first = lambda n: sum(p["to"]["refuse"] == n for p in D)
        self.assertEqual((stops[0]["name"], first(0), {p["cd"] // 100 for p in D if p["to"]["refuse"] == 0}), ("Reworld Essex, Newark", 8, {1}), "a view says eight Manhattan districts")
        self.assertEqual((stops[6]["name"], first(6), max(stops, key=lambda x: x.get("tons", 0))["name"]), ("Harlem River Yard, Bronx", 12, "Harlem River Yard, Bronx"), "a view says all twelve Bronx districts, and the most trash")
        self.assertEqual({stops[p["to"]["paper"]]["name"] for p in D if p["cd"] < 200}, {"West 59th Street paper pier"})
        buried = sorted((e for e in ends if not e["burn"]), key=lambda e: -e["tons"])
        self.assertEqual([e["state"] for e in buried[:3]], ["Virginia", "Virginia", "New York"], "the finding names them in this order")
        self.assertEqual(sum(x.get("barge", 0) for x in stops), 4)

    def test_dogs(self):
        d, s = load("dogs"), self.s["dogs"]
        Z = {f["properties"]["zip"]: f["properties"] for f in d["zips"]["features"]}
        B = [b for b, _ in d["breeds"]]
        self.assertEqual(sum(z["n"] for z in Z.values()), s["n"])
        self.assertTrue(80_000 < s["n"] < 96_459 and 11 < 100 * (1 - s["known"] / s["n"]) + 4 < 14, "about one license in twelve gives no breed")
        self.assertEqual([n for n, _ in d["names"][:3]], ["Luna", "Bella", "Coco"])
        self.assertEqual(B[:3], ["Poodle", "Shih tzu", "Labrador retriever"])
        self.assertFalse({n.lower() for n, _ in d["names"]} & {"unknown", "none", "name", "name not provided", "n/a", "dog"})
        for z in Z.values():
            self.assertEqual("breeds" in z, z["n"] >= 100)
            if "breeds" in z:
                self.assertLessEqual(sum(z["breeds"]), z["known"])
                self.assertEqual(z["top"][0][1], max(n for _, n in z["top"]))
        times = lambda k, b: Z[k]["breeds"][B.index(b)] / Z[k]["known"] / (d["breeds"][B.index(b)][1] / s["known"])
        self.assertTrue(all(3.5 < times(k, "Shiba inu") < 5 for k in ("11354", "11355")), "the map says about four times")
        self.assertGreater(min(times(k, "Jindo") for k in ("11222", "11211", "11101")), 3)
        lab = Z["11215"]
        self.assertEqual(round(lab["known"] / lab["breeds"][B.index("Labrador retriever")]), 9)
        first = Counter(B[max((i for i, b in enumerate(B) if "unspecified" not in b), key=lambda i: z["breeds"][i])] for z in Z.values() if "breeds" in z)
        self.assertLessEqual({b for b, n in first.items() if n > 2}, {"Poodle", "Shih tzu", "Labrador retriever", "Yorkshire terrier", "Chihuahua", "Pit bull"}, "each needs a color of its own")
        self.assertEqual(len(d["runs"]), s["runs"])

    def test_honors(self):
        d, s = load("honors"), self.s["honors"]
        n = len(d["n"])
        self.assertTrue(n == s["n"] > 4000 and all(len(d[k]) == n for k in "bxytwkal"))
        self.assertTrue(all(d["n"]) and max(map(len, d["b"])) <= 341)
        self.assertTrue(all(-74.27 < x < -73.69 and 40.49 < y < 40.92 for x, y in zip(d["x"], d["y"])))
        self.assertEqual([d["w"].count(k) for k in range(3)], [s["she"], s["he"], s["neither"]])
        self.assertTrue(20 < s["she_pct"] < 26 and 73 < s["since2000_pct"] < 78, "the finding says three-quarters since 2000")
        (a, b), (c, e) = s["she_by"]["before"], s["she_by"]["since"]
        self.assertGreater(c / (c + e), 2 * a / (a + b))
        by = dict(zip(d["n"], d["w"]))
        self.assertEqual([by["Audre Lorde Way"], by["Joey Ramone Place"], by["Hip Hop Boulevard"]], [0, 1, 2])
        near = {m for m, x, y in zip(d["n"], d["x"], d["y"]) if abs(x + 73.946) < .012 and abs(y - 40.811) < .009}
        self.assertTrue({"Ella Baker Terrace", "James Baldwin Place", "James Brown Way"} <= near and any("Malcolm X" in m for m in near), "a view names them")
        music = {m for m, k in zip(d["n"], d["k"]) if k >> 4 & 1}
        self.assertTrue({"Joey Ramone Place", "Beastie Boys Square", "Celia Cruz Boulevard", "Wu-Tang Clan District"} <= music, {"Joey Ramone Place", "Beastie Boys Square", "Celia Cruz Boulevard", "Wu-Tang Clan District"} - music)

    def test_landmarks(self):
        d, s = load("landmarks"), self.s["landmarks"]
        A = [f["properties"] for f in d["areas"]["features"]]
        self.assertEqual([sum(p["k"] == k for p in A) for k in (0, 2)], [s["areas"], s["scenic"]])
        self.assertEqual([p["n"] for p in A if p["k"] == 0 and p["y"] == 1965], ["Brooklyn Heights Historic District"])
        self.assertEqual({p["n"]: p["y"] for p in A if p["k"] == 0}["SoHo-Cast Iron Historic District"], 1973)
        self.assertTrue(all(1965 <= p["y"] <= 2026 for p in A))
        self.assertTrue(len(d["x"]) == len(d["y"]) == len(d["s"]) >= s["buildings"] > 30000)
        self.assertEqual([d["s"].count(k) for k in range(len(d["styles"]))], s["styles"])
        self.assertTrue(3.5 < s["pct"] < 4.5 and s["boro_pct"][0] == max(s["boro_pct"]))
        self.assertTrue(.2 < s["styles"][-1] / sum(s["styles"]) < .3, "a caveat says about a quarter")
        for t in d["tiles"]:
            self.assertTrue((DATA / "landmarks" / str(d["zoom"]) / f"{t}.pbf.gz").exists())

    def test_tickets(self):
        d, s = load("tickets"), self.s["tickets"]
        self.assertEqual(sum(s["kinds"].values()), s["n"])
        self.assertEqual(s["codes"][0][0], "21", "street cleaning is the quiz answer")
        self.assertTrue(.18 < s["codes"][0][1] / s["n"] < .22, "one in five")
        self.assertTrue(73 <= s["placed_pct"] <= 78, "three-quarters are on the map")
        self.assertAlmostEqual(sum(f["properties"]["n"] for f in d["hex"]["features"]) / s["placed"], 1, delta=.01)
        self.assertEqual(sum(f["properties"]["blocks"] for f in d["hex"]["features"]), s["blocks"])
        self.assertEqual(s["top"][0][:3], ["West 47 Street", "5 Avenue", "Avenue of the Americas"])
        self.assertTrue(16000 < s["top"][0][3] and round(s["top"][0][3] / 365) == 45)
        self.assertTrue(50 < s["top1_manhattan_pct"] < 95)
        for k, h in d["hours"].items():
            self.assertTrue(len(h) == 24 and .97 < sum(h) / s["kinds"][k] <= 1)
        self.assertEqual(d["hours"]["clean"].index(max(d["hours"]["clean"])), 9)
        self.assertLess(d["days"]["clean"][0], .001 * sum(d["days"]["clean"]), "no sweeping on Sundays")
        for q in (*d["block_q"].values(), *d["hex_q"].values()):
            self.assertEqual(q, sorted(set(q)), "legend steps must rise")
        for t in d["tiles"]:
            self.assertTrue((DATA / "tickets" / str(d["zoom"]) / f"{t}.pbf.gz").exists())

    def test_tap(self):
        d, s = load("tap"), self.s["tap"]
        Z = {f["properties"]["zip"]: f["properties"] for f in d["zips"]["features"]}
        self.assertEqual(sum(y[0] for y in d["years"].values()), s["n"])
        self.assertGreater(sum(z["n"] for z in Z.values()), .99 * s["n"])
        for z in Z.values():
            self.assertTrue(z["n"] >= z["any"] >= z["five"] >= z["over"])
        self.assertTrue(all(Z[k]["any"] > .6 * Z[k]["n"] for k in ("11378", "11379")), "a view says more than 6 in 10")
        h = [Z[k] for k in ("10026", "10027", "10030")]
        self.assertAlmostEqual(sum(z["any"] for z in h) / sum(z["n"] for z in h), .1, delta=.02)

    def test_outdoor(self):
        d, s = load("inspections"), self.s["inspections"]
        self.assertEqual(len(d["o"]), s["outdoor"])
        self.assertTrue(set(d["o"].values()) <= {1, 2, 3} and s["outdoor_lost"] < 100)
        self.assertEqual(s["sidewalk"] + s["roadway"] - sum(v == 3 for v in d["o"].values()), s["outdoor"])
        self.assertGreater(s["outdoor_boro"][0], .6 * s["outdoor"])

    def test_sales(self):
        d, s = load("sales"), self.s["sales"]
        H, N = d["hoods"], {f["properties"]["nta"]: f["properties"] for f in load("nta")["features"]}
        self.assertEqual(sum(h["all"]["n"] for h in H.values()), s["all"]["n"])
        self.assertEqual(sum(s[k]["n"] for k in d["kinds"]), s["all"]["n"])
        self.assertTrue(set(H) <= set(N) and s["painted_pct"] > 95 and s["dropped"]["nowhere"] < 100)
        self.assertEqual((len(d["years"]), len(d["worth"]), d["worth"][0]), (10, 10, d["rise"]))
        self.assertEqual(d["worth"], sorted(d["worth"], reverse=True))
        for h in H.values():
            for v in h.values():
                self.assertTrue(len(v["h"]) == 10 and ("m" not in v or v["q"][0] <= v["m"] <= v["q"][1]))
        real = lambda m, h: m / h / s["rise"] - 1
        self.assertTrue(real(s["one"]["m"], s["one"]["h"][0]) > .1 and max(real(s[k]["m"], s[k]["h"][0]) for k in ("condo", "coop")) < 0, "the finding compares them")
        at = lambda name: next(H[n] for n, p in N.items() if p["name"] == name)
        for name in ("West Village", "Tribeca-Civic Center", "Hell's Kitchen"):
            self.assertLess(real(at(name)["all"]["m"], at(name)["all"]["h"][0]), -.25, name)
        self.assertTrue(1.8e6 < at("Upper East Side-Carnegie Hill")["coop"]["m"] < 2e6 and 150e3 < at("Bedford Park")["coop"]["m"] < 180e3)
        self.assertTrue(.7 < real(at("Bedford-Stuyvesant (East)")["one"]["m"], at("Bedford-Stuyvesant (East)")["one"]["h"][0]) < .8)
        for name in ("Borough Park", "South Williamsburg"):
            i = next(p["income"] for p in N.values() if p["name"] == name)
            self.assertGreaterEqual(round(at(name)["all"]["m"] / i), 30, name)
        for t in d["tiles"]:
            self.assertTrue((DATA / "sales" / str(d["zoom"]) / f"{t}.pbf.gz").exists())

    def test_night(self):
        d, s = load("night"), self.s["night"]
        self.assertTrue(len({len(d[k]) for k in "naxykt"}) == 1 and len(d["n"]) == s["places"] > 10000)
        self.assertEqual([d["k"].count(k) for k in range(5)], s["kinds"])
        self.assertTrue(all(-74.27 < x < -73.69 and 40.49 < y < 40.92 for x, y in zip(d["x"], d["y"])))
        self.assertEqual(s["top_bars"][0][0], "East Village", "the quiz answer")
        self.assertTrue(len(d["stations"]) > 400 and all(len(x["h"]) == 11 for x in d["stations"]))
        self.assertEqual(sum(sum(x["h"][6:10]) for x in d["stations"]), s["late"])
        j = next(x["h"] for x in d["stations"] if x["n"] == "Jefferson St")
        self.assertGreater(sum(j[6:10]) / sum(j[:3]), .8, "a view says nearly as many")
        self.assertEqual(sum(p[2] for p in d["noise"]) + s["noise_lost"], s["noise"])
        self.assertEqual(sum(d["noise_hours"]), s["noise"])
        self.assertEqual({n for n, _ in s["top_noise"][:3]}, {"Williamsburg", "Bushwick (West)", "Ridgewood"})

    def test_queens_addresses(self):
        import sys
        sys.path.insert(0, str(DATA.parent / "scripts"))
        from build import address
        self.assertEqual([address("111-16 ROCKAWAY BEACH BLVD"), address("153 11 UNION TPKE", True), address("41 40TH ST", True), address("232 EAST 6TH STREET")],
                         ["111-16 Rockaway Beach Blvd", "153-11 Union Tpke", "41 40th St", "232 East 6th Street"])
        for name in ("night", "safety"):
            self.assertNotRegex((DATA / f"{name}.json").read_text(), r'"\d+ to \d+ [A-Z]')

    def test_company_names(self):
        import sys
        sys.path.insert(0, str(DATA.parent / "scripts"))
        try:
            from build import company_name
        except ImportError:
            self.skipTest("needs the build tools")
        self.assertEqual([company_name(x) for x in ("184TH REALTY GROUP LLC", "Jane Doe", "ST. MARK'S HOUSING CORP.")], ["184th Realty Group LLC", "", "St Mark’s Housing Corp"])

    def test_sheds(self):
        d, s = load("sheds"), self.s["sheds"]
        p = d["points"]
        self.assertEqual({len(v) for v in p.values()}, {s["n"]})
        self.assertTrue(5000 < s["n"] < 8500, "the City counted 7,427 in August 2026")
        self.assertEqual([p["why"].count(i) for i in range(5)], s["why"])
        self.assertEqual(round(sum(p["feet"]) / 5280), s["miles"])
        self.assertTrue(all(0 <= x < 7000 for x in p["days"]) and all(a.strip() for a in p["addr"]))
        self.assertTrue(all(-7427000 < x < -7369000 for x in p["lon"]) and all(4049000 < y < 4092000 for y in p["lat"]))
        old = max(range(s["n"]), key=lambda i: p["days"][i])
        self.assertEqual((p["addr"][old], round(p["days"][old] / 365.25)), ("605 East 9 Street", 16), "the map names it")
        riis = [i for i in range(s["n"]) if -7397900 < p["lon"][i] < -7397200 and 4072000 < p["lat"][i] < 4072700 and "FDR" in p["addr"][i]]
        self.assertTrue(riis and all(p["why"][i] == 0 for i in riis))
        names = {f["properties"]["name"]: f["properties"]["nta"] for f in load("nta")["features"]}
        self.assertEqual(round(d["by_nta"][names["Harlem (North)"]][1] / 30.44), 17)
        # Buildings with an unsafe facade should mostly be under the facade law.
        unsafe = [w for w, r in zip(p["why"], p["report"]) if r == 3]
        self.assertGreater(unsafe.count(0) / len(unsafe), .9)

    def test_heat(self):
        d, s = load("heat"), self.s["heat"]
        text = re.sub(r"(.)~(\d+)~", lambda m: m[1] * int(m[2]), d["cells"])
        self.assertEqual(len(text), d["w"] * d["h"])
        code = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"
        v = [code.index(c) - 26 for c in text if c != "."]
        self.assertLess(abs(sum(v) / len(v)), .5, "measured from the city's own average")
        self.assertEqual(s["days"], 24)
        self.assertTrue(-12 < s["parks"] < -8 and 95 < s["mean_f"] < 110, s)
        n = {f["properties"]["name"]: d["by_nta"].get(f["properties"]["nta"]) for f in load("nta")["features"]}
        self.assertTrue(-11.5 < n["Central Park"] < -10.5, "the map says about 11")
        ok = {f["properties"]["name"] for f in load("nta")["features"] if f["properties"]["ok"]}
        hot = sorted((k for k in ok if n[k] is not None), key=lambda k: -n[k])[:8]
        self.assertTrue({"South Richmond Hill", "South Ozone Park", "Jamaica"} <= set(hot), hot)
        z = {f["properties"]["zip"]: f["properties"] for f in d["zips"]["features"]}
        self.assertEqual({p["risk"] for p in z.values()}, {1, 2, 3, 4, 5})
        self.assertTrue(all(z[k]["risk"] == 5 for k in ("10030", "10037", "10039", "10454", "10456")), "Harlem and the South Bronx")
        self.assertEqual(sum(s["risk_pop"]), sum(p["pop"] for p in z.values()))

    def test_jobs(self):
        d, s = load("jobs"), self.s["jobs"]
        N, name = len(d["hoods"]), {f["properties"]["nta"]: f["properties"]["name"] for f in load("nta")["features"]}
        self.assertTrue(len(d["od"]) == len(d["away"]) == len(d["into"]) == len(d["by_kind"]) == N and all(len(r) == N for r in d["od"]))
        self.assertEqual(sum(s["kinds"]), s["n"])
        self.assertEqual(len(d["kinds"]), len(s["kinds"]))
        held = [sum(r) for r in d["by_kind"]]
        self.assertGreater(sum(held) / s["n"], .995)
        # people counted by where they live and by where they work must agree, neighborhood by neighborhood
        for i in range(N):
            self.assertLessEqual(abs(held[i] - sum(r[i] for r in d["od"]) - sum(d["into"][i])), max(50, .02 * held[i]), name[d["hoods"][i]])
        at = {name[h]: i for i, h in enumerate(d["hoods"])}
        mid, bp = at["Midtown-Times Square"], at["Borough Park"]
        self.assertEqual((max(held), round(held[mid], -3)), (held[mid], 658000))
        self.assertTrue(.37 < sum(d["into"][mid]) / held[mid] < .43, "the map says four in ten")
        self.assertTrue(.28 < d["od"][bp][bp] / (sum(d["od"][bp]) + sum(d["away"][bp])) < .33, "the map says three in ten")
        self.assertTrue(all((DATA / "jobs" / z / f"{t}.pbf.gz").exists() for z, have in d["tiles"].items() for t in have))

    def test_rats(self):
        d, s = load("rats"), self.s["rats"]
        self.assertEqual(len(d["months"]), 36)
        self.assertEqual(sum(m[0] for m in d["months"]), s["n"])
        self.assertEqual(sum(m[0] for m in d["months"][24:]), sum(s["year"]))
        self.assertAlmostEqual(100 * s["year"][1] / sum(s["year"]), s["pct"], delta=.06)
        self.assertTrue(all(f["properties"]["n"] >= 20 and f["properties"]["r"] <= f["properties"]["n"] for f in d["hex"]["features"]))
        self.assertLessEqual(sum(f["properties"]["n"] for f in d["hex"]["features"]), s["n"])
        self.assertTrue(all((DATA / "rats" / str(d["zoom"]) / f"{t}.pbf.gz").exists() for t in d["tiles"]))
        def near(lon, lat):       # the rate within about half a mile
            p = [f["properties"] for f in d["hex"]["features"] if abs(f["geometry"]["coordinates"][0][0][0] - lon) < .009 and abs(f["geometry"]["coordinates"][0][0][1] - lat) < .007]
            return sum(x["r"] for x in p) / sum(x["n"] for x in p)
        self.assertTrue(.2 < near(-73.921, 40.699) < .3, near(-73.921, 40.699))
        self.assertTrue(.28 < near(-73.879, 40.877) < .4, near(-73.879, 40.877))
        self.assertLess(near(-73.944, 40.6655), .1)

    def test_birds(self):
        d, s = load("birds"), self.s["birds"]
        P, B = d["places"], d["birds"]
        self.assertEqual((len(P), len(B)), (s["places"], s["birds"]))
        self.assertTrue(all(in_city(*p["ll"]) for p in P))
        self.assertTrue(all(len(p[k]) == 12 for p in P for k in ("lists", "kinds", "seen")))
        self.assertTrue(all((k > 0) == (n >= 20) for p in P for k, n in zip(p["kinds"], p["lists"])))
        self.assertTrue(all(max(p["seen"]) <= p["all"] <= s["kinds"] for p in P))
        self.assertTrue(all(len(b["s"]) == 12 * len(P) for b in B))
        self.assertEqual(len({b["name"] for b in B}), len(B))
        self.assertFalse([b["name"] for b in B if re.search(r"\bowls?\b", b["name"], re.I)])       # crowds harm owls, so nobody can look them up
        self.assertTrue(all((DATA / "birds" / f"{b['f']}.webp").exists() and b["by"] and b["page"] for b in B))
        self.assertTrue(all(re.match(r"CC BY|CC0|Public domain", b["lic"]) for b in B), {b["lic"] for b in B})      # photos anyone may reuse
        # the calendar everyone agrees on: orioles in May, ducks in winter, terns in summer, cardinals all year
        letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"
        def months(name):
            row = next(b["s"] for b in B if b["name"] == name)
            return [sum((letters.index(row[12 * p + m]) / 63) ** 2 for p in range(len(P))) for m in range(12)]
        peak = lambda name: months(name).index(max(months(name))) + 1
        self.assertEqual(peak("Baltimore Oriole"), 5)
        self.assertIn(peak("Bufflehead"), (12, 1, 2, 3))
        self.assertIn(peak("Common Tern"), (5, 6, 7, 8))
        cardinal = months("Northern Cardinal")
        self.assertGreater(min(cardinal), .4 * max(cardinal))
        self.assertEqual(s["month"].index(max(s["month"])) + 1, 5)

    def test_affordable(self):
        d, s = load("affordable"), self.s["affordable"]
        p, H = d["p"], d["plan"]
        n = len(d["names"])
        self.assertTrue(all(len(v) == n for v in p.values()))
        self.assertTrue(all(in_city(x / 1e5, y / 1e5) for x, y in zip(p["x"], p["y"])))
        self.assertEqual([len(d["nycha"])] + [p["k"].count(k) for k in range(1, 6)], s["sites"])
        self.assertEqual([sum(v["n"] for v in d["nycha"])] + [sum(h for h, k in zip(p["n"], p["k"]) if k == i) for i in range(1, 6)], s["homes"])
        self.assertTrue(all(a <= b for a, b in zip(p["n"], p["h"])))                  # never more affordable homes than homes
        self.assertTrue(all(b and "None" not in b and " to " not in b for _, b in d["names"]))
        # NYCHA's own fact sheet for January 2026: 146,255 public housing apartments, and 31,310 turned over to private managers
        self.assertLess(abs(s["homes"][0] - 146255), 4000)
        self.assertLess(abs(s["homes"][1] - 31310), 2500)
        by_name = lambda name: sum(h for (a, _), h in zip(d["names"], p["n"]) if a == name)
        self.assertEqual((by_name("Co-op City"), round(by_name("Starrett City"), -1)), (15372, 5880))
        self.assertEqual(sum(v["n"] for v in d["nycha"] if v["name"].startswith("Queensbridge")), 3147)
        for k, v in d["areas"].items():
            self.assertLessEqual(sum(v[:5]), v[6], k)
        bands = ["extremely_low", "very_low", "low", "moderate", "middle"]
        self.assertEqual(sum(H["n"]) + s["hidden"]["homes"], s["plan"])
        self.assertTrue(all(sum(H[b][i] for b in bands) <= H["n"][i] <= H["t"][i] for i in range(len(H["n"]))))
        self.assertTrue(all(2014 <= y <= 2026 for y in H["y0"]))
        self.assertTrue(all(in_city(x / 1e5, y / 1e5) for x, y in zip(H["x"], H["y"])))

    def test_crossings(self):
        d, s = load("crossings"), self.s["crossings"]
        n = len(d["n"])
        self.assertTrue(all(len(d[k]) == n for k in "xybfrn"))
        self.assertEqual((n, len(d["shapes"]), n + len(d["big"])), (s["n"], s["big"], s["total"]))
        self.assertEqual(s["records"], n + s["closed"] + s["parts"])
        self.assertTrue(all(in_city(x, y) for x, y in zip(d["x"], d["y"])))
        self.assertTrue(all(1840 < y <= 2026 for y in d["b"]))
        self.assertTrue(all(f >= 15 for f in d["f"]))
        big = {b["name"]: b for b in d["big"]}
        self.assertEqual(len(big), len(d["big"]))
        self.assertEqual({b["toll"] for b in d["big"]}, {"pa", "mta", "hh", "rock", "abb", "free", "foot", "train", "shut"})
        self.assertEqual(sum(b["toll"] == "pa" for b in d["big"]), 6)
        self.assertEqual(sum(b["toll"] == "mta" for b in d["big"]), 6)
        self.assertEqual((big["Brooklyn Bridge"]["y"], big["Brooklyn Bridge"]["toll"], big["Holland Tunnel"]["t"]), (1883, "free", 1))
        self.assertTrue(all(b["f"] is None or 100 <= b["f"] <= 18000 for b in d["big"]))
        self.assertEqual([b["name"] for b in d["big"] if b["f"] is None], ["Park Avenue (Harlem River Lift) Bridge", "Arthur Kill Vertical Lift Bridge", "Pelham Bay Bridge", "149th Street Tunnel"])
        # No small dot repeats a major bridge: same length, and right beside it. One viaduct from 1960 happens to match the Macombs Dam Bridge.
        for b in d["big"]:
            for x, y, f, name in zip(d["x"], d["y"], d["f"], d["n"]):
                if (b["name"], name) != ("Macombs Dam Bridge", "Harlem River Drive over train tracks"):
                    self.assertFalse(b["f"] and abs(f - b["f"]) < 5 and f > 500 and abs(x - b["ll"][0]) + abs(y - b["ll"][1]) < .02, (b["name"], name))

    def test_waterfront(self):
        d, s = load("waterfront"), load("summary")["waterfront"]
        S = d["sites"]
        self.assertEqual([sum(x["k"] == k for x in S) for k in range(6)], s["kinds"])
        self.assertTrue(all(x["name"] and in_city(*x["ll"]) and "'" not in x["name"] for x in S))
        for k in range(6):
            names = [x["name"] for x in S if x["k"] == k]
            self.assertEqual(len(names), len(set(names)), k)
        by = {(x["k"], x["name"]): x for x in S}
        for key in ((0, "Whitehall Terminal"), (0, "Rockaway"), (1, "Great Kills Park boat ramp"), (3, "Orchard Beach"), (3, "Jacob Riis Park"), (4, "Steeplechase Pier"), (5, "Fort Tilden")):
            self.assertIn(key, by)
        self.assertFalse(any("Beach Boulevard" in x["name"] or "Channel Dr" in x["name"] for x in S if x["k"] == 0))        # shuttle bus stops
        self.assertEqual(sum(x.get("free", 0) for x in S), s["free"])
        self.assertEqual(sum(x.get("fish", 0) for x in S), s["pier_fish"])
        self.assertEqual(max((x for x in S if x["k"] == 3), key=lambda x: x.get("n", 0))["name"], "Rockaway Beach")
        for f in d["beaches"]["features"]:
            self.assertEqual(S[f["properties"]["i"]]["k"], 3)
        self.assertEqual({f["properties"]["name"] for f in d["lines"]["features"]}, {"Astoria", "East River", "Rockaway-Soundview", "South Brooklyn", "St. George", "Staten Island Ferry"})
        self.assertEqual({f["properties"]["name"] for f in d["routes"]["features"]}, {"NY Waterway", "Seastreak", "Liberty Landing Ferry", "Statue City Cruises"})
        across = {x["name"]: x for x in d["across"]}
        self.assertTrue({"Hoboken Terminal", "Paulus Hook, Jersey City", "Port Imperial, Weehawken", "South Amboy", "Belford", "Ellis Island"} <= set(across))
        self.assertTrue(all(x["by"] for x in across.values()))
        self.assertFalse(set(across) & {x["name"] for x in S})                 # not counted among the city's landings
        parks = {f["properties"]["name"] for f in d["parks"]["features"]}
        self.assertTrue({"Brooklyn Bridge Park", "Hudson River Park", "Governors Island", "Domino Park"} <= parks)
        self.assertFalse(parks & {"Hart Island", "North Brother Island", "Freshkills Park"})
        self.assertTrue(s["per_boro"]["Queens"] < s["half_pct"] < s["per_boro"]["Manhattan"])

    def test_watersheds(self):
        d = load("watersheds")
        F = d["watershed"]["features"]
        self.assertEqual({f["properties"]["g"] for f in F}, set(range(10)))
        self.assertAlmostEqual(sum(d["watershed_pct"]), 100, delta=.2)
        for place, at, basin, by in (("Upper West Side", (-73.98, 40.785), "hudson", "Hudson"), ("Highbridge", (-73.926, 40.84), "harlem", "Harlem"), ("Botanical Garden", (-73.877, 40.862), "bronx", "Bronx"), ("Co-op City", (-73.828, 40.873), "sound", "Eastchester"),
                                     ("Flushing Meadows", (-73.845, 40.745), "east", "Flushing"), ("Bushwick", (-73.92, 40.70), "east", "Newtown"), ("Gowanus", (-73.985, 40.678), "upper", "Gowanus"), ("St. Albans", (-73.765, 40.69), "jamaica", "Head of Bay"),
                                     ("New Dorp", (-74.11, 40.57), "lower", "Lower"), ("Rossville", (-74.21, 40.555), "kills", "Arthur Kill"), ("Brighton Beach boardwalk", (-73.961, 40.5745), "ocean", "Atlantic")):
            hit = [f["properties"] for f in F if contains(f["geometry"], at)]
            self.assertEqual(len(hit), 1, place)                      # areas do not overlap
            self.assertTrue(hit[0]["c"] == basin and by in hit[0]["n"], (place, hit))

    def test_land(self):
        d, s = load("land"), self.s["land"]
        self.assertTrue(395 < s["high_ft"] < 415, "Todt Hill is about 401 to 410 feet")
        for k in ("shares", "surface_pct", "bedrock_pct"):
            self.assertAlmostEqual(sum(d[k]), 100, delta=.5)
        self.assertEqual([f["properties"]["ft"] for f in d["contours"]["features"]][:5], [20, 40, 60, 80, 100])
        self.assertEqual((len(d["surface"]["features"]), len(d["bedrock"]["features"])), (10, 13))
        self.assertTrue(100 < s["deep_ft"] < 125 and in_city(*s["deep_at"]))
        self.assertEqual(len({f["properties"]["n"] for f in d["ponds"]["features"] if "d" in f["properties"]}), s["ponds_known"])
        for f in d["depth_lines"]["features"]:
            self.assertEqual(f["properties"]["ft"] % 20, 0)
        z0, z1 = d["zooms"]
        self.assertTrue(all(list((DATA / k / str(z)).glob("*/*.webp")) for k in ("land", "depth") for z in range(z0, z1 + 1)))

    def test_evacuation_zones(self):
        self.assertEqual([f["properties"]["zone"] for f in load("evac")["features"]], [1, 2, 3, 4, 5, 6])


class StreetsPlan(unittest.TestCase):
    """What was read from the plan must agree with what the plan prints."""
    @classmethod
    def setUpClass(cls):
        cls.a, cls.f, cls.s = load("plan_areas")["areas"], load("plan_facts"), load("summary")
        cls.nta = {f["properties"]["nta"]: f["properties"] for f in load("nta")["features"]}

    def test_tiers_match_printed_population(self):
        printed = [float(v[:-1]) for v in self.f["tiers"]["rows"][0][1:]]
        for tier, want in zip((2, 1, 0), printed):
            got = sum(self.nta[k]["pop"] for k, v in self.a.items() if v["tier"] == tier) / 1e6
            self.assertLess(abs(got / want - 1), 0.02, (3 - tier, got, want))
            self.assertIn(sum(v["tier"] == tier for v in self.a.values()), (65, 66))

    def test_census_shading_matches_census_figures(self):
        real = {"density": lambda k, v: self.nta[k]["density"], "nonwhite": lambda k, v: 100 - self.nta[k]["race"][1], "lowincome": lambda k, v: v["poverty"]}
        for m, get in real.items():
            order = sorted(self.a, key=lambda k: get(k, self.a[k]))
            miss = [abs(i * 5 // len(order) - self.a[k][m]) for i, k in enumerate(order)]
            self.assertLess(max(miss), 2, m)
            self.assertGreater(miss.count(0) / len(miss), 0.8, m)

    def test_traced_lines_match_the_printed_maps(self):
        for name, (kept, right) in self.s["plan"]["fit"].items():
            self.assertGreater(kept, 0.95, name)
            self.assertGreater(right, 0.85, name)

    def test_bus_corridors(self):
        b = [f["properties"] for f in load("plan_bus")["features"]]
        self.assertEqual([x["n"] for x in b], list(range(1, 51)))
        self.assertEqual(sum("r" in x["status"] for x in b), 5, "the plan names five rapid bus corridors")

    def test_every_plan_feature_is_in_the_city(self):
        def points(c):
            if isinstance(c[0], float):
                yield c
            else:
                for x in c:
                    yield from points(x)
        vz, fr = load("plan_vz"), load("plan_freight")
        for fc in (vz["corridors"], vz["spots"], vz["areas"], load("plan_bus"), load("plan_bike"), load("plan_overlap"), fr["added"], fr["offhour"], fr["industrial"], fr["landings"]):
            self.assertTrue(fc["features"])
            for f in fc["features"]:
                for x, y, *_ in points(f["geometry"]["coordinates"]):
                    self.assertTrue(-74.27 < x < -73.69 and 40.48 < y < 40.93, (x, y))

    def test_figures_cite_a_page(self):
        f = self.f
        for x in f["goals"] + f["built"] + f["today"] + [i for g in f["promises"] for i in g["items"]]:
            self.assertTrue(1 <= x["page"] <= 97 and x["find"])
        for c in f["cities"]:
            self.assertEqual(len(c["values"]), 9, c["id"])


if __name__ == "__main__":
    unittest.main()

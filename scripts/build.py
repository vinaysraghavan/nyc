"""Turn the raw downloads in .cache/ into the small JSON files the site loads.

    .venv/bin/python scripts/build.py         # everything
    .venv/bin/python scripts/build.py plan       # only the Streets Plan maps
    .venv/bin/python scripts/build.py buildings  # only the building age map
    .venv/bin/python scripts/build.py dots       # only who lives where
    .venv/bin/python scripts/build.py trees      # only the map of every city tree
    .venv/bin/python scripts/build.py parks      # only the park map
    .venv/bin/python scripts/build.py zoning     # only the zoning map
    .venv/bin/python scripts/build.py lead       # only lead pipes (buildings must be built first)
    .venv/bin/python scripts/build.py housing    # only new housing
    .venv/bin/python scripts/build.py buses      # only bus speeds
    .venv/bin/python scripts/build.py schools    # only schools and colleges
    .venv/bin/python scripts/build.py groceries  # only grocery stores and food deserts
    .venv/bin/python scripts/build.py libraries  # only public libraries
    .venv/bin/python scripts/build.py streets    # only the street map
    .venv/bin/python scripts/build.py votes      # only the voting map
    .venv/bin/python scripts/build.py safety     # only the police and fire map
    .venv/bin/python scripts/build.py pollution  # only the pollution map
    .venv/bin/python scripts/build.py utilities  # only the utilities map
    .venv/bin/python scripts/build.py art        # only the art map
    .venv/bin/python scripts/build.py subway     # only the subway maps
    .venv/bin/python scripts/build.py neighborhoods  # only the neighborhood measures
    .venv/bin/python scripts/build.py restrooms  # only public restrooms
    .venv/bin/python scripts/build.py districts  # only political districts
    .venv/bin/python scripts/build.py land       # only elevation and geology
    .venv/bin/python scripts/build.py waterfront # only ways to reach the water
    .venv/bin/python scripts/build.py birds     # only birdwatching
    .venv/bin/python scripts/build.py crossings  # only bridges and tunnels
    .venv/bin/python scripts/build.py affordable # only public and affordable housing
    .venv/bin/python scripts/build.py growth     # only the timelapse of the city's growth
    .venv/bin/python scripts/build.py flooding   # only where rain floods
    .venv/bin/python scripts/build.py jobs       # only where people work
    .venv/bin/python scripts/build.py rats       # only rat inspections
    .venv/bin/python scripts/build.py heat       # only summer heat
    .venv/bin/python scripts/build.py sheds      # only sidewalk sheds
    .venv/bin/python scripts/build.py energy     # only energy use in large buildings
    .venv/bin/python scripts/build.py sun        # only hours of sun (about four minutes)
    .venv/bin/python scripts/build.py upkeep     # only housing violations
    .venv/bin/python scripts/build.py trash      # only where trash goes
    .venv/bin/python scripts/build.py dogs       # only licensed dogs
    .venv/bin/python scripts/build.py honors     # only streets named for people
    .venv/bin/python scripts/build.py landmarks  # only landmarks and historic districts
    .venv/bin/python scripts/build.py tickets    # only parking tickets
    .venv/bin/python scripts/build.py tap        # only lead in tap water
    .venv/bin/python scripts/build.py sales      # only home sales
    .venv/bin/python scripts/build.py night      # only nightlife
    .venv/bin/python scripts/build.py bikes      # only Citi Bike rides (about a minute)

Every derived number the site states in prose also comes from here (summary.json),
so text and maps cannot drift apart.
"""
import base64, concurrent.futures, csv, datetime as dt, html, io, json, math, pathlib, re, shutil, sys, unicodedata, warnings, zipfile
from collections import Counter, defaultdict
from itertools import islice
from xml.etree import ElementTree

import h3
import numpy as np
import pyproj
import shapely
from shapely.geometry import shape, mapping

from fetch import BIKE_MONTH, DEM_STEP, DOGS_YEAR, ELECTIONS, ENERGY_YEAR, HEAT_DAYS, JOBS_YEAR, NIGHTS, RATS_FROM, SALES_FROM, SALES_KINDS, SALES_TO, SHEDS_ON, TICKETS_YEAR, TRASH_FROM, TRASH_TO, TRASH_YEAR, UPKEEP_FROM, UPKEEP_ON, YEAR_END
from tiles import TileWriter, write_dots, write_points

ROOT = pathlib.Path(__file__).resolve().parent.parent
CACHE, OUT = ROOT / ".cache", ROOT / "data"
SQM_PER_SQMI = 2_589_988
LAT0 = 40.72
KX, KY = 111_320 * math.cos(math.radians(LAT0)), 110_950   # metres per degree near NYC
MIN_POP = 1000            # below this, survey rates are too shaky to color
DOT_STEPS = {8: 20, 12: 5, 14: 1}     # tile zoom: people per dot. Each set keeps every dot of the one before it.
rng = np.random.default_rng(2026)

INCOME_EDGES = [0, 10, 15, 20, 25, 30, 35, 40, 45, 50, 60, 75, 100, 125, 150, 200]   # $ thousands
GROUPS = ["Hispanic", "White", "Black", "Asian", "Other or multiracial"]
C311 = {"Noise - Residential": "noise", "HEAT/HOT WATER": "heat", "Illegal Parking": "parking",
        "Rodent": "rodent", "Street Condition": "street", "Dirty Condition": "dirty", "Illegal Dumping": "dirty"}
DECADES = ["Before 1900"] + [f"{y}s" for y in range(1900, 2030, 10)]


def load(name):
    return json.loads((CACHE / name).read_text())


def rows(name):
    with (CACHE / name).open(newline="") as f:
        yield from csv.DictReader(f)


def write(name, obj):
    p = OUT / name
    p.write_text(json.dumps(obj, separators=(",", ":"), allow_nan=False))
    print(f"{name:16} {p.stat().st_size / 1e6:6.2f} MB")


def num(s):
    try:
        return float(s)
    except (TypeError, ValueError):
        return 0.0


def metric_area(geoms):
    """Planar area in m2 using a local equirectangular scale (fine at city size)."""
    return shapely.area(shapely.transform(geoms, lambda c: c * [KX, KY]))


def locate(geoms, lon, lat):
    """Index of the polygon holding each point, or -1."""
    out = np.full(len(lon), -1)
    pt, poly = shapely.STRtree(geoms).query(shapely.points(lon, lat), predicate="within")
    out[pt] = poly
    return out


def coverage(geoms, metres):
    """Simplify polygons that share borders without opening gaps between them."""
    return shapely.make_valid(shapely.coverage_simplify(geoms, metres / KX))


def geo(g, digits=5):
    def r(c):
        return [round(c[0], digits), round(c[1], digits)] if isinstance(c[0], float) else [r(x) for x in c]
    g = shapely.force_2d(g)
    if g.geom_type == "GeometryCollection":
        g = shapely.unary_union([p for p in g.geoms if "Polygon" in p.geom_type])
    m = json.loads(json.dumps(mapping(g)))
    return {"type": m["type"], "coordinates": r(m["coordinates"])}


# ---------- neighborhoods and survey data ----------

def median_income(b):
    """Median from summed income brackets; medians of tracts cannot be averaged."""
    total, half, run = b.sum(), b.sum() / 2, 0
    if total <= 0:
        return None
    for i, n in enumerate(b):
        if run + n >= half and n > 0:
            if i == len(INCOME_EDGES) - 1:
                return 200_000.0
            lo, hi = INCOME_EDGES[i], INCOME_EDGES[i + 1]
            return 1000 * (lo + (hi - lo) * (half - run) / n)
        run += n
    return None


def ratio(est, moe, nums, den, minus=()):
    """Percent and its 90% margin of error (Census Bureau formula for proportions)."""
    d = est[den] - sum(est[m] for m in minus)
    n = sum(est[x] for x in nums)
    if d <= 0:
        return None, None
    md = math.sqrt(moe[den] ** 2 + sum(moe[m] ** 2 for m in minus))
    mn = math.sqrt(sum(moe[x] ** 2 for x in nums))
    p = n / d
    inner = mn ** 2 - (p * md) ** 2
    if inner < 0:
        inner = mn ** 2 + (p * md) ** 2
    return round(100 * p, 1), round(100 * math.sqrt(inner) / d, 1)


def survey(est, moe):
    v = {}
    b = np.array([est[f"B19001{i:03}"] for i in range(2, 18)])
    se = np.array([moe[f"B19001{i:03}"] for i in range(2, 18)]) / 1.645
    v["income"] = median_income(b)
    if v["income"]:
        sims = [median_income(np.clip(rng.normal(b, se), 0, None)) or 0 for _ in range(300)]
        v["income"], v["income_moe"] = round(v["income"], -2), round(1.645 * float(np.std(sims)), -2)
    t = lambda table, *ids: [f"{table}{i:03}" for i in ids]
    v["burden"], v["burden_moe"] = ratio(est, moe, t("B25070", 7, 8, 9, 10), "B25070001", t("B25070", 11))
    v["nocar"], v["nocar_moe"] = ratio(est, moe, t("B25044", 3, 10), "B25044001")
    v["transit"], v["transit_moe"] = ratio(est, moe, t("B08301", 10), "B08301001")
    v["college"], v["college_moe"] = ratio(est, moe, t("B15003", 22, 23, 24, 25), "B15003001")
    v["poverty"], v["poverty_moe"] = ratio(est, moe, t("C17002", 2, 3), "C17002001")
    v["owners"], v["owners_moe"] = ratio(est, moe, t("B25003", 2), "B25003001")
    v["crowded"], v["crowded_moe"] = ratio(est, moe, t("B25014", 5, 6, 7, 11, 12, 13), "B25014001")      # more than one person per room
    v["offline"], v["offline_moe"] = ratio(est, moe, t("B28002", 12, 13), "B28002001")                   # no internet subscription at home
    v["foreign"], v["foreign_moe"] = ratio(est, moe, t("B05002", 13), "B05002001")
    v["english"], v["english_moe"] = ratio(est, moe, t("C16002", 4, 7, 10, 13), "C16002001")              # no one 14 or older speaks English very well
    v["children"], v["children_moe"] = ratio(est, moe, t("B01001", 3, 4, 5, 6, 27, 28, 29, 30), "B01001001")
    v["seniors"], v["seniors_moe"] = ratio(est, moe, t("B01001", *range(20, 26), *range(44, 50)), "B01001001")
    v["walkbike"], v["walkbike_moe"] = ratio(est, moe, t("B08301", 18, 19), "B08301001")
    v["home"], v["home_moe"] = ratio(est, moe, t("B08301", 21), "B08301001")
    v["longtrip"], v["longtrip_moe"] = ratio(est, moe, t("B08303", 12, 13), "B08303001")                 # an hour or more each way
    return v


def race(est):
    h, w, b, a = (est[f"B03002{i:03}"] for i in (12, 3, 4, 6))
    return [h, w, b, a, max(0, est["B03002001"] - h - w - b - a)]


AGES = ["Under 18", "18 to 34", "35 to 49", "50 to 64", "65 and older"]


def ages(est):
    """People in each of AGES. The table lists men in rows 3 to 25 and women in the same order in rows 27 to 49."""
    return [sum(est[f"B01001{i + k:03}"] for i in range(a, b) for k in (0, 24)) for a, b in ((3, 7), (7, 13), (13, 16), (16, 20), (20, 26))]


def acs():
    tracts, release = {}, None
    for f in sorted(CACHE.glob("acs_0*.json")) + sorted(CACHE.glob("acsmore_0*.json")):     # two downloads of the same tracts, merged
        d = load(f.name)
        assert release in (None, d["release"]), "the ACS downloads are from different years: run fetch.py --refresh"
        release = d["release"]
        for gid, tables in d["data"].items():
            est, moe = tracts.get(gid[-11:], ({}, {}))
            for t in tables.values():
                est |= {k: v or 0 for k, v in t["estimate"].items()}
                moe |= {k: v or 0 for k, v in t["error"].items()}
            tracts[gid[-11:]] = est, moe
    return tracts, release


# ---------- one dot for every few people ----------

def building_batches(size=20_000):
    """Main buildings (no garages) in file order, a batch at a time: outlines, lot numbers, heights in feet."""
    csv.field_size_limit(1 << 28)
    main = (r for r in rows("buildings.csv") if r["feature_code"] == "2100")
    pairs = zip(main, rows("building_lots.csv"), strict=True)
    while batch := list(islice(pairs, size)):
        assert all(a["bin"] == b["bin"] for a, b in batch), "buildings.csv and building_lots.csv are from different days: run fetch.py --refresh"
        yield (shapely.from_wkt(np.array([a["the_geom"] for a, _ in batch], dtype=object)), [lot(b["mappluto_bbl"]) for _, b in batch],
               np.array([max(10.0, num(b["height_roof"])) for _, b in batch]))


def building_heights():
    """Height in feet of every outline in buildings.csv, in order. Garages and other small structures have none recorded, so they get a typical one."""
    lots = rows("building_lots.csv")
    for r in rows("buildings.csv"):
        if r["feature_code"] != "2100":
            yield LOW_FEET
            continue
        b = next(lots)
        assert b["bin"] == r["bin"], "buildings.csv and building_lots.csv are from different days: run fetch.py --refresh"
        yield max(LOW_FEET, round(num(b["height_roof"])))


def lot(bbl):
    return int(float(bbl)) if bbl else 0


def age_table(data):
    """The percent of each neighborhood's people in each age group."""
    sums = defaultdict(lambda: np.zeros(len(AGES)))
    for f in load("tracts.geojson")["features"]:
        if e := data.get(f["properties"]["geoid"]):
            sums[f["properties"]["nta2020"]] += ages(e[0])
    return {k: [round(100 * x / v.sum(), 1) for x in v.tolist()] for k, v in sorted(sums.items()) if v.sum()}


def people_dots(tract_geom, tract_ids, data):
    """Give each census tract its dots, share them among its homes, and put each inside a building on that lot."""
    H = [(lot(r["bbl"]), num(r["longitude"]), num(r["latitude"]), num(r["unitsres"])) for r in rows("lot_homes.csv") if r["latitude"]]
    bbl, at, units = np.array([h[0] for h in H]), np.array([h[1:3] for h in H]), np.array([h[3] for h in H])
    by_tract = defaultdict(list)
    for j, t in enumerate(locate(tract_geom, at[:, 0], at[:, 1]).tolist()):
        if t >= 0:
            by_tract[t].append(j)
    rng = np.random.default_rng(2026)
    lots, group, carry, no_homes = [], [], [0.0] * len(GROUPS), 0
    draw, age, left = np.random.default_rng(18), [], np.zeros(len(AGES))      # ages get their own dice, so adding them moved no dots
    for t in sorted(range(len(tract_ids)), key=lambda t: tract_ids[t]):
        if tract_ids[t] not in data:
            continue
        e = data[tract_ids[t]][0]
        if t not in by_tract:
            no_homes += e["B01003001"]
            continue
        here = np.array(by_tract[t])
        first = len(group)
        for g, people in enumerate(race(e)):
            carry[g] += people      # carry remainders so totals stay right
            k = int(carry[g]); carry[g] -= k
            lots.append(rng.choice(here, k, p=units[here] / units[here].sum())); group += [g] * k
        # Deal the tract's ages to its dots by chance. The survey tables used here don't link age to race, so neither do the dots.
        n, by_age = len(group) - first, np.array(ages(e), float)
        want = (n * by_age / by_age.sum() if by_age.sum() else np.zeros(len(AGES))) + left
        k = np.maximum(0, np.floor(want)).astype(int)
        while k.sum() != n:
            k[np.argmax(want - k) if k.sum() < n else np.argmin(np.where(k > 0, want - k, np.inf))] += 1 if k.sum() < n else -1
        left = want - k
        dealt, mine = draw.permutation(np.repeat(np.arange(len(AGES)), k)), np.array(group[first:], int)
        age.append(dealt[np.lexsort((dealt, mine))])           # in order within each group, for the even sampling below
    lots, group, age = np.concatenate(lots), np.array(group), np.concatenate(age)

    # Choose a building on each dot's lot, favoring the ones with more floor space.
    on_lot, n = defaultdict(list), 0
    for g, bb, high in building_batches():
        for k, (b, v) in enumerate(zip(bb, (metric_area(g) * high).tolist())):
            on_lot[b].append((n + k, v))
        n += len(g)
    spot = np.full(len(lots), -1)
    order = np.argsort(lots, kind="stable")
    for mine in np.split(order, np.flatnonzero(np.diff(lots[order])) + 1):
        if here := on_lot.get(int(bbl[lots[mine[0]]])):
            w = np.array([v for _, v in here])
            spot[mine] = rng.choice([i for i, _ in here], len(mine), p=w / w.sum())
    del on_lot

    # Lots with no matching building keep the old method: near the middle of the lot.
    xy = at[lots] + rng.normal(0, 14, (len(lots), 2)) / [KX, KY]
    want = defaultdict(list)
    for d, b in enumerate(spot.tolist()):
        if b >= 0:
            want[b].append(d)
    n = 0
    for g, *_ in building_batches():
        for k in range(len(g)):
            if ds := want.get(n + k):
                x0, y0, x1, y1 = g[k].bounds
                got = np.empty((0, 2))
                while len(got) < len(ds):            # throw darts at the building's box and keep the ones that land inside
                    p = rng.uniform((x0, y0), (x1, y1), (4 * len(ds) + 8, 2))
                    got = np.vstack([got, p[shapely.contains_xy(g[k], p[:, 0], p[:, 1])]])
                xy[ds] = got[:len(ds)]
        n += len(g)

    tiles, size = {}, 0
    shutil.rmtree(OUT / "dots", ignore_errors=True)
    for z, per in DOT_STEPS.items():
        # People are in order of tract, group, then age, so taking every nth one keeps each of them in proportion.
        tiles[z], b = write_dots(OUT / "dots", "dots", xy[::per, 0], xy[::per, 1], {"g": group[::per], "a": age[::per]}, z, rng)
        size += b
    print(f"dots/            {size / 1e6:6.2f} MB in {sum(map(len, tiles.values()))} tiles")
    write("dots.json", {"groups": GROUPS, "per": DOT_STEPS, "counts": np.bincount(group).tolist(), "ages": AGES, "age_counts": np.bincount(age).tolist(), "by_nta": age_table(data), "tiles": tiles})
    return {"n": len(group), "unplaced": round(no_homes), "in_buildings": round(100 * float((spot >= 0).mean()), 1)}


# ---------- when every building was built ----------

TILE_ZOOM = 13

def buildings():
    """Hexagons for the citywide view and one outline per building for close up, both from the City's building file."""
    csv.field_size_limit(1 << 28)
    src, tiles = rows("buildings.csv"), TileWriter(OUT / "buildings", "buildings", TILE_ZOOM)
    centers, year, code = [], [], []
    pipes = lead_lots()
    pipe = {r["bin"]: pipes[lot(r["mappluto_bbl"])] for r in rows("building_lots.csv") if lot(r["mappluto_bbl"]) in pipes}      # so the lead map can share these tiles
    high = building_heights()                                                                                                    # and the sun map
    while batch := [r for r in islice(src, 20_000)]:        # in batches, because the outlines are too big to hold at once
        g = shapely.from_wkt(np.array([r["the_geom"] for r in batch], dtype=object))   # plain text arrays would pad every outline to the longest
        props = []
        for r in batch:
            y, n = int(num(r["construction_year"])), " ".join(r["name"].split())
            y = y if 1650 <= y <= dt.date.today().year else 0            # blank, or a planned date
            year.append(y); code.append(r["feature_code"])
            props.append({"y": y} | ({} if code[-1] == "2100" else {"g": 1 if code[-1] == "5110" else 2}) | ({"n": n} if n else {}) | ({"l": pipe[r["bin"]]} if code[-1] == "2100" and r["bin"] in pipe else {}) | {"h": next(high)})
        centers.append(shapely.get_coordinates(shapely.centroid(g)))
        tiles.add(shapely.simplify(g, .4 / KX), props)
    year, code, c = np.array(year), np.array(code), np.vstack(centers)
    main = code == "2100"                                          # the rest are garages, canopies, tanks, and the like

    dated = main & (year > 0)
    dec = np.clip(year // 10 - 189, 0, len(DECADES) - 1)
    cells, years = defaultdict(lambda: [0] * len(DECADES)), defaultdict(list)
    for (lo, la), y, d in zip(c[dated].tolist(), year[dated].tolist(), dec[dated].tolist()):
        h = h3.latlng_to_cell(la, lo, 9)
        cells[h][d] += 1
        years[h].append(y)
    hexes = []
    for h, n in sorted(cells.items()):
        if sum(n) < 5:
            continue
        ring = [[round(b, 5), round(a, 5)] for a, b in h3.cell_to_boundary(h)]
        hexes.append({"type": "Feature", "id": len(hexes), "geometry": {"type": "Polygon", "coordinates": [ring + ring[:1]]},
                      "properties": {"n": sum(n), "med": int(np.median(years[h])), **{f"c{k}": int(v) for k, v in enumerate(np.cumsum(n))}}})
    hist = np.bincount(dec[dated], minlength=len(DECADES)).astype(int).tolist()

    have, size = tiles.finish()
    print(f"buildings/       {size / 1e6:6.2f} MB in {len(have)} tiles")
    write("age.json", {"decades": DECADES, "hist": hist, "zoom": TILE_ZOOM, "tiles": have, "hex": {"type": "FeatureCollection", "features": hexes}})
    return {"total": int(dated.sum()), "median": int(np.median(year[dated])), "undated": int((main & (year == 0)).sum()),
            "drawn": len(year), "garages": int((code == "5110").sum())}


# ---------- every city tree ----------

TREE_KINDS = {"Quercus": 0, "Platanus": 1, "Acer": 2, "Gleditsia": 3}      # the four most common; all others are 4
TRUNK_EDGES = [6, 12, 18, 24]                                             # inches across
TREE_ZOOMS, TREE_SHARE = [8, 13], 4                                        # from afar, draw one tree in four


def species(s):
    """'Acer rubrum 'Red Sunset' - 'Red Sunset' red maple' to ('Acer rubrum', 'red maple')."""
    latin, _, common = re.sub(r"'[^']*'", "", s.replace(" – ", " - ")).partition(" - ")
    latin, common = " ".join(latin.split()), " ".join(common.split())
    if latin in ("", "Unknown"):
        return "", ""
    return latin, {"Ginkgo biloba": "Ginkgo"}.get(latin, common)      # the City calls it "maidenhair tree"


def central_park_trees(lon, lat):
    """Trees in Central Park seen by a laser scan from the air, leaving out those the City already lists. Returns positions and heights in feet."""
    import pyogrio
    from pyproj import Transformer
    park = max((f for f in load("parks.geojson")["features"] if f["properties"]["signname"] == "Central Park"), key=lambda f: num(f["properties"]["acres"]))
    park = shapely.make_valid(shape(park["geometry"]))
    box = Transformer.from_crs(4326, 2263, always_xy=True).transform_bounds(*park.bounds)
    _, _, g, (feet, _) = pyogrio.raw.read(CACHE / "canopy_trees.gdb", layer="treecentroids_2021_nyc", columns=["Height", "Radius"], bbox=box)
    c = shapely.get_coordinates(shapely.from_wkb(g))
    c = np.column_stack(Transformer.from_crs(2263, 4326, always_xy=True).transform(c[:, 0], c[:, 1]))
    keep = shapely.contains_xy(park, c[:, 0], c[:, 1]) & (feet >= 8)
    c, feet = c[keep], feet[keep]
    _, gap = shapely.STRtree(shapely.points(np.column_stack([lon, lat]) * [KX, KY])).query_nearest(shapely.points(c * [KX, KY]), return_distance=True, all_matches=False)
    new = gap > 5
    return c[new], np.round(feet[new]).astype(int)


def every_tree():
    rng = np.random.default_rng(2026)
    lon, lat, inches, latin, common = [], [], [], [], defaultdict(Counter)
    for r in rows("trees.csv"):
        x, y = r["geometry"][6:-1].split()
        l, c = species(r["genusspecies"])
        d = num(r["dbh"])
        lon.append(float(x)); lat.append(float(y)); latin.append(l); common[l][c] += 1
        inches.append(round(d) if 1 <= d <= 100 else 0)                    # blank, or too wide to be real
    lon, lat, inches = np.array(lon), np.array(lat), np.array(inches)
    names = Counter(latin).most_common()
    cap = lambda s: s[:1].upper() + s[1:]
    listed = [[cap(common[l].most_common(1)[0][0]) or l or "Kind not recorded", l, TREE_KINDS.get(l.split(" ")[0], 4), n] for l, n in names]
    at = {l: i for i, (l, _) in enumerate(names)}
    s = np.array([at[l] for l in latin])
    kind = np.array([k for _, _, k, _ in listed])[s]
    size = np.where(inches == 0, 5, np.digitize(inches, TRUNK_EDGES))       # 5 means not recorded
    far, near = TREE_ZOOMS
    total, counts = len(s), (np.bincount(kind, minlength=5).tolist(), np.bincount(size, minlength=6).tolist())
    # Central Park's trees come from a scan, so each has a height in place of a kind and a trunk. They get a number of their own.
    cp, feet = central_park_trees(lon, lat)
    more = np.full(len(cp), 1)
    lon, lat = np.r_[lon, cp[:, 0]], np.r_[lat, cp[:, 1]]
    kind, size, s, wide = np.r_[kind, more * 5], np.r_[size, more * 5], np.r_[s, more * len(listed)], np.r_[inches, feet]
    some = rng.random(len(s)) < 1 / TREE_SHARE
    tiles = {}
    tiles[far], a = write_dots(OUT / "trees", "trees", lon[some], lat[some], kind[some] * 6 + size[some], far, rng)
    tiles[near], b = write_points(OUT / "trees", "trees", lon, lat, {"g": kind * 6 + size, "s": s, "d": wide}, near, rng)
    print(f"trees/           {(a + b) / 1e6:6.2f} MB in {sum(map(len, tiles.values()))} tiles ({a / 1e6:.2f} MB for the citywide view)")
    write("trees.json", {"species": listed, "kinds": counts[0], "sizes": counts[1], "park": {"s": len(listed), "n": len(cp)},
                         "edges": TRUNK_EDGES, "share": TREE_SHARE, "tiles": tiles})
    return {"total": total, "central_park": len(cp), "central_park_ft": int(np.median(feet)), "species": len(names), "median": int(np.median(inches[inches > 0]))}


# ---------- parks ----------

PARK_KINDS = {"Flagship Park": 0, "Community Park": 0, "Neighborhood Park": 0, "Historic House Park": 0,
              "Playground": 1, "Schoolyard": 1, "Jointly Operated Playground": 1, "Recreational Field/Courts": 1,
              "Nature Area": 2, "Waterfront Facility": 2, "Garden": 3}       # all others are 4: medians, plazas, parkways, and so on


def parks():
    """City parks by kind, and the residential areas outside the City's own walking distance of one."""
    yards = load("schoolyards.geojson")["features"]
    for f in yards:
        p = f["properties"]
        where = " ".join(w if any(c.isdigit() for c in w) or not w.isupper() else w.title() for w in (p["address"] or p["location"]).split())
        p.update(signname=f"Schoolyard at {where}", typecategory="Schoolyard")
    F = sorted(load("parks.geojson")["features"] + yards, key=lambda f: -num(f["properties"]["acres"]))     # big first, so small ones draw on top
    G = shapely.make_valid(np.array([shape(f["geometry"]) for f in F]))
    nta = load("nta.geojson")["features"]
    N = shapely.make_valid(np.array([shape(f["geometry"]) for f in nta]))
    land = shapely.union_all(N)
    lived_in = shapely.union_all(N[[f["properties"]["ntatype"] == "0" for f in nta]])
    walk = shapely.union_all(shapely.make_valid(np.array([shape(f["geometry"]) for f in load("walkpark.geojson")["features"]])))
    H = np.array([(num(r["longitude"]), num(r["latitude"]), num(r["unitsres"])) for r in rows("lot_homes.csv") if r["latitude"]])
    shapely.prepare(walk)
    near = shapely.contains_xy(walk, H[:, 0], H[:, 1])
    feats, tally = [], Counter()
    for i, (f, g) in enumerate(zip(F, shapely.make_valid(shapely.simplify(G, 2 / KX)))):
        p = f["properties"]
        k = PARK_KINDS.get(p["typecategory"], 4)
        tally[k] += 1
        feats.append({"type": "Feature", "id": i, "geometry": geo(g), "properties": {
            "n": " ".join((p["signname"] or p["name311"] or "Unnamed").replace("*", "").split()), "k": k, "t": p["typecategory"], "a": round(num(p["acres"]), 2)}})
    gap = lived_in.difference(walk).difference(shapely.union_all(G))
    gap = shapely.MultiPolygon([q for q in shapely.get_parts(shapely.simplify(gap, 5 / KX)) if q.geom_type == "Polygon" and float(metric_area(np.array([q]))[0]) > 4000])
    write("parks.json", {"kinds": [tally[k] for k in range(5)], "parks": {"type": "FeatureCollection", "features": feats},
                         "gap": {"type": "Feature", "properties": {}, "geometry": geo(gap)}})
    on_land = shapely.intersection(shapely.union_all(G), land)
    acres = [num(f["properties"]["acres"]) for f in F]
    return {"n": len(F) - len(yards), "schoolyards": len(yards), "top10_pct": round(100 * sum(acres[:10]) / sum(acres), 1), "land_pct": round(100 * float(metric_area(np.array([on_land]))[0] / metric_area(np.array([land]))[0]), 1),
            "homes_near_pct": round(100 * float(H[near, 2].sum() / H[:, 2].sum()), 1)}


# ---------- zoning ----------

def zoning():
    """Every zoning district, what may be built there, and how much, plus shop overlays and special districts."""
    src = load("nyzd.geojson")
    code = [f["properties"]["ZONEDIST"].strip() for f in src["features"]]
    poly = lambda name: shapely.make_valid(np.array([shape(f["geometry"]) for f in load(name)["features"]]))
    land = shapely.union_all(poly("nta.geojson"))
    shapely.prepare(land)
    on_land = lambda g: np.where(shapely.covers(land, g), g, shapely.intersection(g, land))      # districts reach out over the water

    # Floor limits by district: the figure the City gives most of the lots that lie wholly inside one.
    best = {}
    for r in rows("zone_limits.csv"):
        if int(r["n"]) > best.get(r["zonedist1"], (0,))[0]:
            best[r["zonedist1"]] = (int(r["n"]), *(round(num(r[k]), 2) for k in ("residfar", "commfar", "mnffar")))
    def limits(c):
        if c in best:
            return best[c][1:]
        m, _, r = c.partition("/")                                       # a pair with no lot of its own: combine its halves
        return (best[r][1], *best[m][2:]) if r in best and m in best else (0, 0, 0)
    def use(c):                                                           # 0 homes, 1 commercial, 2 industry, 3 industry and homes, 4 parks, 5 other
        return 4 if c == "PARK" else 3 if "/" in c else {"R": 0, "C": 1, "M": 2}.get(c[0], 5) if c != "BPC" else 5

    g = on_land(poly("nyzd.geojson"))
    area = metric_area(g) / SQM_PER_SQMI
    codes = sorted(set(code), key=lambda c: [int(x) if x.isdigit() else x for x in re.split(r"(\d+)", c)])
    at = {c: i for i, c in enumerate(codes)}
    by_code, by_use = Counter(), Counter()
    for c, a in zip(code, area.tolist()):
        by_code[c] += a; by_use[use(c)] += a
    info = [[c, use(c), *limits(c), round(by_code[c], 3)] for c in codes]
    feats = [{"type": "Feature", "id": i, "properties": {"z": at[c], "u": use(c), "f": max(limits(c))}, "geometry": geo(s)}
             for i, (c, s) in enumerate(zip(code, coverage(g, 4))) if not s.is_empty and shapely.area(s) > 0]
    shops = shapely.simplify(shapely.union_all(on_land(poly("nyco.geojson"))), 3 / KX)
    special = [{"type": "Feature", "properties": {"n": " ".join(f["properties"]["SDNAME"].split())}, "geometry": geo(shapely.simplify(s, 4 / KX))}
               for f, s in zip(load("nysp.geojson")["features"], poly("nysp.geojson"))]
    write("zoning.json", {"codes": info, "uses": [round(by_use[k], 2) for k in range(6)], "zones": {"type": "FeatureCollection", "features": feats},
                          "shops": {"type": "Feature", "properties": {}, "geometry": geo(shops)}, "special": special})
    built_on = sum(v for k, v in by_use.items() if k < 4)
    low = sum(a for c, a in by_code.items() if re.match(r"R[1-5](?!\d)", c))
    no_homes = sum(a for c, a in by_code.items() if use(c) < 4 and not limits(c)[0])
    return {"edited": src["edited"], "districts": sum(use(c) < 4 for c in codes), "homes_only_pct": round(100 * by_use[0] / built_on, 1),
            "low_pct": round(100 * low / by_use[0], 1), "no_homes_pct": round(100 * no_homes / built_on, 1)}


# ---------- lead pipes ----------

LEAD = {"Lead": 1, "Galvanized Service Line Requiring Replacement": 2, "Unknown - Lead Status Unknown": 3, "Non-Lead": 4}     # all others: no line to check
LEAD_HOW = {"Records": 1, "Field Inspection": 2, "Excavation": 3, "Statistical Analysis/Predictive Model": 4, "Customer Identification": 5, "Other": 6, "Not Verified": 7}


def lead_lots():
    """What the City says each lot's water pipe is made of, and how it knows: two digits, how * 10 + material."""
    return {int(r["tbbl"]): LEAD_HOW.get(r["record_ty"], 0) * 10 + LEAD[r["material"]] for r in rows("lead.csv") if r["material"] in LEAD and r["tbbl"].isdigit()}


def lead():
    """Lead pipes by hexagon for the citywide view. Close up, the map uses the tiles that buildings() writes."""
    pipes, age = lead_lots(), json.loads((OUT / "age.json").read_text())
    at = {}
    for g, lots, _ in building_batches():                        # place each lot at its first main building
        for (x, y), b in zip(shapely.get_coordinates(shapely.centroid(g)).tolist(), lots):
            at.setdefault(b, (x, y))
    kind = Counter(v % 10 for v in pipes.values())
    cells = defaultdict(lambda: [0] * 5)
    for b, v in pipes.items():
        if b in at:
            cells[h3.latlng_to_cell(at[b][1], at[b][0], 9)][v % 10] += 1
    feats = []
    for h, n in sorted(cells.items()):
        if sum(n) < 5:
            continue
        ring = [[round(b, 5), round(a, 5)] for a, b in h3.cell_to_boundary(h)]
        feats.append({"type": "Feature", "id": len(feats), "geometry": {"type": "Polygon", "coordinates": [ring + ring[:1]]},
                      "properties": {"n": sum(n), "bad": n[1] + n[2], "unk": n[3]}})
    n = sum(kind.values())
    boro = [[sum(v % 10 in (1, 2) for b, v in pipes.items() if b // 10 ** 9 == k), sum(v % 10 == 3 for b, v in pipes.items() if b // 10 ** 9 == k), sum(b // 10 ** 9 == k for b in pipes)] for k in range(1, 6)]
    write("lead.json", {"zoom": age["zoom"], "tiles": age["tiles"], "counts": [kind[1], kind[2], kind[3], kind[4]], "boroughs": boro, "hex": {"type": "FeatureCollection", "features": feats}})
    return {"total": n, "lead": kind[1], "galvanized": kind[2], "unknown": kind[3], "bad_pct": round(100 * (kind[1] + kind[2]) / n, 1), "unknown_pct": round(100 * kind[3] / n, 1),
            "guessed": sum(v // 10 == LEAD_HOW["Statistical Analysis/Predictive Model"] for v in pipes.values())}


# ---------- new housing ----------

def housing():
    """Every project that added homes since 2010 or is being built now, and the net change by neighborhood and year."""
    y0, y1 = 2010, max(int(r["compltyear"]) for r in rows("housing.csv") if r["compltyear"])
    nta = {f["properties"]["nta2020"] for f in load("nta.geojson")["features"]}
    net, P, soon = defaultdict(lambda: [0] * (y1 - y0 + 1)), {k: [] for k in ("lon", "lat", "homes", "year", "new", "addr")}, Counter()
    total = [0] * (y1 - y0 + 1)
    for r in rows("housing.csv"):
        done, n = r["job_status"][0] == "5", round(num(r["classanet"]))
        year = int(r["compltyear"]) if done and r["compltyear"] else 0
        if done and not y0 <= year <= y1 or not done and r["job_status"][0] not in "34" or not n:
            continue
        if done:
            total[year - y0] += n
            if r["nta2020"] in nta:
                net[r["nta2020"]][year - y0] += n
        elif n > 0:
            soon[r["nta2020"]] += n
        if n > 0 and r["longitude"]:
            addr = " ".join(f"{r['addressnum']} {r['addressst']}".split())
            for k, v in zip(P, (round(num(r["longitude"]) * 1e5), round(num(r["latitude"]) * 1e5), n, year, int(r["job_type"] == "New Building"), addr)):
                P[k].append(v)
    write("housing.json", {"from": y0, "to": y1, "points": P, "total": total, "areas": {k: {"net": v, "soon": soon[k]} for k, v in sorted(net.items())} | {k: {"net": [0] * len(total), "soon": v} for k, v in soon.items() if k in nta and k not in net}})
    boro = {k: sum(sum(v) for a, v in net.items() if a[:2] == k) for k in ("BX", "BK", "MN", "QN", "SI")}
    top = sorted((sum(v) for v in net.values()), reverse=True)
    return {"net": sum(total), "soon": sum(soon.values()), "boroughs": boro, "top10_pct": round(100 * sum(top[:10]) / sum(total), 1), "shrank": sum(v < 0 for v in top), "projects": len(P["lon"])}


# ---------- bus speeds ----------

def buses():
    """Weekday speed by hour between a route's major stops, drawn along the route's real path where the schedule files give one."""
    seg = {}
    for r in rows("bus_speeds.csv"):
        if r["route_type"] not in ("Local", "Limited", "SBS") or r["route_id"].startswith("T4"):
            continue
        s = seg.setdefault((r["route_id"], r["direction"], r["a"], r["b"]), {"r": r, "h": {}})
        m, t, n = s["h"].get(int(r["h"]), (0, 0, 0))
        s["h"][int(r["h"])] = (m + num(r["miles"]), t + num(r["minutes"]), n + num(r["trips"]))
    shapes = defaultdict(dict)
    for boro in ("m", "b", "bx", "q", "si", "busco"):
        with zipfile.ZipFile(CACHE / f"gtfs_{boro}.zip") as zf:
            rd = lambda n: csv.DictReader(io.TextIOWrapper(zf.open(n), "utf-8-sig"))
            route = {t["shape_id"]: t["route_id"] for t in rd("trips.txt") if t["shape_id"]}
            pts = defaultdict(list)
            for p in rd("shapes.txt"):
                pts[p["shape_id"]].append((int(p["shape_pt_sequence"]), float(p["shape_pt_lon"]) * KX, float(p["shape_pt_lat"]) * KY))
            for sid, p in pts.items():
                if sid in route and len(p) > 1:
                    shapes[route[sid]][sid] = shapely.LineString([q[1:] for q in sorted(p)])
    from shapely.ops import substring
    feats, straight = [], 0
    by_route, by_hour = defaultdict(lambda: [0, 0]), [[0, 0] for _ in range(24)]
    tidy = lambda s: " ".join(w if any(c.isdigit() for c in w) else w.title() for w in s.replace("/", " and ").split())
    for (rid, way, *_), s in sorted(seg.items()):
        r, trips = s["r"], sum(v[2] for v in s["h"].values())
        a, b = shapely.Point(num(r["ax"]) * KX, num(r["ay"]) * KY), shapely.Point(num(r["bx"]) * KX, num(r["by"]) * KY)
        want = sum(v[0] for v in s["h"].values()) / trips * 1609.34
        if trips < 40 or want < 80:                                       # too few trips, or too short, to say much
            continue
        best = (1e9, None)
        for line in shapes.get(rid, {}).values():
            if line.distance(a) > 60 or line.distance(b) > 60:
                continue
            i, j = line.project(a), line.project(b)
            if j > i and abs(j - i - want) < best[0]:
                best = (abs(j - i - want), (line, i, j))
        if best[1] and best[0] < max(150, .25 * want):
            path = substring(*best[1])
        else:
            path = shapely.LineString([a, b]); straight += 1
        speed = [0] * 24
        for h, (m, t, n) in s["h"].items():
            by_hour[h][0] += m; by_hour[h][1] += t
            by_route[rid][0] += m; by_route[rid][1] += t
            if n >= 8 and t > 0:                                            # about two trips a week
                speed[h] = round(600 * m / t)
        path = shapely.transform(shapely.simplify(path, 4), lambda c: c / [KX, KY])
        feats.append({"type": "Feature", "id": len(feats), "geometry": geo(path), "properties": {"r": rid, "a": tidy(r["a_name"]), "b": tidy(r["b_name"]), "w": way, "s": speed, "n": round(trips)}})
    ranked = sorted((round(60 * m / t, 1), k) for k, (m, t) in by_route.items() if t)
    hours = [round(60 * m / t, 2) for m, t in by_hour]
    write("bus_speed.json", {"hours": hours, "routes": {k: v for v, k in ranked}, "lines": {"type": "FeatureCollection", "features": feats}})
    print(f"  {straight} of {len(feats)} bus segments have no matching path and are drawn straight")
    year, month, _ = load("periods.json")["ride"][0].split("-")
    return {"month": f"{year}-{month}", "segments": len(feats), "straight": straight, "average": round(60 * sum(m for m, _ in by_hour) / sum(t for _, t in by_hour), 1),
            "slowest_hour": int(np.argmin(hours)), "fastest_hour": int(np.argmax(hours)), "slowest": ranked[:3]}


# ---------- restrooms ----------

def restrooms():
    out, yes = [], lambda s: bool(s) and s.strip('"').startswith("Yes")
    for r in load("restrooms.json"):
        state = 2 if r["status"] != "Operational" else 1 if r.get("open") == "Seasonal" else 0         # 0 open all year, 1 part of the year, 2 closed
        out.append({"name": " ".join(r["facility_name"].split()), "kind": r.get("location_type", ""), "ll": [round(num(r["longitude"]), 5), round(num(r["latitude"]), 5)], "s": state,
                    "hours": "; ".join(" ".join(x.split()) for x in r.get("hours_of_operation", "").splitlines() if x.strip()), "ada": r.get("accessibility", ""), "baby": int(yes(r.get("changing_stations"))), "why": r["status"] if state == 2 else "", "new": int(r.get("operator") == "Throne Labs")})
    out = [r for r in out if -74.3 < r["ll"][0] < -73.65 and 40.45 < r["ll"][1] < 40.95]
    write("restrooms.json", out)
    ok = [r for r in out if r["s"] < 2]
    H = np.array([(num(r["longitude"]), num(r["latitude"]), num(r["unitsres"])) for r in rows("lot_homes.csv") if r["latitude"]])
    pts = shapely.points(np.array([r["ll"] for r in ok]) * [KX, KY])
    _, d = shapely.STRtree(pts).query_nearest(shapely.points(H[:, :2] * [KX, KY]), return_distance=True, all_matches=False)
    return {"n": len(out), "working": len(ok), "closed": len(out) - len(ok), "seasonal": sum(r["s"] == 1 for r in ok), "modular": sum(r["new"] for r in out), "accessible": sum(r["ada"] == "Fully Accessible" for r in ok),
            "parks": sum(r["kind"] == "Park" for r in ok), "near_pct": round(100 * float(H[d < 402, 2].sum() / H[:, 2].sum()), 1)}


# ---------- drinking fountains ----------

NOT_FOUNTAIN = {"Food Prep Sink", "Slop Sink", "Bathroom Sink", "Water Cooler", "Indoor Drinking Fountain", "Dog Fountain"}


def fountains():
    """Outdoor drinking fountains in City parks. The list also has sinks and fountains inside recreation centers, which are left out."""
    out, left = [], 0
    for r in load("fountains.json"):
        kind, spot = r.get("fountainty") or "", r.get("position") or ""
        if r["featuresta"] != "Active" or kind in NOT_FOUNTAIN or "Indoor" in spot or not r.get("the_geom"):
            left += 1
            continue
        x, y = r["the_geom"]["coordinates"]
        if -74.3 < x < -73.65 and 40.45 < y < 40.95:
            out.append({"name": " ".join((r.get("propertyna") or "City park").split()), "ll": [round(x, 5), round(y, 5)], "n": int(num(r.get("fountainco")) or 1), "fill": int("Bottle Filler" in kind), "dog": int("Dog" in kind)})
    write("fountains.json", out)
    H = np.array([(num(r["longitude"]), num(r["latitude"]), num(r["unitsres"])) for r in rows("lot_homes.csv") if r["latitude"]])
    _, d = shapely.STRtree(shapely.points(np.array([r["ll"] for r in out]) * [KX, KY])).query_nearest(shapely.points(H[:, :2] * [KX, KY]), return_distance=True, all_matches=False)
    return {"n": len(out), "fill": sum(r["fill"] for r in out), "dog": sum(r["dog"] for r in out), "left_out": left, "near_pct": round(100 * float(H[d < 402, 2].sum() / H[:, 2].sum()), 1)}


# ---------- Citi Bike ----------

BIKE_TOP, BIKE_LEAD = 25, 128                        # destinations to keep for each station, and minutes before 4 am to look for rides already under way


def bike_part(job):
    """One file of ride records, boiled down. Runs in its own process: a month is about a gigabyte of text."""
    path, name = job
    stations, od, days, hours, minutes, wed = {}, Counter(), Counter(), Counter(), Counter(), []
    tally = Counter()
    stamp = lambda s: (int(s[8:10]), int(s[11:13]) * 60 + int(s[14:16]) + int(s[17:19]) / 60, s[:7])
    with zipfile.ZipFile(path) as z, z.open(name) as raw:
        for r in csv.DictReader(io.TextIOWrapper(raw, "utf-8", newline="")):
            a, b = r["start_station_id"], r["end_station_id"]
            if not a or not b or not r["ended_at"]:
                tally["no station"] += 1
                continue
            (day, at, month), (day2, end, month2) = stamp(r["started_at"]), stamp(r["ended_at"])
            took = end - at + 1440 * ((day2 - day) if month == month2 else 1)
            if not 1 <= took <= 1440:                                                     # false starts, and bikes never docked properly
                tally["odd length"] += 1
                continue
            for i, n, x, y in ((a, r["start_station_name"], r["start_lng"], r["start_lat"]), (b, r["end_station_name"], r["end_lng"], r["end_lat"])):
                if i not in stations and x and y:
                    stations[i] = (n, float(x), float(y))
            e = r["rideable_type"] == "electric_bike"
            tally["rides"] += 1; tally["electric"] += e; tally["member"] += r["member_casual"] == "member"; tally["loops"] += a == b
            od[a, b] += 1; days[day] += 1; minutes[int(took)] += 1
            weekday = dt.date(int(BIKE_MONTH[:4]), int(BIKE_MONTH[4:]), day).weekday()
            hours[weekday < 5, int(at) // 60] += 1
            if weekday == 2 or (weekday == 3 and at < 240):
                wed.append((day - (weekday == 3), at + 1440 * (weekday == 3), took, a, b, e))
    return stations, od, days, hours, minutes, wed, tally


def bikes():
    """A month of Citi Bike rides: where riders go from each station, and every ride on one Wednesday, 4 am to 4 am."""
    jobs = [(CACHE / f, i.filename) for f in (f"{BIKE_MONTH}-citibike-tripdata.zip", f"JC-{BIKE_MONTH}-citibike-tripdata.zip") for i in zipfile.ZipFile(CACHE / f).infolist() if i.filename.endswith(".csv") and "__MACOSX" not in i.filename]
    with concurrent.futures.ProcessPoolExecutor(max_workers=min(4, len(jobs))) as pool:
        parts = list(pool.map(bike_part, jobs))
    where, od, days, hours, minutes, tally, wed = {}, Counter(), Counter(), Counter(), Counter(), Counter(), []
    for s, o, d, hr, m, w, t in parts:
        where = s | where; od += o; days += d; hours += hr; minutes += m; tally += t; wed += w
    depot = re.compile(r"^(SYS|Shop)|HCT|Pier 40 X2")                                        # repair shops and loading docks, not places to ride from
    ids = sorted(i for i, (n, x, y) in where.items() if not depot.search(i) and not depot.search(n) and -74.3 < x < -73.65 and 40.45 < y < 40.95)
    index = {i: k for k, i in enumerate(ids)}
    # the Wednesday closest to the usual number of rides on a weekday
    year, month = int(BIKE_MONTH[:4]), int(BIKE_MONTH[4:])
    usual = float(np.median([n for d, n in days.items() if dt.date(year, month, d).weekday() < 5]))
    day = min({w[0] for w in wed}, key=lambda d: abs(days[d] - usual))
    rides = sorted((math.floor(at) - 240, index[a], index[b], min(127, max(1, round(took))), int(e)) for d, at, took, a, b, e in wed if d == day and at >= 240 - BIKE_LEAD and at + took > 240 and a in index and b in index)
    loops = sum(r[1] == r[2] and r[0] >= 0 for r in rides)
    rides = [r for r in rides if r[1] != r[2]]
    per = np.bincount([r[0] + BIKE_LEAD for r in rides], minlength=1440 + BIKE_LEAD)
    pack = lambda a, t: base64.b64encode(np.array(a, t).tobytes()).decode()
    write("bikes_day.json", {"date": f"{year}-{month:02}-{day:02}", "lead": BIKE_LEAD, "per": per.tolist(), "from": pack([r[1] for r in rides], "<u2"), "to": pack([r[2] for r in rides], "<u2"), "took": pack([r[3] | r[4] << 7 for r in rides], "u1")})
    out, total, loop = defaultdict(list), Counter(), Counter()
    into = Counter()
    for (a, b), n in od.items():
        if a in index and b in index:
            total[a] += n; into[b] += n
            if a == b:
                loop[a] = n
            else:
                out[a].append((n, index[b]))
    span = len(days)
    st = []
    for i in ids:
        name, x, y = where[i]
        top = sorted(out[i], key=lambda t: (-t[0], t[1]))[:BIKE_TOP]
        st.append({"id": i, "name": " ".join(name.split()), "ll": [round(x, 5), round(y, 5)], "n": round(total[i] / span, 1), "in": round(into[i] / span, 1), "loop": loop[i], "all": total[i], "top": [v for n, k in top for v in (k, n)]})
    write("bikes.json", st)
    cum, half = 0, sum(minutes.values()) / 2
    for typical in sorted(minutes):
        cum += minutes[typical]
        if cum >= half:
            break
    wk = [hours[True, h] for h in range(24)]
    return {"month": f"{year}-{month:02}", "day": f"{year}-{month:02}-{day:02}", "rides": tally["rides"], "per_day": round(tally["rides"] / span), "day_rides": sum(r[0] >= 0 for r in rides) + loops, "day_loops": loops, "stations": len(st),
            "electric_pct": round(100 * tally["electric"] / tally["rides"], 1), "member_pct": round(100 * tally["member"] / tally["rides"], 1), "typical_min": typical, "peak_hour": wk.index(max(wk)), "left_out": tally["no station"] + tally["odd length"]}


# ---------- grocery stores ----------

# A full-size grocery store sells fresh produce, meat, dairy, and staples. The State's list does not say which stores do, so these are:
# supermarket chains, by name, and other stores of at least 4,000 square feet with a grocery word in the name. Read by hand in December 2026.
CHAINS = (r"KEY ?FOODS?|C[ -]?TOWN|FINE FARE|FOOD ?TOWN|FOOD BAZAAR|FOOD UNIVERSE|FOOD DYNASTY|FOOD EMPORIUM|FOODFEST|WHOLE ?FOODS|TRADER JOE|STOP ?& ?SHOP|ALDI|LIDL|SHOP ?RITE|"
          r"WESTERN BEEF|BRAVO|MET FRESH|MET FOOD|GRISTEDE|MORTON WILLIAMS|D ?AGOSTINO|FAIRWAY|WEGMANS|ASSOCIATED|SUPER ?FRESH|PIONEER|COMPARE (FOODS|STR)|IDEAL FOOD|CITARELLA|BROOKLYN FARE|"
          r"H ?MART|HONG KONG SUPERMARKET|NET ?COST|COSTCO|BJS WHOLESALE|CHERRY VALLEY|KEY FRESH|AMAZON FRESH|FOOD COOP|WESTSIDE MARKET|WEST SIDE MARKET|JUBILEE|ACME FRESH|SEDANO|"
          r"PATEL BRO|GREEN ?FRESH|TRADE ?FAIR|FOOD ?FAIR|SHOP ?FAIR|NEW YORK MART|GOURMET GARAGE|ZABAR|EATALY|KINGS FOOD|PATHMARK|SAVE A LOT|MOISHA|POMEGRANATE|BREADBERRY|SEASONS EXPRESS|"
          r"\bELIS\b|EINHORN|AGATA ?& ?VALENTINA|PRICE CHOICE|GOLDEN MANGO|FEI LONG|GREEN VALLEY|TOP TOMATO|NEW KAM MAN|KINGS GLATT|SUPERMARKT")
NOT_GROCERY = (r"CVS|DUANE READE?|WALGREEN|RITE AID|DOLLAR|TARGET|7[- ]?ELEVEN|GOPUFF|FRESH DIRECT|FOOD KICK|HUDSON NEWS|PHARMAC|DRUG|CHOCOLA|SMOKED FISH|COLUCCIO|BRUNCKHORST|JETRO|"
               r"RESTAURANT DEPOT|PRIME NOW|BAKERY|BAKING|CANDY|SPICE|WINE|LIQUOR|BEER|BREW|DISTRIBUT|WAREHOUSE|KITCHEN|CATER|COFFEE|CAFE|PIZZA|SUSHI|DELI\b|FACTORY|PACKING|MINI ?MART|MINI ?MARKET|MINI ?MKT|GRILL|STATION|SMOKE|VAPE")
GROCERY_WORD = r"SUPERMARKET|SUPER MARKET|SUPERMKT|GROCERY|GROCER|MARKET|MKT|FOODS?\b|FRESH|FARM|MART\b|BASKET|PRODUCE|KOSHER|GLATT|BAZAA?R|EMPORIUM"
WALKS = {"half": 805, "quarter": 402}     # metres. Half a mile is what the U.S. Department of Agriculture uses in cities. A quarter mile is about five minutes on foot.


def clock(s):
    """9am-2pm, 8 a.m - 3 p.m, and 8 a.m.- 4p.m. all become 9 a.m. to 2 p.m."""
    s = re.sub(r"\s*([ap])\.?\s*m\b\.?", r" \1.m.", s)
    s = re.sub(r"\s*-\s*", " to ", s).replace(":00", "").replace("12 p.m.", "noon")
    return re.sub(r"\((SU|M|TU|W|TH|F|SA)\)", lambda m: "(" + {"SU": "Sunday", "M": "Monday", "TU": "Tuesday", "W": "Wednesday", "TH": "Thursday", "F": "Friday", "SA": "Saturday"}[m[1]] + ")", s)


def home_cells(H, mask, cell=100):
    """The homes in H picked by mask, as one shape: the 100-metre squares they stand in, joined and smoothed a little."""
    gx, gy = np.floor(H[mask, 0] * KX / cell).astype(int), np.floor(H[mask, 1] * KY / cell).astype(int)
    sq = set(zip(gx, gy))
    boxes = shapely.box(*np.array([[x * cell / KX, y * cell / KY, (x + 1) * cell / KX, (y + 1) * cell / KY] for x, y in sq]).T)
    u = shapely.union_all(shapely.set_precision(boxes, 1e-7))
    return shapely.simplify(shapely.buffer(shapely.buffer(u, 30 / KX, join_style="mitre"), -30 / KX, join_style="mitre"), 8 / KX)


def groceries():
    """Every food store the State licenses, with the full-size grocery stores picked out, and the places far from one."""
    stores, seen = [], set()
    for r in load("food_stores.json"):
        if "georeference" not in r:
            continue
        name = re.sub(r"[^A-Z0-9&' ]", " ", (r.get("dba_name") or r.get("entity_name") or "").upper())
        size = int(num(r.get("square_footage") or 0))
        chain = re.search(CHAINS, name)
        if re.search(NOT_GROCERY, name) and not chain or re.search(r"KIKKA|SUSHI", name):           # sushi counters inside supermarkets
            big = 0
        else:
            big = int(bool(chain) and (size == 0 or size >= 3000) or size >= 4000 and bool(re.search(GROCERY_WORD, name)))
        ll = [round(x, 5) for x in r["georeference"]["coordinates"]]
        key = (name, *ll)
        if key in seen or not (-74.3 < ll[0] < -73.65 and 40.45 < ll[1] < 40.95):
            continue
        seen.add(key)
        where = " ".join(x for x in (r.get("street_number"), r.get("street_name")) if x)
        name = re.sub(r"\bTRADER JOES\b", "TRADER JOE'S", re.sub(r"\bWHOLE ?FOODS? ?(MARKET|MKT)\b|\bWHOLEFOODS\b", "WHOLE FOODS MARKET", re.sub(r"\bKEYFOODS?\b", "KEY FOOD", re.sub(r"\bUS SUPERMARKET", "U.S. SUPERMARKET", name))))
        label = school_name(re.sub(r"\s*#?\s*\d+$", "", " ".join(name.split()))) or school_name(" ".join(name.split()))
        stores.append({"name": label, "at": school_name(where), "ll": ll, "big": big} | ({"sqft": size} if size else {}))
    stores.sort(key=lambda s: (s["big"], s["name"]))
    write("groceries.json", stores)

    # Farmers markets in the latest season the City lists.
    fm = load("farmers_markets.json")
    season = max(r["year"] for r in fm)
    seen_at = {r["marketname"]: r for r in sorted(fm, key=lambda r: r["year"]) if r.get("marketname") and r.get("longitude") and r.get("latitude")}    # the latest season with a full location
    fm = [r if r.get("longitude") else seen_at.get(r.get("marketname"), r) | {"year": r["year"]} for r in fm]
    tidy = lambda s: re.sub(r"\b(Sun|Mon|Tues|Wednes|Thurs|Fri|Satur)days\b", r"\1day", " ".join((s or "").split()).replace("Tusday", "Tuesday"))
    markets = sorted(({"name": tidy(r["marketname"]), "at": tidy(r.get("streetaddress")), "ll": [round(num(r["longitude"]), 5), round(num(r["latitude"]), 5)],
                       "days": tidy(r.get("daysoperation")), "hours": clock(tidy(r.get("hoursoperations"))), "ebt": int(r.get("accepts_ebt", "").startswith("Yes")),
                       "all_year": int(r.get("open_year_round", "").startswith("Yes"))} for r in fm if r["year"] == season and r.get("latitude") and r.get("longitude")), key=lambda m: m["name"])
    assert all(-74.3 < m["ll"][0] < -73.65 and 40.45 < m["ll"][1] < 40.95 for m in markets)
    write("farmers_markets.json", markets)

    # Each home, its distance to the nearest full-size grocery store, and the share of its tract's people in poverty.
    big = np.array([s["ll"] for s in stores if s["big"]]) * [KX, KY]
    H = np.array([(num(r["longitude"]), num(r["latitude"]), num(r["unitsres"])) for r in rows("lot_homes.csv") if r["latitude"]])
    tree = shapely.STRtree(shapely.points(big))
    _, far = tree.query_nearest(shapely.points(H[:, :2] * [KX, KY]), return_distance=True, all_matches=False)
    geoms, ids = tracts()
    poor, people = {}, {}
    for f in CACHE.glob("pov_*.json"):
        for gid, t in json.loads(f.read_text())["data"].items():
            e = t["C17002"]["estimate"]
            if e["C17002001"]:
                poor[gid[-11:]] = (e["C17002002"] + e["C17002003"]) / e["C17002001"]
    for gid, (e, _) in acs()[0].items():
        people[gid] = e["B01003001"]
    shapely.prepare(geoms)
    inside = shapely.STRtree(geoms).query(shapely.points(H[:, :2]), predicate="within")
    tract = np.full(len(H), -1)
    tract[inside[0]] = inside[1]
    homes_in = np.bincount(tract[tract >= 0], weights=H[tract >= 0, 2], minlength=len(ids))
    per_home = np.array([people.get(g, 0) / h if h else 0 for g, h in zip(ids, homes_in)])
    low = np.array([poor.get(g, 0) >= .2 for g in ids])             # the Department's test for a lower-income tract, by poverty alone
    t = np.where(tract >= 0, tract, 0)
    folks = H[:, 2] * per_home[t] * (tract >= 0)

    shapes, out, total = {}, {}, H[:, 2].sum()
    for name, m in WALKS.items():
        away = far > m
        desert = away & low[t] & (tract >= 0)
        shapes[name] = {k: {"type": "Feature", "properties": {}, "geometry": geo(home_cells(H, v))} for k, v in (("away", away & ~desert), ("desert", desert))}
        out[name] = {"away_pct": round(100 * float(H[away, 2].sum() / total), 1), "desert_pct": round(100 * float(H[desert, 2].sum() / total), 1),
                     "desert_people": int(round(folks[desert].sum(), -3)), "away_people": int(round(folks[away].sum(), -3))}
    write("groceries_far.json", shapes)
    order = np.argsort(far)
    middle = far[order][np.searchsorted(np.cumsum(H[order, 2]), total / 2)]
    return {"markets": len(markets), "market_season": season, "markets_all_year": sum(m["all_year"] for m in markets), "markets_ebt": sum(m["ebt"] for m in markets),
            "stores": len(stores), "big": int(sum(s["big"] for s in stores)), "low_tracts": int(low.sum()), "median_ft": int(round(float(middle) * 3.281, -1)), **out}


# ---------- streets ----------

STREET_ZOOMS = [9, 13]                       # from afar, then close up with names
BIKE = {"Protected": 1, "Sidewalk": 1, "Boardwalk": 1, "Unpaved": 1, "Greenway": 1,
        "Conventional": 2, "Conventional Buffered": 2, "Curbside": 2, "Curbside Buffered": 2,
        "Shared": 3, "Signed Route": 3, "Wide Parking Lane": 3, "Link": 3}      # 1 kept apart from cars, 2 a painted lane, 3 shared with cars
FT = .3048


def sidewalk_widths(lines, width):
    """Feet of sidewalk on the left and right of each street, or NaN where none is mapped. Lines are in metres.

    Short lines are cast sideways from three points on each street, a quarter, half, and three quarters of the way along,
    out past the curb. The piece of sidewalk outline nearest the street is measured, and the middle of the three is kept."""
    sw = shapely.get_parts(shapely.from_geojson((CACHE / "sidewalks.geojson").read_text()))
    sw = shapely.transform(sw, lambda c: c * [KX, KY])
    tree, L = shapely.STRtree(sw), shapely.length(lines)
    at = lambda f, shift=0: np.stack([shapely.get_coordinates(shapely.line_interpolate_point(lines, np.clip(L * x + shift, 0, L))) for x in f], 1)
    f = [.25, .5, .75]
    P, d = at(f), at(f, 1) - at(f, -1)
    d /= np.hypot(d[..., 0], d[..., 1])[..., None] + 1e-9
    left = np.stack([-d[..., 1], d[..., 0]], -1)
    reach = (np.maximum(width * FT, 6) / 2)[:, None, None] + 18           # the far curb, plus up to 18 metres of sidewalk
    out = np.full((len(lines), 3, 2), np.nan)
    for side, sign in ((0, 1), (1, -1)):
        a = P.reshape(-1, 2)
        rays = shapely.linestrings(np.stack([a, (P + sign * left * reach).reshape(-1, 2)], 1))
        ri, pi = tree.query(rays, predicate="intersects")
        best = {}
        for k, g in zip(ri.tolist(), shapely.intersection(rays[ri], sw[pi])):
            for part in shapely.get_parts(g):
                if part.geom_type != "LineString" or part.is_empty:
                    continue
                c = shapely.get_coordinates(part)
                near = min(math.dist(c[0], a[k]), math.dist(c[-1], a[k]))
                if k not in best or near < best[k][0]:
                    best[k] = (near, part.length)            # only the nearest piece, not a sidewalk across a courtyard or the next street
        v = np.full(len(rays), np.nan)
        for k, (_, ln) in best.items():
            v[k] = ln
        out[:, :, side] = v.reshape(-1, 3)
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", RuntimeWarning)              # a street with no sidewalk found at any of the three points
        return np.nanmedian(out, 1) / FT


SUFFIXES = {"RD", "CT", "PL", "DR", "LN", "TER", "PKWY", "BLVD", "HWY", "EXPY", "EXPWY", "SQ", "CIR", "WAY", "ST", "AVE", "LOOP", "PATH", "ROW", "WALK", "PLZ", "CRES", "TPKE", "BR", "SLIP", "OVAL", "GRN", "EST", "PT", "XING", "HL", "ALY", "TRL", "CV", "RUN", "BCH", "BL", "BRG", "HTS", "VLG", "RDG", "CR", "PK", "RVR", "CTR", "SVC", "EP", "PY", "RP", "GDNS", "HBR", "CRK", "LNDG"}


def street_name(s):
    """School-style capitals, but with street-type words such as RD and CT in ordinary case."""
    s = re.sub(r"\s*-\s*(?=\d)", " to ", " ".join((s or "").split()))         # 14 Street (9 Avenue- 3 Avenue)
    return " ".join(w.title() if w in SUFFIXES else w for w in school_name(s).split())


def address(s, queens=False):
    """A street address in ordinary case. Many in Queens have a hyphen, as in 45-17 21 Street, and some lists leave it out."""
    s = re.sub(r"(?<=\d)\s*-\s*(?=\d)", "\u2011", " ".join((s or "").upper().split()))
    if queens:
        s = re.sub(r"^(\d{2,3}) (\d{2}) (?!(?:AVE|AVENUE|ST|STREET|RD|ROAD|DR|DRIVE|PL|PLACE|LN|LANE)\b)", "\\1\u2011\\2 ", s)
    return re.sub(r"\b(\d*)(1St|2Nd|3Rd|\dTh)\b", lambda m: m[0].lower(), re.sub("\u2011", "-", street_name(s)))


def bus_hours(hours, days):
    """'7AM-10AM/4PM-7PM', 'Mon - Fri' becomes '7 a.m. to 10 a.m. and 4 p.m. to 7 p.m., weekdays'."""
    h = " ".join((hours or "").split())
    if not h:
        return "Hours not listed"
    if h.lower().startswith("24"):
        h = "At all hours"
    else:
        h = re.sub(r"\s*(\d+)\s*([ap])\.?\s*m\.?", lambda m: f" {m[1]} {m[2]}.m.", h.lower()).strip()
        h = re.sub(r"\s*-\s*", " to ", h)
        h = re.sub(r"\s*[/,]\s*|\s+(?=\d+ [ap]\.m\. to)", " and ", h).replace("12 p.m.", "noon")
    d = " ".join((days or "").split()).replace(" ", "")
    d = {"Mon-Fri": "weekdays", "Mon-Sat": "Monday to Saturday"}.get(d, "every day")
    return "At all times" if h == "At all hours" and d == "every day" else f"{h}, {d}"


def streets():
    """Every street: width between the curbs, lanes, and sidewalks on each side. Bike routes and bus lanes on top. Tiles for the map, points for lookups."""
    st = load("streets.geojson")["features"]
    geoms = shapely.line_merge(np.array([shape(f["geometry"]) for f in st]))
    P = lambda f, k: f["properties"].get(k)
    width = np.array([num(P(f, "streetwidth") or 0) for f in st])
    lines = shapely.transform(geoms, lambda c: c * [KX, KY])
    side = sidewalk_widths(lines, width)
    feet = lambda v: 0 if np.isnan(v) else max(1, int(round(v)))         # 0: no sidewalk found
    length = shapely.length(lines)
    names = [street_name(P(f, "stname_label")) for f in st]

    bikes = [f for f in load("bike_routes.geojson")["features"] if f["geometry"]]
    bclass = [min([BIKE.get(P(f, k), 9) for k in ("ft_facilit", "tf_facilit")]) for f in bikes]
    bikes, bclass = [f for f, c in zip(bikes, bclass) if c < 9], [c for c in bclass if c < 9]
    bgeom = shapely.line_merge(np.array([shape(f["geometry"]) for f in bikes]))
    buses = [f for f in load("bus_lanes.geojson")["features"] if f["geometry"]]
    def bus_kind(f):
        t, hrs, days = P(f, "lane_type") or "", " ".join((P(f, "hours") or "").split()), " ".join((P(f, "days") or "").split())
        return 1 if t == "Busway" else 2 if hrs.startswith("24") and "Days/Week" in days else 3     # 1 busway, 2 in force at all times, 3 some hours
    ukind = [bus_kind(f) for f in buses]
    ugeom = shapely.line_merge(np.array([shape(f["geometry"]) for f in buses]))
    when = lambda f: bus_hours(P(f, "hours"), P(f, "days"))

    have = {}
    for z in STREET_ZOOMS:
        close = z == STREET_ZOOMS[-1]
        tw = TileWriter(OUT / "streets", "streets", z)
        far = lambda g: g if close else shapely.simplify(g, 8 / KX)
        props = []
        for i in range(len(st)):
            p = {"k": 0, "w": int(width[i]), "sl": feet(side[i, 0]), "sr": feet(side[i, 1]),
                 "tl": int(num(P(st[i], "number_travel_lanes") or 0)), "pl": int(num(P(st[i], "number_park_lanes") or 0))}
            if close:
                p["n"] = names[i]
            props.append(p)
        tw.add_lines(far(geoms), props)
        tw.add_lines(far(bgeom), [{"k": 1, "b": c} | ({"n": street_name(P(f, "street"))} if close else {}) for f, c in zip(bikes, bclass)])
        tw.add_lines(far(ugeom), [{"k": 2, "u": c} | ({"n": street_name(P(f, "facility") or P(f, "street")), "h": when(f)} if close else {}) for f, c in zip(buses, ukind)])
        have[z], size = tw.finish()
        print(f"  streets z{z}: {len(have[z])} tiles, {size / 1e6:.1f} MB")

    # For lookups: the middle of every street, bike route, and bus lane, in hundred-thousandths of a degree from the city's corner.
    x0, y0 = -74.26, 40.49
    mid = lambda g: shapely.get_coordinates(shapely.line_interpolate_point(g, 0.5, normalized=True))
    enc = lambda c: (np.round((c - [x0, y0]) * 1e5)).astype(int)
    words = sorted(set(names) | {street_name(P(f, "facility") or P(f, "street")) for f in buses} | {street_name(P(f, "street")) for f in bikes})
    wi = {w: i for i, w in enumerate(words)}
    sc, bc, uc = enc(mid(geoms)), enc(mid(bgeom)), enc(mid(ugeom))
    look = {"origin": [x0, y0], "words": words,
            "streets": [[int(a), int(b), wi[n], int(width[i]), feet(side[i, 0]), feet(side[i, 1]), int(num(P(st[i], "number_travel_lanes") or 0)), int(num(P(st[i], "number_park_lanes") or 0))]
                        for i, ((a, b), n) in enumerate(zip(sc, names))],
            "bikes": [[int(a), int(b), c, wi[street_name(P(f, "street"))]] for (a, b), c, f in zip(bc, bclass, bikes)],
            "buses": [[int(a), int(b), c, wi[street_name(P(f, "facility") or P(f, "street"))], when(f)] for (a, b), c, f in zip(uc, ukind, buses)],
            "zooms": STREET_ZOOMS, "tiles": {str(z): have[z] for z in STREET_ZOOMS}}
    write("streets.json", look)

    # Summary: how the space between buildings is shared, on streets where both sidewalks were found.
    both = ~np.isnan(side).any(1) & (width > 0)
    road, walk = float((width[both] * length[both]).sum()), float((side[both].sum(1) * length[both]).sum())
    order = np.argsort(width); wl = length[order]
    med = lambda v, w: float(v[np.searchsorted(np.cumsum(w), w.sum() / 2)])
    sv, swl = np.concatenate([side[:, 0], side[:, 1]]), np.concatenate([length, length])
    ok = ~np.isnan(sv); so = np.argsort(sv[ok])
    miles = lambda g, m=None: round(float(shapely.length(shapely.transform(g if m is None else g[m], lambda c: c * [KX, KY])).sum()) / 1609.34)
    return {"segments": len(st), "miles": round(float(length.sum()) / 1609.34), "road_pct": round(100 * road / (road + walk), 1),
            "median_width_ft": int(round(med(width[order], wl))), "median_sidewalk_ft": int(round(med(sv[ok][so], swl[ok][so]))),
            "no_sidewalk_pct": round(100 * float((np.isnan(side).all(1) * length).sum() / length.sum()), 1),
            "narrow_pct": round(100 * float(swl[ok][sv[ok] < 8].sum() / swl[ok].sum()), 1),
            "bike_miles": [miles(bgeom, np.array(bclass) == c) for c in (1, 2, 3)], "bus_miles": [miles(ugeom, np.array(ukind) == c) for c in (1, 2, 3)]}


# ---------- libraries ----------

SYSTEMS = ["New York Public Library", "Brooklyn Public Library", "Queens Public Library"]
BOROS = {"MANHATTAN": "061", "BRONX": "005", "BROOKLYN": "047", "QUEENS": "081", "STATEN ISLAND": "085"}


def libraries():
    """Every branch of the city's three public library systems, and the homes more than half a mile from one."""
    out = []
    for r in load("libraries.json"):
        up = r["facname"].upper()
        if re.search(r"LEARNING CENTER$|TEEN TECH|FUTURE HOME", up):
            continue                                                          # programs inside other branches, and one not yet open
        name = school_name(re.sub(r"\s+LIBRARY$", "", " ".join(r["facname"].split()))).replace("(Snfl)", "(SNFL)")
        if name == "Central":
            name = {"BROOKLYN": "Central Library", "QUEENS": "Central Library, Jamaica"}[r["boro"]]
        lib = {"name": name, "sys": SYSTEMS.index(r["opname"]), "boro": r["boro"].title(), "ll": [round(num(r["longitude"]), 5), round(num(r["latitude"]), 5)]}
        if r.get("address"):
            lib["at"] = school_name(r["address"])
        if re.search(r"^STEPHEN A. SCHWARZMAN|SCHOMBURG|BROOKLYN HISTORY", up):
            lib["research"] = 1                                               # reading rooms: most of their collections cannot be borrowed
        if "MOBILE" in up:
            lib["mobile"] = 1
        out.append(lib)
    out.sort(key=lambda b: (b["sys"], b["name"]))
    write("libraries.json", out)

    # Bookstores. Shops tagged as bookstores that mainly sell something else are left out.
    books = []
    for e in load("bookstores.json")["elements"]:
        tg, at = e.get("tags", {}), e.get("center") or e
        name = " ".join(tg.get("name", "").split()).replace("McnNally", "McNally").replace("bookculture", "Book Culture")
        if not name or re.search(r"MOLESKINE|^HUDSON$|READING ROOM|WINEBAR|WINE BAR", name.upper()):
            continue
        b = {"name": name, "ll": [round(at["lon"], 5), round(at["lat"], 5)]}
        if tg.get("second_hand") in ("yes", "only"):
            b["used"] = 1
        if re.search(r"COMIC", name.upper()) or "comics" in tg.get("books", ""):
            b["comics"] = 1
        if re.search(r"UNIVERSITY|COLLEGE|\b(NYU|CUNY|SUNY)\b", name.upper()):
            b["campus"] = 1
        books.append(b)
    books = sorted({(b["name"], *b["ll"]): b for b in books}.values(), key=lambda b: b["name"])
    geoms, ids = tracts()
    hit = shapely.STRtree(geoms).query(shapely.points([b["ll"] for b in books]), predicate="within")
    county = dict(zip(hit[0], (ids[j][2:5] for j in hit[1])))
    books = [b for i, b in enumerate(books) if i in county]                   # inside the city line, on land
    write("bookstores.json", books)

    lend = np.array([b["ll"] for b in out if not b.get("research") and not b.get("mobile")]) * [KX, KY]
    H = np.array([(num(r["longitude"]), num(r["latitude"]), num(r["unitsres"])) for r in rows("lot_homes.csv") if r["latitude"]])
    _, d = shapely.STRtree(shapely.points(lend)).query_nearest(shapely.points(H[:, :2] * [KX, KY]), return_distance=True, all_matches=False)
    write("libraries_far.json", {"type": "Feature", "properties": {}, "geometry": geo(home_cells(H, d > WALKS["half"]))})
    people = defaultdict(float)
    for gid, (e, _) in acs()[0].items():
        people[gid[2:5]] += e["B01003001"]
    _, bd = shapely.STRtree(shapely.points(np.array([b["ll"] for b in books]) * [KX, KY])).query_nearest(shapely.points(H[:, :2] * [KX, KY]), return_distance=True, all_matches=False)
    share = lambda m, dist=d: round(100 * float(H[dist <= m, 2].sum() / H[:, 2].sum()), 1)
    count = lambda b: sum(x["boro"] == b.title() and not x.get("research") and not x.get("mobile") for x in out)
    return {"n": len(out), "lending": len(lend), "bookstores": len(books), "bookstores_half_pct": share(WALKS["half"], bd), "by_system": [sum(b["sys"] == i for b in out) for i in range(3)], "lending_by_system": [sum(b["sys"] == i and not b.get("research") and not b.get("mobile") for b in out) for i in range(3)], "quarter_pct": share(WALKS["quarter"]), "half_pct": share(WALKS["half"]),
            "per_boro": {b.title(): {"n": count(b), "people": int(round(people[c], -3)), "bookstores": sum(v == c for v in county.values())} for b, c in BOROS.items()}}


# ---------- schools ----------

# Campuses the federal list leaves out because it counts only the main one. Found in the City's list by name, then given a fuller one.
BRANCHES = {"LONG ISLAND UNIV-BROOKLYN CAMPUS": "Long Island University, Brooklyn", "CORNELL UNIVERSITY-CORNELNYC TECH": "Cornell Tech", "MERCY UNIV.-MANHATTAN CAMPUS": "Mercy University, Manhattan",
            "MERCY UNIVERSITY-BRONX CAMPUS": "Mercy University, Bronx", "ST. JOHN'S UNIVERSITY MANHATTAN": "St. John’s University, Manhattan", "NY INST TECH-MANHATTAN CAMPUS": "New York Institute of Technology, Manhattan",
            "DAEMEN UNIVERSITY-BROOKLYN BRANCH": "Daemen University, Brooklyn", "TOURO UNIVERSITY - FLATBUSH": "Touro University, Flatbush", "TOURO UNIVERSITY - HARLEM": "Touro University, Harlem",
            "TOURO UNIVERSITY - KEW GARDENS": "Touro University, Kew Gardens Hills", "BORICUA COLLEGE - BRONX": "Boricua College, Bronx", "BORICUA COLLEGE - BROOKLYN": "Boricua College, Brooklyn",
            "NYU SCHOOL OF MEDICINE": "NYU Grossman School of Medicine", "CUNY SCHOOL OF PROFESSIONAL STUDIES": "CUNY School of Professional Studies"}
# Names the State's count and the location lists spell differently.
SPELLED = {"CONGREGATION DARKEI AVOS SANZ OF BP": "CONG DARKEI AVOS SANZ OF BP", "TALMUD TORAH TIFERES YECHIEL": "TALMUD TORAH TIFERES YECHIEL D'ALEKSANDER INC",
           "MARILYN DAVID IVDU UP GIRLS SCHOOL": "MARILYN DAVID IVDU UPPER GIRLS SCHOO"}
COUNTY = {"NEW YORK": "MANHATTAN", "KINGS": "BROOKLYN", "QUEENS": "QUEENS", "BRONX": "BRONX", "RICHMOND": "STATEN ISLAND"}
SIZES = {"1": "Under 1,000 students", "2": "1,000 to 4,999 students", "3": "5,000 to 9,999 students", "4": "10,000 to 19,999 students", "5": "20,000 students or more"}


def sheet(path, n):
    """Rows of one sheet in an Excel file, as {column letter: text}."""
    import html
    with zipfile.ZipFile(path) as z:
        words = ["".join(html.unescape(t) for t in re.findall(r"<t[^>]*>([^<]*)</t>", s)) for s in re.findall(r"<si>(.*?)</si>", z.read("xl/sharedStrings.xml").decode(), re.S)]
        for row in re.findall(r"<row[^>]*>(.*?)</row>", z.read(f"xl/worksheets/sheet{n}.xml").decode(), re.S):
            yield {c: words[int(v)] if 't="s"' in kind else v for c, kind, v in re.findall(r'<c r="([A-Z]+)\d+"([^>]*?)><v>([^<]*)</v></c>', row)}


def school_name(s):
    """PS 183 ROBERT L STEVENSON -> PS 183 Robert L Stevenson"""
    s = " ".join(s.split())
    s = re.sub(r"^(.*?)\s*\(THE\)$", r"THE \1", s)
    s = re.sub(r"^THE (?=(PS|IS|MS|JHS|HS)\b)", "", s)
    s = re.sub(r"\bACAD$", "ACADEMY", s)
    if s != s.upper():
        return s.replace("'", "’")
    keep = r"PS|IS|MS|HS|JHS|CS|NYC|NY|UN|II|III|IV|VI|VII|VIII|KIPP|BASIS|STEM|STEAM|SAR|AHRC|UCP|YAI|IVDU|BECEC|LEEP|UTA|HAFTR|SI|BP|ES|[A-Z]?\d+[A-Z]?|[B-DF-HJ-NP-TV-XZ]{1,3}"
    out = []
    for i, w in enumerate(re.split(r"([\s/\-(),.]+)", s)):
        if re.fullmatch(keep, w) and w not in ("ST", "DR", "MT", "MR", "MRS", "JR", "FT", "SR"):
            out.append(w)
        elif i and w in ("OF", "THE", "AND", "FOR", "IN", "AT", "ON", "TO", "BY", "WITH") and out[-1] == " ":
            out.append(w.lower())
        else:
            w = w.capitalize()
            w = re.sub(r"^(O|D)'([a-z])", lambda m: m[1] + "'" + m[2].upper(), w)
            out.append(re.sub(r"^Mc([a-z])", lambda m: "Mc" + m[1].upper(), w))
    return "".join(out).replace("'", "’")


def schools():
    """Every school and college, with who runs it, its grades, and how many students it has.
    t: 0 district or other public, 1 charter, 2 private. lo and hi are grades, with 0 for kindergarten. Colleges have neither."""
    plain = lambda s: re.sub(r"[^A-Z0-9]", "", s.upper())
    out, kids = [], np.zeros((3, 3), int)                                     # students by type, then K-5, 6-8, 9-12
    band = lambda c: np.array([sum(c[0:6]), sum(c[6:9]), sum(c[9:13])])
    grade = {"PK": 0, "KG": 0} | {f"{i:02}": i for i in range(1, 13)}
    for f in load("schools_public.json")["features"]:
        a = f["attributes"]
        if a["SY_STATUS_TEXT"] == "Inactive" or a["VIRTUAL"] == "Full Virtual" or a["TOTAL"] <= 0:
            continue
        c = [max(0, a[k] or 0) for k in ["KG"] + [f"G{i:02}" for i in range(1, 13)]]
        t = int(a["CHARTER_TEXT"] == "Yes")
        kids[t] += band(c)
        r = {"name": school_name(a["SCH_NAME"]), "at": school_name(a["LSTREET1"]), "ll": [a["LONCOD"], a["LATCOD"]], "t": t, "n": sum(c) + max(0, a["UG"] or 0)}
        if a["GSLO"] in grade:
            r |= {"lo": grade[a["GSLO"]], "hi": grade[a["GSHI"]]}
        else:
            r |= {"lo": 0, "hi": 12, "un": 1}                                 # one school lists no grades
        if a["SCHOOL_TYPE_TEXT"].startswith("Special"):
            r["sp"] = 1
        out.append(r)

    spots, federal = defaultdict(list), {}
    city = load("schools_city.json")
    for r in city:
        if "NON-PUBLIC" in r["facsubgrp"] or "PRIVATE" in r["factype"]:
            spots[plain(r["facname"]), r["boro"]].append(r)
    for f in load("schools_private_at.json")["features"]:
        a = f["attributes"]
        federal[plain(a["NAME"]), {"NEW YORK": "MANHATTAN"}.get(a["CITY"], a["CITY"])] = a
    groups, lost, total = defaultdict(list), [], 0
    for r in list(sheet(CACHE / "schools_private.xlsx", 2))[1:]:
        if r["B"] not in COUNTY:
            continue
        v = lambda col: int(float(r.get(col) or 0))
        c = [v("H") + v("I")] + [v(x) for x in "JKLMNOQRSTUV"]
        n = sum(c) + v("P") + v("W")
        if not n:
            continue                                                          # nursery schools
        total += 1
        kids[2] += band(c)
        have = [i for i, x in enumerate(c) if x] or ([0, 8] if v("P") and not v("W") else [9, 12] if v("W") and not v("P") else [0, 12])
        s = {"name": school_name(r["E"]), "t": 2, "n": n, "lo": have[0], "hi": have[-1], "who": r["F"], "district": int(r["D"][2:4])} | ({} if any(c) else {"un": 1})
        groups[plain(SPELLED.get(r["E"], r["E"])), COUNTY[r["B"]]].append(s)
    for key, group in groups.items():
        free = list(spots.get(key, []))
        # Schools with the same name: try the one in the right school district first, then the one the City says teaches those grades.
        fit = lambda s, f: (int(f["schooldist"]) == s["district"], ("HIGH" in f["factype"]) == (s["lo"] >= 9), ("MIDDLE" in f["factype"]) == (5 <= s["lo"] < 9))
        if len(free) > 1 and len(group) > 1:
            ranks = [[fit(s, f) for f in free] for s in group]
            if any(r.count(max(r)) > 1 for r in ranks):
                print("  same name, cannot tell apart:", key, [(s["lo"], s["hi"], s["n"]) for s in group], [f["address"] for f in free])
        for s in group:
            if free:
                f = max(free, key=lambda f: fit(s, f)) if key[0] != "DALTONSCHOOL" else next(f for f in free if ("91" in f["address"]) == (s["hi"] < 6))   # Dalton's youngest are on 91st Street
                if len(free) > 1 or len(group) == 1 or len(spots[key]) == len(group):
                    free.remove(f)
                s |= {"at": school_name(f.get("address", "")), "ll": [num(f["longitude"]), num(f["latitude"])]}
            elif key in federal and len(group) == 1:
                s |= {"at": school_name(federal[key]["STREET"]), "ll": [federal[key]["LON"], federal[key]["LAT"]]}
            else:
                lost.append((s["name"], s["n"]))
                continue
            del s["district"]
            s["who"] = faith(s["who"])
            out.append(s)
    print("  private schools with no address found:", len(lost), sum(n for _, n in lost), lost)

    with zipfile.ZipFile(CACHE / "colleges.zip") as z:
        facts = {r["UNITID"]: r for r in csv.DictReader(io.StringIO(z.read("HD2024.csv").decode("utf-8-sig", "replace")))}
    for f in load("colleges.json")["features"]:
        a = f["attributes"]
        r = facts.get(a["UNITID"][:6])
        if not r or r["DEGGRANT"] != "1" or r["SECTOR"] == "0":
            continue                                                          # trade schools that give no degrees, and CUNY's head office
        main = len(a["UNITID"]) == 6
        out.append({"name": school_name(a["NAME"]), "at": a["STREET"] if len(a["STREET"]) > 2 else r["ADDR"], "ll": [a["LON"], a["LAT"]], "t": 0 if r["CONTROL"] == "1" else 2, "col": 2 if r["ICLEVEL"] == "2" else 4}
                   | ({"size": SIZES[r["INSTSIZE"]]} if main and r["INSTSIZE"] in SIZES else {}) | ({"profit": 1} if r["CONTROL"] == "3" else {}))
    for r in city:
        if r["facname"] in BRANCHES:
            out.append({"name": BRANCHES[r["facname"]], "at": school_name(r.get("address", "")), "ll": [num(r["longitude"]), num(r["latitude"])], "t": 0 if "CUNY" in r["factype"] else 2, "col": 4})

    for s in out:
        s["ll"] = [round(x, 5) for x in s["ll"]]
        if "col" in s:
            s["k"] = 4
        else:
            s["e"] = int(s["lo"] <= 4 or s["hi"] <= 5)
            s["h"] = int(s["hi"] >= 9)
            s["m"] = int(s["lo"] <= 8 and s["hi"] >= 7 or s["lo"] >= 5 and s["hi"] == 6)
            s["k"] = 3 if s["e"] and s["h"] else 2 if s["h"] else 0 if s["e"] else 1    # the shape on the map
    assert all(-74.3 < s["ll"][0] < -73.65 and 40.45 < s["ll"][1] < 40.95 for s in out)
    # Many schools share a building. Set them side by side, about 20 metres apart, so each can be seen and picked.
    shared, same = defaultdict(list), 0
    for s in sorted(out, key=lambda s: (s["k"], s["t"], s["name"])):
        shared[tuple(round(x, 4) for x in s["ll"])].append(s)
    for group in shared.values():
        if len(group) > 1:
            same += sum(s["k"] < 4 for s in group)
            for i, s in enumerate(group):
                turn, r = 2 * math.pi * i / len(group), 11 / math.sin(math.pi / len(group))
                s["ll"] = [round(s["ll"][0] + r * math.cos(turn) / KX, 5), round(s["ll"][1] + r * math.sin(turn) / KY, 5)]
    out.sort(key=lambda s: (s["k"], s["t"], s["name"], s["ll"]))
    write("schools.json", out)
    k12, col = [s for s in out if s["k"] < 4], [s for s in out if s["k"] == 4]
    share = lambda v: [round(100 * float(x) / float(v.sum()), 1) for x in v]
    everyone = [sum(s["n"] for s in k12 if s["t"] == t) for t in range(3)]
    return {"k12": len(k12), "by": [sum(s["t"] == t for s in k12) for t in range(3)], "students": everyone, "pct": share(np.array(everyone)), "pct_by": [share(kids[:, i]) for i in range(3)],
            "colleges": len(col), "colleges_private": sum(s["t"] == 2 for s in col), "lost": len(lost), "shared": same}


def faith(s):
    """The State's affiliation labels, in everyday words."""
    s = s.upper()
    for word, say in (("CATHOLIC", "Catholic"), ("JEWISH", "Jewish"), ("ISLAMIC", "Islamic"), ("MUSLIM", "Islamic"), ("GREEK", "Greek Orthodox"), ("LUTHERAN", "Lutheran"), ("EPISCOPAL", "Episcopal"), ("ADVENTIST", "Seventh-day Adventist"), ("BAPTIST", "Baptist"), ("CHRISTIAN", "Christian")):
        if word in s:
            return say
    return ""


# ---------- political districts ----------

def districts():
    """Five kinds of district, and who held each office on the day the files were downloaded."""
    import html
    page = re.sub(r"<(script|style).*?</\1>", "", (CACHE / "council_page.html").read_text(), flags=re.S)
    page = re.sub(r"(\| ?)+", "|", html.unescape(re.sub(r"\s+", " ", re.sub(r"<[^>]+>", "|", page))))
    title = r"^(?:(?:Deputy |Majority |Minority )?(?:Speaker|Leader|Whip) |Dr\. )+"
    who = {"council": {int(n): re.sub(title, "", name).strip() for n, name in re.findall(r"\|(\d{1,2})\|([^|]+)\|(?:Manhattan|Bronx|Queens|Brooklyn|Staten Island)[^|]*\|", page)}}
    assert len(who["council"]) == 51, "the Council's page has changed: check how districts() reads it"
    for chamber, name in (("lower", "assembly"), ("upper", "senate")):
        who[name] = {int(r["current_district"]): r["name"] for r in rows("state_legislators.csv") if r["current_chamber"] == chamber}
    reps = [(m["terms"][-1], m["name"]["official_full"]) for m in load("congress.json")]
    who["congress"] = {t["district"]: n for t, n in reps if t["state"] == "NY" and t["type"] == "rep"}
    web = {t["district"]: t.get("url") for t, n in reps if t["state"] == "NY" and t["type"] == "rep"}
    key = {"council": "coundist", "community": "boro_cd", "assembly": "assembly_district", "senate": "st_sen_dist", "congress": "cong_dist"}
    out = {}
    for name, k in key.items():
        F = load(f"district_{name}.geojson")["features"]
        g = coverage(shapely.make_valid(np.array([shape(f["geometry"]) for f in F])), 9)
        feats = []
        for f, s in zip(F, g):
            n = int(float(f["properties"][k]))
            parts = shapely.get_parts(s)
            p = shapely.point_on_surface(parts[np.argmax(shapely.area(parts))])
            feats.append({"type": "Feature", "id": n, "properties": {"n": n, "who": who.get(name, {}).get(n, ""), "at": [round(p.x, 5), round(p.y, 5)]} | ({"url": web[n]} if name == "congress" and web.get(n) else {}), "geometry": geo(s)})
        out[name] = {"type": "FeatureCollection", "features": sorted(feats, key=lambda f: f["id"])}
    day = dt.date.fromtimestamp((CACHE / "council_page.html").stat().st_mtime).isoformat()
    write("districts.json", out)
    return {"asof": day, "counts": {k: sum(1 for f in v["features"] if k != "community" or f["id"] % 100 <= 18) for k, v in out.items()}}


# ---------- museums and national parks ----------
MUSEUM_KINDS = ["Art", "History and heritage", "Science, nature, and technology", "Children’s museums", "Other"]
KIND_WORDS = [   # checked in order against Wikidata's types, OpenStreetMap's tag, and the name
    (3, r"children"),
    (2, r"science|natural history|planetarium|technology|transport|transit|aviation|mathematic|museum ship|maritime|intrepid|hall of science|nature"),
    (0, r"\bart\b|arts\b|sculpture|gallery|modern|contemporary|design|photograph|drawing|kunst|craft|plaster cast|moma|guggenheim|whitney|frick|noguchi|neue galerie"),
    (1, r"histor|heritage|house|mansion|farm|homestead|tenement|memorial|military|african-american|jewish|biograph|local|ethnograph|culture|police|fire|tavern|cottage|hall\b|richmond town|weeksville|immigra"),
]
CIG_ALIASES = {"Bronx County Historical Society": "Museum of Bronx History", "Queens Museum of Art": "Queens Museum", "Staten Island Historical Society": "Historic Richmond Town", "Weeksville": "Weeksville Heritage Center",
               "The Metropolitan Museum of Art": "Metropolitan Museum of Art", "Snug Harbor Cultural Center & Botanical Garden": "Snug Harbor"}
# Wikidata entries that are closed, merged into another museum, or commercial galleries, though not marked so there
CLOSED_OR_NOT = {"New York City Police Museum", "Kreuzer-Pelton House", "The Scott-Edwards House", "The Peter Houseman House", "Mont Sec House",      # no home since 2012, then four landmark houses with no sign of a museum inside
                 "Guggenheim Museum SoHo", "Museum of Biblical Art", "Deitch Projects", "Rivington Arms", "Henry Clay Frick House", "Master Apartments",
                 "Bellwether Gallery", "Stux Gallery", "Wildenstein Galleries", "Microscope Gallery", "Paleozoic Museum", "New York Museum of Science and Industry",
                 "9/11 Tribute Museum", "National Academy of Design", "Museum of African Art", "World Trade Center Educational Tribute",
                 # not museums: a bus tour, a shop, offices and study rooms, and map labels for exhibits inside parks
                 "Ride of Fame", "House of Cannabis", "Moving Image and Recorded Sound Division", "Henry Luce III Center for the Study of American Culture",
                 "Steere Herbarium", "Commanding Officer's Quarters", "Tractor Exhibit", "Vistor Center", "Historical Museum", "Transportation Museum",
                 "Salvator Mundi Museum of Art", "June 4th Memorial Exhibit"}
# where the words mislead: a city history museum with "art" in its types, and culture museums with no telling word
KIND_OF = {"Museum of the City of New York": 1, "Museum of Chinese in America": 1, "Museum at Eldridge Street": 1, "Mount Vernon Hotel Museum": 1,
           "King Manor Museum": 1, "Italian American Museum": 1, "National Museum of the American Indian George Gustav Heye Center": 1, "Fort Schuyler": 1,
           "Jackie Robinson Museum": 1, "Yeshiva University Museum": 1, "Lesbian Herstory Archives": 1, "Universal Hip Hop Museum": 1,
           "Eyebeam Art and Technology Center": 0, "Mercer Labs Museum of Art and Technology": 0, "Lewis H. Latimer House": 1}
SAME_MUSEUM = {"National September 11 Memorial & Museum": "9/11 Memorial & Museum", "USS Intrepid": "Intrepid Sea, Air & Space Museum",
               "Intrepid Museum": "Intrepid Sea, Air & Space Museum", "USS Growler": "Intrepid Sea, Air & Space Museum", "Brooklyn Historical Society": "Center for Brooklyn History",
               "The AKC Museum of the Dog": "Museum of the Dog", "Rose Center for Earth and Space": "American Museum of Natural History",
               "Richard Gilder Center for Science, Education, and Innovation": "American Museum of Natural History", "Hayden Planetarium": "American Museum of Natural History",
               "MĒRCER LABS": "Mercer Labs Museum of Art and Technology", "Sandy Ground Historical Society": "Sandy Ground Historical Museum",
               "Sugar Hill Children's Museum of Art and Story Telling": "Sugar Hill Children's Museum of Art & Storytelling", "The Cloisters": "The Met Cloisters"}
NOT_MUSEUMS = r"roof garden|libraries and archives|archive$|^gagosian|visitor center$|^the trust for|garden$|cinematheque|film archive"


def museum_key(name):
    return re.sub(r"[^a-z0-9]", "", re.sub(r"^the |, new york$| nyc$|&", " ", name.lower().replace("’", "'")))


def museums():
    """Every museum in the city, from Wikidata and OpenStreetMap together, sorted into a few kinds."""
    geoms, _ = tracts()
    land = shapely.union_all(shapely.buffer(geoms, 0))
    city = shapely.union_all([shapely.make_valid(shape(f["geometry"])) for f in load("boroughs_water.geojson")["features"]])
    ok = shapely.intersection(shapely.buffer(land, 300 / KX), city)     # piers count: the Intrepid is moored in the Hudson
    shapely.prepare(ok)
    found = {}
    for b in load("museums_wikidata.json")["results"]["bindings"]:
        lon, lat = map(float, re.findall(r"-?\d+\.?\d*", b["coord"]["value"])[:2])
        qid = b["m"]["value"].rsplit("/", 1)[1]
        name = b["mLabel"]["value"]
        if re.fullmatch(r"Q\d+", name):
            continue                                 # no English name: not one a visitor would look for
        found[qid] = {"name": name, "ll": [lon, lat], "types": b["types"]["value"].lower(), "web": b.get("web", {}).get("value"), "wd": qid, "osm": False}
    for e in load("museums_osm.json")["elements"]:
        t, at = e.get("tags", {}), e.get("center") or e
        if not t.get("name"):
            continue
        qid = t.get("wikidata")
        m = found.get(qid) if qid else None
        if m is None:                                # the same museum under a slightly different name, or a new one
            k = museum_key(t["name"])
            m = next((x for x in found.values() if museum_key(x["name"]) == k and metres_between(x["ll"], [at["lon"], at["lat"]]) < 400), None)
        if m is None:
            m = found[f"osm{e['id']}"] = {"name": t["name"], "ll": [at["lon"], at["lat"]], "types": "", "web": t.get("website"), "osm": True}
        m["types"] += " " + t.get("museum", "").replace(";", " ")
        m["osm"] = True
        m["web"] = m.get("web") or t.get("website")
        if t.get("fee") in ("no", "yes", "donation"):
            m["fee"] = t["fee"]
    cig = {r["cultural_institutions_group_cig"] for r in load("cig.json") if r.get("fiscal_year_fy") == max(x.get("fiscal_year_fy") or "" for x in load("cig.json"))}
    cig_keys = {museum_key(CIG_ALIASES.get(n, n)) for n in cig}
    out = []
    for m in found.values():
        name = " ".join(m["name"].split())
        if re.search(NOT_MUSEUMS, name.lower()) or not ok.contains(shapely.Point(m["ll"])):
            continue
        if not m["osm"] and not m.get("web"):
            continue                                 # in Wikidata alone, with no website: often closed, never built, or a building, not a museum
        if name in CLOSED_OR_NOT:
            continue
        text = f"{m['types']} {name}".lower()
        kind = KIND_OF.get(name, next((k for k, pat in KIND_WORDS if re.search(pat, text)), 4))
        name = {"National Museum of the American Indian George Gustav Heye Center": "National Museum of the American Indian", "The Cloisters": "The Met Cloisters",
                "Vistor Center": "Visitor Center"}.get(name, name)
        x = {"name": name, "kind": kind, "ll": [round(m["ll"][0], 5), round(m["ll"][1], 5)]}
        if museum_key(name) in cig_keys:
            x["cig"] = 1
        if m.get("web"):
            x["web"] = m["web"]
        if m.get("fee") == "no":
            x["free"] = 1
        out.append(x)
    # one museum listed twice, or a part of a museum listed on its own, such as a planetarium inside a museum, goes
    names = {x["name"] for x in out}
    out = [x for x in out if SAME_MUSEUM.get(x["name"]) not in names]
    out.sort(key=lambda x: len(x["name"]))
    kept = []
    for x in out:
        if not any((x["name"].startswith(y["name"]) or museum_key(x["name"]) == museum_key(y["name"])) and metres_between(x["ll"], y["ll"]) < 400 for y in kept):
            kept.append(x)
    kept.sort(key=lambda x: x["name"].lower().removeprefix("the "))
    missing = cig_keys - {museum_key(x["name"]) for x in kept if "cig" in x}
    boro = {}
    for f in load("boroughs_water.geojson")["features"]:
        g = shapely.make_valid(shape(f["geometry"]))
        boro[f["properties"]["BoroName"]] = sum(1 for x in kept if g.contains(shapely.Point(x["ll"])))
    write("museums.json", kept)
    return {"n": len(kept), "by_kind": [sum(x["kind"] == k for x in kept) for k in range(len(MUSEUM_KINDS))], "cig": sum("cig" in x for x in kept),
            "cig_unmatched": sorted(missing), "by_boro": boro, "free": sum("free" in x for x in kept)}


VENUE_KINDS = ["broadway", "theater", "hall", "club", "dance", "comedy", "big"]
ON_BROADWAY = {"Broadway Theatre", "Palace Theatre", "Winter Garden Theatre"}      # the rest are on side streets


def venues():
    """Music and performing arts venues, picked by hand in scripts/venues.csv. Positions there come from OpenStreetMap or GeoSearch."""
    boros = {f["properties"]["BoroName"]: shapely.make_valid(shape(f["geometry"])) for f in load("boroughs_water.geojson")["features"]}
    out = []
    for r in csv.DictReader((ROOT / "scripts/venues.csv").open(), delimiter="|", quoting=csv.QUOTE_NONE):
        lat, lon = map(float, r["at"].split(","))
        x = {"name": r["name"], "kind": VENUE_KINDS.index(r["kind"]), "ll": [lon, lat], "boro": next(b for b, g in boros.items() if g.contains(shapely.Point(lon, lat)))}
        out.append(x | ({"seats": int(r["seats"])} if r["seats"] else {}) | {k: r[k] for k in ("text", "web") if r[k]})
    out.sort(key=lambda x: x["name"].lower().removeprefix("the "))
    write("venues.json", out)
    broadway, rest = [x for x in out if x["kind"] == 0], [x for x in out if x["kind"]]
    return {"n": len(out), "broadway": len(broadway), "on_broadway": sum(x["name"] in ON_BROADWAY for x in broadway), "broadway_seats": sum(x["seats"] for x in broadway),
            "outside_manhattan": sum(x["boro"] != "Manhattan" for x in rest), "by_boro": {b: sum(x["boro"] == b for x in out) for b in boros}}


def eat_key(name):
    """A restaurant's name without accents, punctuation, or filler words, so that lists that spell it differently still match."""
    s = unicodedata.normalize("NFD", name.lower())
    s = re.sub(r"[’'`.]", "", "".join(c for c in s if not unicodedata.combining(c))).replace("&", " and ")
    s = re.sub(r"\b(the|restaurant|new york|nyc|cafe|and)\b", " ", re.sub(r"[^a-z0-9 ]", " ", s))
    return EAT_SAME.get("".join(s.split()), "".join(s.split()))


EAT_SAME = {"peterluger": "peterlugersteakhouse", "casamonobarjamon": "casamono", "tatiana": "tatianabykwameonwuachi"}


def restaurants():
    """Restaurants on five well-known lists, joined by name. Lists are in scripts/restaurants; positions come from the Michelin data or places.csv."""
    here = ROOT / "scripts/restaurants"
    table = lambda f: list(csv.DictReader((here / f).open(encoding="utf-8"), delimiter="|", quoting=csv.QUOTE_NONE))
    boros = {f["properties"]["BoroName"]: shapely.make_valid(shape(f["geometry"])) for f in load("boroughs_water.geojson")["features"]}
    where, out = {eat_key(r["name"]): r for r in table("places.csv")}, {}
    guide = {}
    for r in csv.DictReader((CACHE / "michelin.csv").open(encoding="utf-8")):
        if r["Location"].endswith("NY, USA") and r["Latitude"] and any(g.contains(shapely.Point(float(r["Longitude"]), float(r["Latitude"]))) for g in boros.values()):
            guide[eat_key(r["Name"])] = r

    def at(name):
        k = eat_key(name)
        if k not in out:
            p, g = where.get(k), guide.get(k)
            if not p and not g:
                raise SystemExit(f"No location for {name}. Add it to scripts/restaurants/places.csv")
            lat, lon = map(float, p["at"].split(",")) if p else (float(g["Latitude"]), float(g["Longitude"]))
            x = out[k] = {"name": name, "ll": [round(lon, 5), round(lat, 5)], "boro": next(b for b, s in boros.items() if s.contains(shapely.Point(lon, lat)))}
            x["cuisine"] = p["cuisine"] if p and p["cuisine"] else g["Cuisine"].replace(" Cuisine", "") if g else ""
            if g:
                x |= {"price": len(g["Price"]), "web": g["Url"]}
        return out[k]

    # The Times list is the text of its page, as pasted: rank, "new", a picture label, name, cuisine, neighborhood
    for block in re.split(r"\n\s*\n", (here / "nyt_100_2026.txt").read_text(encoding="utf-8").strip()):
        rank, *rest = [s.strip() for s in block.strip().split("\n")]
        name, cuisine, hood = [s for s in rest if s != "new" and not s.startswith("Thumbnail for")]
        x = at("Mắm" if name == "Mam" else name)
        x |= {"nyt": int(rank), "cuisine": cuisine.replace(", Tasting", ""), "hood": hood.lstrip("⬤ ").split(" (")[0]}
        if "(and" in hood:
            x["more"] = 1
    for r in table("awards.csv"):
        x = at(r["name"])
        if r["list"] == "beard":
            x["beard"] = x.get("beard", []) + [[int(r["award"]), r["note"]]]
        else:
            x[r["list"]] = 0 if r["award"] == "bib" else int(r["award"])
    for k, g in guide.items():
        if g["Award"] == "Selected Restaurants" and "michelin" not in out.get(k, {}):
            at(g["Name"])["michelin"] = -1
    out = sorted(out.values(), key=lambda x: x["name"].lower().removeprefix("the "))
    for x in out:
        x["lists"] = sum(k in x for k in ("michelin", "nyt", "fifty", "beard", "eater"))
    write("restaurants.json", out)
    star, nyt = [x for x in out if x.get("michelin", 0) > 0], [x for x in out if "nyt" in x]
    outside = lambda xs: sum(x["boro"] != "Manhattan" for x in xs)
    return {"n": len(out), "starred": len(star), "starred_outside": outside(star), "bib": sum(x.get("michelin") == 0 for x in out), "nyt_outside": outside(nyt),
            "nyt_starred": sum(x.get("michelin", 0) > 0 for x in nyt), "nyt_no_michelin": sum("michelin" not in x and eat_key(x["name"]) not in guide for x in nyt), "several": sum(x["lists"] > 1 for x in out)}


# Groups on the map of ethnic communities: name, region (Asia, Latin America, Black America with the Caribbean and Africa, Europe with the Middle East), table, column.
# Asian counts include people who gave more than one origin. Ancestry counts include people who gave two.
ORIGINS = [(n, r, t, c) for r, t, group in [
    (0, "B02018", "Chinese 2, Korean 5, Filipino 12, Indian 21, Bangladeshi 22, Pakistani 25, Nepali 24, Japanese 4, Vietnamese 19, Burmese 10, Indonesian 13, Thai 18, Sri Lankan 27"),
    (0, "B05006", "Uzbek 66"),
    (1, "B03001", "Puerto Rican 5, Dominican 7, Mexican 4, Ecuadorian 21, Colombian 20, Peruvian 23, Honduran 11, Salvadoran 14, Guatemalan 10, Cuban 6, Venezuelan 25, Spanish 28"),
    (1, "B04006", "Brazilian 22"),
    (2, "B04006", "Jamaican 102, Haitian 101, Guyanese 45, Trinidadian 103, Barbadian 96, Nigerian 79, Ghanaian 76"),
    (2, "B05006", "West African 119"),
    (3, "B04006", "Italian 51, Irish 49, Polish 61, Russian 64, Ukrainian 92, Greek 44, Albanian 3, German 42, Hungarian 46, Israeli 50, Arab 6, Egyptian 7, Turkish 91"),
    (3, "B05006", "Yemeni 92, Georgian 82"),
    (3, "C16001", "Yiddish-speaking 9")] for n, c in (x.rsplit(" ", 1) for x in group.split(", "))]


def enclaves():
    """Where each ethnic community is concentrated, by one rule for all, and how the well-known enclave names compare with who lives there now."""
    geoms, ids = tracts()
    base, got = acs()[0], defaultdict(dict)
    for f in sorted(CACHE.glob("origins_*.json")):
        for gid, t in json.loads(f.read_text())["data"].items():
            for v in t.values():
                got[gid[-11:]] |= {k: (n or 0, v["error"].get(k) or 0) for k, n in v["estimate"].items()}
    col = lambda key: np.array([got[g].get(key, (0, 0)) if g in got else (0, 0) for g in ids], float).T
    known = lambda key: np.array([((base[g][0].get(key) or 0), (base[g][1].get(key) or 0)) if g in base else (0, 0) for g in ids], float).T
    pop = known("B01003001")[0]
    groups = [{"name": n, "region": r, "table": t} for n, r, t, _ in ORIGINS]
    count, moe = map(list, zip(*(col(f"{t}{int(c):03d}") for _, _, t, c in ORIGINS)))
    # The survey has no line for African Americans. This takes everyone Black and not Hispanic, less those giving a West Indian or African ancestry.
    black, wi, af = known("B03002004"), col("B04006094"), col("B04006073")
    groups.append({"name": "African American", "region": 2, "table": "B03002"})
    count.append(np.clip(black[0] - wi[0] - af[0], 0, None))
    moe.append(np.sqrt(black[1] ** 2 + wi[1] ** 2 + af[1] ** 2))
    count, moe = np.array(count), np.array(moe)

    # One tract's count is a small sample, so each is averaged with its neighbors, which count half.
    flat = shapely.transform(geoms, lambda c: c * [KX, KY])
    i, j = shapely.STRtree(flat).query(flat, predicate="dwithin", distance=60)
    near = defaultdict(set)
    for a, b in zip(i.tolist(), j.tolist()):
        near[a].add(b)
    W = np.zeros((len(ids), len(ids)))
    W[i, j] = .5
    np.fill_diagonal(W, 1)
    props = [f["properties"] for f in load("tracts.geojson")["features"]]
    lived = (pop >= 200) & np.array([p["ntaname"] != "Rikers Island" for p in props])      # a jail is not a community
    share = np.where(lived, count @ W.T / np.maximum(pop @ W.T, 1), 0)
    city = count.sum(1) / pop.sum()
    for g, n, c in zip(groups, count, city):
        g |= {"n": int(round(n.sum(), -3)), "city": round(100 * c, 2)}

    def clusters(yes):
        left, out = set(np.flatnonzero(yes).tolist()), []
        while left:
            stack = [left.pop()]
            c = set(stack)
            while stack:
                for y in near[stack.pop()] & left:
                    left.discard(y), c.add(y), stack.append(y)
            out.append(sorted(c))
        return out

    outline = coverage(geoms, 20)

    def describe(g, c):
        n, by = count[g][c].sum(), defaultdict(float)
        for t in c:
            by[props[t]["ntaname"], props[t]["boroname"]] += count[g][t]
        top = [k for k, v in sorted(by.items(), key=lambda kv: -kv[1]) if v >= .12 * n][:3] or [max(by, key=by.get)]
        whole = shapely.union_all(outline[c])
        at = shapely.Point(shapely.maximum_inscribed_circle(max(shapely.get_parts(whole), key=lambda p: p.area)).coords[0])     # the middle of its widest part, for the label
        return {"g": g, "n": int(round(n, -2)), "share": round(100 * n / pop[c].sum()), "moe": int(round(np.sqrt((moe[g][c] ** 2).sum()), -2)),
                "where": [k[0] for k in top], "boro": top[0][1], "ll": [round(at.x, 5), round(at.y, 5)], "box": [round(float(v), 4) for v in shapely.total_bounds(outline[c])]}

    # An enclave: neighboring tracts where a group's share is at least three times its share of the city (or 15 points above it, for the largest groups)
    # and at least 3%, with 1,000 people or more, or 500 for groups under 20,000, and a margin of error under half the count.
    each = []
    for g in range(len(groups)):
        for c in clusters(lived & (share[g] >= max(min(3 * city[g], city[g] + .15), .03))):
            d = describe(g, c)
            if d["n"] >= (500 if groups[g]["n"] < 20000 else 1000) and d["moe"] <= d["n"] / 2:
                each.append(d | {"shape": geo(shapely.union_all(outline[c]))})
    each.sort(key=lambda d: -d["n"])

    # For the overview, each tract goes to the one group that stands out most there. The test is stricter: 4 times the city's share (or 12 points above it), and 8%.
    with np.errstate(divide="ignore", invalid="ignore"):
        out = np.where((share >= .08) & (share >= np.minimum(4 * city, city + .12)[:, None]), share * np.log(share / city[:, None]), 0)
    best = np.where(out.max(0) > 0, out.argmax(0), -1)
    main = []
    for g in range(len(groups)):
        for c in clusters(best == g):
            d = describe(g, c)
            if d["n"] >= 1000 and d["moe"] <= d["n"] / 2:
                main.append(d | {"shape": geo(shapely.union_all(outline[c]))})
            else:
                best[c] = -1
    main.sort(key=lambda d: -d["n"])

    feats = [{"type": "Feature", "properties": {"t": k, "where": props[k]["ntaname"], "best": int(best[k]), **{f"g{g}": round(100 * float(share[g][k]), 1) for g in range(len(groups)) if share[g][k] >= .005}}, "geometry": geo(outline[k])} for k in np.flatnonzero(lived).tolist()]

    index, named = {g["name"]: k for k, g in enumerate(groups)}, []
    for r in csv.DictReader((ROOT / "scripts/enclave_names.csv").open(encoding="utf-8"), delimiter="|"):
        lat, lon = map(float, r["at"].split(","))
        g, ring = index[r["group"]], shapely.Point(lon * KX, lat * KY).buffer(500)
        part = shapely.area(shapely.intersection(flat, ring)) / shapely.area(flat)            # the share of each tract within 500 meters
        now = float((count[g] * part).sum() / (pop * part).sum())
        named.append({"name": r["name"], "g": g, "ll": [lon, lat], "from": r["from"], "note": r["note"], "share": round(100 * now, 1), "times": round(now / float(city[g]), 1)})
    write("enclaves.json", {"groups": groups, "tracts": {"type": "FeatureCollection", "features": feats}, "each": each, "main": main, "named": named})
    italy = next(x for x in named if x["name"] == "Little Italy, Manhattan")
    living = [x for x in named if x["from"] != "past"]
    return {"groups": len(groups), "each": len(each), "main": len(main), "named": len(living), "still": sum(x["times"] >= 2 for x in living), "little_italy": round(italy["share"]),
            "italian_city": round(100 * float(city[italy["g"]]))}


def metres_between(a, b):
    return math.hypot((a[0] - b[0]) * KX, (a[1] - b[1]) * KY)


STATE_PARK_NAMES = {"Bayswater": "Bayswater Point"}


def parks_federal():
    """The National Park Service's units and New York State's parks in the city, with the main places inside Gateway named."""
    city = shapely.union_all([shapely.make_valid(shape(f["geometry"])) for f in load("boroughs_water.geojson")["features"]])
    units = []
    for f in load("nps.geojson")["features"]:
        p, g = f["properties"], shapely.make_valid(shape(f["geometry"]))
        if not g.intersects(city):
            continue                                 # elsewhere in the state, or just over the city line, like Saint Paul's Church
        if p["UNIT_CODE"] == "GATE":
            g = g.intersection(city)                 # Gateway's Sandy Hook unit is in New Jersey
        if p["UNIT_CODE"] == "HAGR":
            # Three pieces: the house in St. Nicholas Park; 287 Convent Avenue, the federal lot where it stood from 1889 to 2008; and
            # a lot at 401 West 130th Street, half a mile south, which the City's tax records give to the state Dormitory Authority.
            # That last has nothing to do with the Grange, so it goes.
            house = shapely.Point(-73.9473, 40.8214)
            g = shapely.union_all([x for x in g.geoms if x.distance(house) * KX < 300])
            assert len(getattr(g, "geoms", [g])) == 2, "Hamilton Grange should be the house and its old lot"
        c = shapely.point_on_surface(g)
        props = {"code": p["UNIT_CODE"], "name": p["UNIT_NAME"], "type": p["UNIT_TYPE"], "at": [round(c.x, 5), round(c.y, 5)], "acres": round(g.area * KX * KY / 4046.86)}
        if p["UNIT_CODE"] == "STLI":
            # two islands: the statue stands on the southern one, Liberty Island; Ellis Island is to the north
            isles = sorted((x for x in getattr(g, "geoms", [g]) if x.area * KX * KY > 5000), key=lambda x: x.centroid.y)
            assert len(isles) == 2, len(isles)
            props["parts"] = [[label, [round(q, 5) for q in shapely.point_on_surface(x).coords[0]]] for label, x in zip(("Statue of Liberty", "Ellis Island"), isles)]
        props["agency"] = "nps"
        units.append({"type": "Feature", "id": len(units), "properties": props, "geometry": geo(shapely.simplify(g, 3 / KX))})
    n_nps = len(units)
    # State parks: the file splits some parks into pieces, so pieces are joined by name. Parks over the city line, like Valley Stream, go.
    pieces = {}
    for f in load("state_parks.geojson")["features"]:
        p = f["properties"]
        pieces.setdefault(p["NAME"], (p, []))[1].append(shapely.make_valid(shape(f["geometry"])))
    for name, (p, gs) in sorted(pieces.items()):
        g = shapely.union_all(gs).intersection(city)
        if g.area * KX * KY < 4047:
            continue
        kind = p["CATEGORY"]
        full = name if name.endswith("Park") else f"{STATE_PARK_NAMES.get(name, name)} {kind}"
        c = shapely.point_on_surface(g)
        units.append({"type": "Feature", "id": len(units), "properties": {"code": re.sub(r"[^a-z]+", "-", name.lower()).strip("-"), "name": full, "type": kind,
                      "at": [round(c.x, 5), round(c.y, 5)], "acres": round(g.area * KX * KY / 4046.86), "agency": "state", "url": p["URL"]},
                      "geometry": geo(shapely.simplify(g, 3 / KX))})
    gate = next(shape(f["geometry"]) for f in units if f["properties"]["code"] == "GATE")
    places = [{"name": x["name"], "ll": [round(x["ll"][0], 5), round(x["ll"][1], 5)]} for x in load("gateway_places.json") if x["ll"]]
    for x in places:
        assert gate.distance(shapely.Point(x["ll"])) * KX < 1500, x      # the address search found the place in Gateway, not one with the same name
    write("nps.json", {"units": {"type": "FeatureCollection", "features": units}, "gateway": places})
    nps, state = units[:n_nps], units[n_nps:]
    return {"units": [f["properties"]["code"] for f in nps], "acres": sum(f["properties"]["acres"] for f in nps),
            "gateway_acres": next(f["properties"]["acres"] for f in nps if f["properties"]["code"] == "GATE"),
            "state": [f["properties"]["code"] for f in state], "state_acres": sum(f["properties"]["acres"] for f in state),
            "state_biggest": max((f["properties"] for f in state), key=lambda p: p["acres"])["name"]}


# ---------- restaurant inspections ----------

# The Health Department's cuisines, in families small enough in number to color a map.
FAMILIES = [
    ("American, burgers, and sandwiches", ["American", "New American", "Chicken", "Hamburgers", "Sandwiches", "Sandwiches/Salads/Mixed Buffet", "Salads", "Soups/Salads/Sandwiches", "Soups", "Steakhouse", "Seafood", "Soul Food", "Barbecue", "Hotdogs", "Hotdogs/Pretzels", "Californian", "Southwestern", "Cajun", "Creole", "Creole/Cajun", "Hawaiian"]),
    ("Coffee, bakeries, and sweets", ["Coffee/Tea", "Bakery Products/Desserts", "Donuts", "Juice, Smoothies, Fruit Salads", "Frozen Desserts", "Bagels/Pretzels", "Bottled Beverages", "Pancakes/Waffles", "Nuts/Confectionary", "Fruits/Vegetables"]),
    ("Asian", ["Chinese", "Japanese", "Asian/Asian Fusion", "Korean", "Thai", "Indian", "Southeast Asian", "Bangladeshi", "Chinese/Japanese", "Filipino", "Pakistani", "Indonesian", "Afghan"]),
    ("Latin American and Caribbean", ["Latin American", "Mexican", "Caribbean", "Spanish", "Tex-Mex", "Peruvian", "Brazilian", "Chilean", "Chimichurri", "Chinese/Cuban"]),
    ("Pizza, Italian, and European", ["Pizza", "Italian", "French", "New French", "Irish", "Greek", "Eastern European", "Continental", "Russian", "Tapas", "German", "Polish", "Portuguese", "English", "Scandinavian", "Basque", "Czech", "Haute Cuisine"]),
    ("Middle Eastern, Jewish, and African", ["Middle Eastern", "Mediterranean", "Jewish/Kosher", "Turkish", "African", "Ethiopian", "Moroccan", "Egyptian", "Armenian", "Lebanese", "Iranian"]),
    ("Other or not listed", ["Other", "Fusion", "Vegan", "Vegetarian", "Australian", "Polynesian", "Not Listed/Not Applicable", ""]),
]
CUISINE_NAMES = {"": "Not listed", "Not Listed/Not Applicable": "Not listed", "Juice, Smoothies, Fruit Salads": "Juice, smoothies, and fruit salads", "Asian/Asian Fusion": "Asian fusion", "Nuts/Confectionary": "Nuts and candy", "Jewish/Kosher": "Jewish and kosher",
                 "Sandwiches/Salads/Mixed Buffet": "Sandwiches, salads, and buffet", "Soups/Salads/Sandwiches": "Soups, salads, and sandwiches", "Bakery Products/Desserts": "Bakeries and desserts", "Hotdogs": "Hot dogs", "Hotdogs/Pretzels": "Hot dogs and pretzels",
                 "Coffee/Tea": "Coffee and tea", "Bagels/Pretzels": "Bagels and pretzels", "Pancakes/Waffles": "Pancakes and waffles", "Fruits/Vegetables": "Fruits and vegetables", "Frozen Desserts": "Frozen desserts", "Bottled Beverages": "Bottled drinks", "Soul Food": "Soul food", "Haute Cuisine": "Haute cuisine"}
GRADES = {"A": 0, "B": 1, "C": 2, "Z": 3, "P": 3}      # 3 is grade pending, 4 is no grade yet


def shop_name(s):
    """Business names come in capitals. Keep short ones with no vowels, like BBQ and NYC, and any already in mixed case."""
    s = " ".join(s.replace("`", "'").split())
    if s.upper() == s:
        def word(m):
            w = m[0]
            if w in {"II", "III", "IV", "USA", "JFK", "LGA", "IHOP", "NYU", "CUNY", "YMCA", "MOMA", "UN", "TGI", "UES", "UWS", "AMC"} or (len(w) < 4 and not set(w) & set("AEIOUY") and w not in {"MR", "MRS", "MS", "DR", "ST", "LTD", "JR", "SR", "TH", "RD", "ND", "S", "T"}) or (w == "NY"):
                return w
            w = w.capitalize()
            return re.sub(r"^Mc(\w)", lambda k: "Mc" + k[1].upper(), w)
        s = re.sub(r"[^\W\d_]+", word, s)
        s = re.sub(r"(?<=\w)'(S|T|Ll|Re|Ve|D|M|N)\b", lambda m: "'" + m[1].lower(), s)
        s = re.sub(r"(?<=\d)(St|Nd|Rd|Th|ND|RD|TH)\b", lambda m: m[1].lower(), s)
        s = re.sub(r"(?<=\w )(Of|The|And|At|On|In|By|For)\b(?= \w)", lambda m: m[1].lower(), s)
    s = re.sub(r",? (LLC|Llc|Inc|INC|Corp|CORP)\.?$", "", s)
    s = re.sub(r"\b(Nyc|Bbq)\b", lambda m: m[0].upper(), s)
    return re.sub(r"'", "\u2019", s)


def inspections():
    """Every restaurant in business, with its cuisine and the last grade the Health Department gave it."""
    places, seen = load("inspected_places.json"), defaultdict(list)
    for r in rows("inspections.csv"):
        seen[r["camis"]].append(r)
    family = {c: i for i, (_, cs) in enumerate(FAMILIES) for c in cs}
    unknown = {r[0]["cuisine_description"] for r in seen.values()} - set(family)
    assert not unknown, f"new cuisines to put in FAMILIES: {unknown}"
    names = {c: CUISINE_NAMES.get(c, c.replace("/", " and ")) for c in family}
    cuisines = sorted({(names[c], i) for c, i in family.items()})
    at_c = {n: k for k, (n, _) in enumerate(cuisines)}
    day = lambda r: r["inspection_date"][:10]
    short = lambda s: int(s.replace("-", "")[2:])                     # 2026-12-23 becomes 261223
    out, lost = [], 0
    for camis, rs in seen.items():
        r = rs[0]
        x, y, boro = num(r["longitude"]), num(r["latitude"]), r["boro"]
        if y < 40:
            if camis not in places:
                lost += 1
                continue
            (x, y), boro = places[camis]["ll"], places[camis]["boro"]
        been = [q for q in rs if day(q) > "1901"]
        graded = [q for q in been if q["grade"]]
        g, score, when, extra = 4, None, 0, {}
        if been:
            last = max(map(day, been))
            use = max(graded or been, key=day)
            g, when = GRADES.get(use["grade"], 4), short(day(use))
            score = int(use["score"]) if use["score"] else None
            newer = [q for q in been if day(q) > day(use) and q["inspection_type"] == "Cycle Inspection / Initial Inspection" and num(q["score"]) > 13]
            if g < 4 and newer:                                       # it did badly on a first visit since, so a second one will decide its next grade
                q = max(newer, key=day)
                extra = {"n": [int(q["score"]), short(day(q))]}
            if g == 3 and "Reopening" in use["inspection_type"]:      # the few points from a visit to let it reopen say little
                score, extra["r"] = None, 1
            final = [q["action"] for q in been if day(q) == last]
            if any("losed by" in a for a in final) and not any("re-opened" in a for a in final):
                extra["x"] = short(last)
        nth = lambda m: m[0] + ("th" if int(m[0]) % 100 in (11, 12, 13) else {1: "st", 2: "nd", 3: "rd"}.get(int(m[0]) % 10, "th"))
        street = re.sub(r"\b\d+(?= (Avenue|Street|Road|Drive|Place|Lane|Terrace|Court)\b)", nth, shop_name(" ".join(r["street"].split())))
        out.append({"n": shop_name(r["dba"]) or "Name not listed", "a": " ".join(f"{r['building'].strip(' 0') and r['building'].strip()} {street}".split()), "x": round(x, 5), "y": round(y, 5),
                    "b": ["Manhattan", "Brooklyn", "Queens", "Bronx", "Staten Island"].index(boro), "c": at_c[names[r["cuisine_description"]]], "g": g, "s": score, "d": when, "e": extra, "r": r})
    out.sort(key=lambda p: (p["n"].lower(), p["a"]))
    assert lost < .03 * len(seen), lost
    tables, unplaced = outdoor([(i, p["r"]) for i, p in enumerate(out)])
    asof = max(r[0]["record_date"] for r in seen.values())[:10]
    write("inspections.json", {"families": [n for n, _ in FAMILIES], "cuisines": cuisines, **{k: [p[k] for p in out] for k in "naxybcgsd"}, "e": {i: p["e"] for i, p in enumerate(out) if p["e"]}, "o": dict(sorted(tables.items()))})
    tally = Counter(p["g"] for p in out)
    lettered = sum(tally[k] for k in range(3))
    top = Counter(cuisines[p["c"]][0] for p in out if cuisines[p["c"]][0] != "Not listed").most_common(6)
    per = {b: [sum(p["b"] == i and p["g"] == k for p in out) for k in range(5)] for i, b in enumerate(["Manhattan", "Brooklyn", "Queens", "Bronx", "Staten Island"])}
    return {"n": len(out), "lost": lost, "asof": asof, "grades": [tally[k] for k in range(5)], "a_pct": round(100 * tally[0] / lettered, 2), "unseen": sum(p["d"] == 0 for p in out), "top": top, "per_boro": per,
            "outdoor": len(tables), "sidewalk": sum(v & 1 for v in tables.values()), "roadway": sum(v >> 1 for v in tables.values()), "outdoor_boro": [sum(out[i]["b"] == b for i in tables) for b in range(5)], "outdoor_lost": len(unplaced)}


# ---------- the water's edge ----------

# Shoreline the Parks Department owns but the public cannot freely enter: bird islands, the city cemetery, a park still being built, and roadsides.
NOT_OPEN = {"South Brother Island", "North Brother Island", "Isle Of Meadows", "Shooters Island", "Pralls Island", "Mill Rock Park", "Hart Island", "Freshkills Park", "Grand Central Parkway Extension", "Dubos Point Wildlife Sanctuary"}
WATER_KINDS = ["ferry", "launch", "marina", "beach", "pier", "fishing"]
LANDING = {"Dumbo": "Dumbo/Fulton Ferry", "DUMBO": "Dumbo/Fulton Ferry", "Midtown West/W 39th St-Pier 79": "Midtown West 39th St-Pier 79", "Gov. Island/Yankee Pier": "Governors Island"}   # the count of riders spells some landings its own way
LANDING_NAMES = {"Wall St/Pier 11": "Wall Street, Pier 11", "Atlantic Ave/BBP Pier 6": "Atlantic Avenue, Brooklyn Bridge Park Pier 6", "Dumbo/Fulton Ferry": "Dumbo, Fulton Ferry", "Red Hook/Atlantic Basin": "Red Hook, Atlantic Basin",
                 "East 90th St": "East 90th Street", "Sunset Park/BAT": "Sunset Park, Brooklyn Army Terminal", "Battery Park City/Vesey St.": "Battery Park City, Vesey Street", "Midtown West 39th St-Pier 79": "Midtown West, Pier 79", "St. George": "St. George, NYC Ferry"}
ALSO_FERRY = {"Wall St/Pier 11": "Also NY Waterway to Hoboken and Jersey City, and Seastreak to Sandy Hook in summer.", "Battery Park City/Vesey St.": "Also NY Waterway, Seastreak, and Liberty Landing boats to New Jersey.",
              "Midtown West 39th St-Pier 79": "Also NY Waterway and Seastreak boats to New Jersey.", "East 34th Street": "Also Seastreak boats to Highlands and Atlantic Highlands, New Jersey, from the dock at 35th Street."}
# Where those boats land on the far side. Kept apart from the city's own landings, so they do not enter its counts.
ACROSS = {"Edgewater": (-73.9697, 40.8279), "Port Imperial, Weehawken": (-74.0104, 40.7766), "Lincoln Harbor, Weehawken": (-74.0227, 40.7587), "Hoboken, 14th Street": (-74.0225, 40.7529), "Hoboken Terminal": (-74.0266, 40.7350),
          "Paulus Hook, Jersey City": (-74.0321, 40.7138), "Liberty Harbor, Jersey City": (-74.0434, 40.7113), "Liberty Landing, Jersey City": (-74.0399, 40.7096), "Liberty State Park": (-74.0344, 40.7075), "Ellis Island": (-74.0405, 40.6990),
          "Liberty Island": (-74.0477, 40.6899), "South Amboy": (-74.2744, 40.4897), "Belford": (-74.0790, 40.4335), "Atlantic Highlands": (-74.0343, 40.4193), "Highlands": (-73.9963, 40.4094), "Sandy Hook": (-74.0077, 40.4646)}
FREE_KAYAKS = {"Hudson River Park (Pier 26)": "the Downtown Boathouse", "Brooklyn Bridge Park": "the Brooklyn Bridge Park Boathouse", "Louis J Valentino, Jr Park & Pier": "the Red Hook Boaters", "Hudson River Park (Pier 96)": "the Manhattan Community Boathouse"}
LAUNCH_NAMES = {"Louis J Valentino, Jr Park & Pier": "Valentino Pier, Red Hook", "Manhattan Avenue": "Manhattan Avenue street end, Greenpoint", "Fort Knox": "Fort Knox, Bronx River", "Randalls Island": "Randall’s Island", "ROWNY Paerdegat Basin": "Paerdegat Basin, rowing club",
                "Kazimiroff Boulevard at Bronx River Parkway": "Kazimiroff Boulevard, Bronx River", "Beach 57th- Beach 58th Street": "Beach 57th Street", "Beach 32nd - Beach 33rd Street": "Beach 32nd Street", "Campbell Sports Center/Muscota Marsh": "Muscota Marsh"}
FISHING_NAMES = {"Riverdale Waterfront Promenade and Fishing Access": "Riverdale waterfront", "E. River Esplanade": "East River Esplanade", "Ft. Washington Park": "Fort Washington Park", "Pier34 South": "Pier 34", "Great Kills- Crooke's Point": "Great Kills, Crooke’s Point",
                 "Great Kills- Bulkhead Rd.": "Great Kills, Bulkhead Road", "Wolffe's Pond Park": "Wolfe’s Pond Park", "Kane's Park (Clason Pt.)": "Kane’s Park, Clason Point", "Access streets off Seagirt Blvd.": "Street ends off Seagirt Boulevard", "Shore Blvd at Sheepshead Bay": "Shore Boulevard, Sheepshead Bay",
                 "Columbia St. Esplanade": "Columbia Street Esplanade", "W 10th- W 18th St": "West 10th to West 18th Road, Broad Channel", "Hunt's Point Riverside Park": "Hunts Point Riverside Park", "Hunt's Point Landing": "Hunts Point Landing", "Costco Queens": "Walkway behind Costco, Astoria", "Faber Park and Pool": "Faber Park", "Astoria Houses Promenade/Hallett's Cove": "Astoria Houses promenade"}
BEACH_VISITS = {"Coney Island": "Coney Island Beach", "Wolfes Pond Beach": "Wolfe's Pond Beach"}


def waterfront():
    """Places where the public can reach the water, and how many homes are near one."""
    curly = lambda t: " ".join(t.split()).replace("'", "’")
    hand = [r | {"ll": [float(v) for v in r["at"].split(",")]} for r in csv.DictReader((ROOT / "scripts/water_access.csv").open(encoding="utf-8"), delimiter="|", quoting=csv.QUOTE_NONE)]
    sites, spot = [], lambda x, y: [round(float(x), 5), round(float(y), 5)]
    add = lambda kind, name, ll, note="", **more: sites.append({"k": WATER_KINDS.index(kind), "name": curly(name), "ll": spot(*ll)} | ({"note": curly(note)} if note else {}) | more)

    # NYC Ferry. Its schedule also lists shuttle buses in the Rockaways, which are left out.
    boards = defaultdict(int)
    for r in load("ferry_boardings.json"):
        boards[LANDING.get(r["stop"], r["stop"])] += int(float(r["n"]))
    lines = []
    for file, buses in (("gtfs_ferry.zip", {"RES", "RWS"}), ("gtfs_siferry.zip", set())):
        with zipfile.ZipFile(CACHE / file) as zf:
            path = {n.rsplit("/", 1)[-1]: n for n in zf.namelist()}
            read = lambda n: list(csv.DictReader(io.TextIOWrapper(zf.open(path[n]), "utf-8-sig")))
            routes = {r["route_id"]: r["route_long_name"] for r in read("routes.txt") if r["route_id"] not in buses}
            trips = {t["trip_id"]: t for t in read("trips.txt") if t["route_id"] in routes}
            calls = defaultdict(set)
            for c in read("stop_times.txt"):
                if c["trip_id"] in trips:
                    calls[c["stop_id"]].add(routes[trips[c["trip_id"]]["route_id"]])
            bends = defaultdict(list)
            for q in read("shapes.txt"):
                bends[q["shape_id"]].append((int(q["shape_pt_sequence"]), float(q["shape_pt_lon"]), float(q["shape_pt_lat"])))
            for route, long in routes.items():
                shapes = {t["shape_id"] for t in trips.values() if t["route_id"] == route and t["shape_id"] in bends}
                if shapes:
                    path_of = [shapely.LineString([(x, y) for _, x, y in sorted(bends[i])]) for i in sorted(shapes)]
                    lines.append({"type": "Feature", "properties": {"name": long}, "geometry": geo(shapely.simplify(shapely.union_all(path_of), 8 / KX))})
            if buses:
                for q in read("stops.txt"):
                    n = q["stop_name"]
                    if q["stop_id"] in calls:
                        what = sorted(calls[q["stop_id"]])
                        add("ferry", LANDING_NAMES.get(n, n), (q["stop_lon"], q["stop_lat"]), f"NYC Ferry: {', '.join(what)}. {ALSO_FERRY.get(n, '')}", **({"n": boards.pop(n)} if n in boards else {}))
    boards.pop("(blank)", None)
    assert not boards, f"Riders at landings the schedule does not have: {dict(boards)}"

    for r in load("water_launches.json"):
        raw = " ".join(r["name"].split())
        gate = "GNRA" in raw
        name = LAUNCH_NAMES.get(raw) or re.sub(r"Hudson River Park \((Pier \d+)\)", r"\1, Hudson River Park", re.sub(r"\s*\(GNRA.*?\)", "", raw))
        note = f"Free kayaking on some summer days, with {FREE_KAYAKS[raw]}." if raw in FREE_KAYAKS else "In Gateway National Recreation Area." if gate else "NYC Parks lists this launch as closed for repairs." if "72nd" in raw else "Closed while the boat basin is rebuilt." if "79th" in raw else ""
        add("launch", name, r["the_geom"]["coordinates"], note, **({"free": 1} if raw in FREE_KAYAKS else {}))
    assert sum("free" in x for x in sites) == len(FREE_KAYAKS)

    ramp = next(r["ll"] for r in hand if "boat ramp" in r["name"])
    twin = [x for x in sites if x["k"] == 1 and x["name"] == "Great Kills Park"]
    assert len(twin) == 1 and math.hypot((twin[0]["ll"][0] - ramp[0]) * KX, (twin[0]["ll"][1] - ramp[1]) * KY) < 60
    sites.remove(twin[0])                                                     # the same ramp, described more fully in the hand-kept list

    closed = "West 79th Street Boat Basin"
    osm = load("water_osm.json")["elements"]
    ring = lambda e: [(q["lon"], q["lat"]) for q in e["geometry"]]
    def outline(e):
        parts = [shapely.LineString(ring(m)) for m in e["members"] if m.get("geometry") and m["role"] != "inner"] if e["type"] == "relation" else [shapely.LineString(ring(e))]
        return shapely.make_valid(shapely.union_all(list(shapely.polygonize([shapely.union_all(parts)]).geoms)))
    for e in osm:
        tg = e["tags"]
        if tg.get("leisure") == "marina":
            at = (e["lon"], e["lat"]) if e["type"] == "node" else ((e["bounds"]["minlon"] + e["bounds"]["maxlon"]) / 2, (e["bounds"]["minlat"] + e["bounds"]["maxlat"]) / 2)
            name = tg["name"].replace("Yaht", "Yacht")
            add("marina", name, at, "Closed for rebuilding. The City expects to reopen it in 2028." if name == closed else "Private club." if "Club" in name else "")

    # Beaches with lifeguards. The City draws each in many sections, joined here.
    sand, visits = defaultdict(list), {r["beach"]: int(float(r["n"])) for r in load("beach_visits.json")}
    for r in load("water_beaches.json"):
        sand[r["name"]].append(shapely.make_valid(shape(r["multipolygon"])))
    beaches = []
    for name, gs in sorted(sand.items()):
        g = shapely.union_all(gs)
        riis = name == "Jacob Riis"
        full = {"Jacob Riis": "Jacob Riis Park", "Wolfes Pond Beach": "Wolfe’s Pond Beach", "Coney Island": "Coney Island and Brighton Beach"}.get(name, name)
        n = None if riis else visits.pop(BEACH_VISITS.get(name, name))
        beaches.append({"type": "Feature", "properties": {"i": len(sites)}, "geometry": geo(shapely.simplify(shapely.buffer(shapely.buffer(g, 12 / KX), -12 / KX), 4 / KX))})
        add("beach", full, shapely.point_on_surface(g).coords[0], "Run by the National Park Service. Lifeguards watch only some sections, and some are closed because of erosion." if riis else "Run by NYC Parks. Swim only when lifeguards are on duty.", **({"n": n} if n else {}))
    assert not visits, visits
    for r in hand:
        add(r["kind"], r["name"], r["ll"], r["note"])
    order = [x for x in sites if x["k"] == 4]
    far = lambda a, b: math.hypot((a[0] - b[0]) * KX, (a[1] - b[1]) * KY)
    for r in load("water_fishing.json"):
        at = r["the_geom"]["coordinates"]
        near = [p for p in order if far(at, p["ll"]) < 170]
        if r.get("ownership") == "Private" or r["site"] == "Marine Parkway Bridge bulkhead":
            continue                                                          # a bait shop, a marina already on the map, and a spot the file puts at the wrong bridge
        if near:
            min(near, key=lambda p: far(at, p["ll"]))["fish"] = 1              # fishing from a pier: one dot, not two
        else:
            add("fishing", FISHING_NAMES.get(r["site"], r["site"]), at)

    # Parks and walkways on the water
    areas = [(f["properties"]["signname"], shapely.make_valid(shape(f["geometry"]))) for f in load("parks.geojson")["features"] if f["geometry"] and f["properties"].get("waterfront") and f["properties"]["signname"] not in NOT_OPEN]
    areas += [(f["properties"]["NAME"], shapely.make_valid(shape(f["geometry"]))) for f in load("state_parks.geojson")["features"] if f["properties"]["NAME"] not in ("Clay Pit Ponds", "Old Croton Aqueduct", "Valley Stream")]
    areas += [(e["tags"]["name"], outline(e)) for e in osm if e["tags"].get("leisure") == "park"]
    opened = {r["wpaa_id"]: r["name"] for r in load("water_walks.json") if "Open" in r.get("status", "")}
    areas += [(opened[r["wpaa_id"]], shapely.make_valid(shape(r["the_geom"]))) for r in load("water_walk_shapes.json") if r["wpaa_id"] in opened]
    land = shapely.union_all(shapely.make_valid(np.array([shape(f["geometry"]) for f in load("nta.geojson")["features"]])))
    gate = shapely.union_all([shapely.make_valid(shape(f["geometry"])) for f in load("nps.geojson")["features"] if f["properties"]["UNIT_CODE"] == "GATE"])
    areas.append(("Gateway National Recreation Area", gate))
    # Many of these outlines take in land under the water. Keep the dry part.
    areas = [(n, c) for n, g in areas if not (c := shapely.intersection(g, land)).is_empty]
    by = defaultdict(list)
    for n, g in areas:
        by[curly(n)].append(g)
    parks = [{"type": "Feature", "properties": {"name": "Public waterfront" if n in ("Park", "Garden") else n}, "geometry": geo(shapely.simplify(shapely.union_all(gs), 4 / KX))} for n, gs in sorted(by.items())]

    # How many homes are within half a mile of the water's edge in one of these places, or of a spot on the map? Marinas do not count: many are private.
    tide = shapely.union_all([shapely.make_valid(shape(f["geometry"])) for f in load("water.geojson")["features"] if f["geometry"] and f["properties"]["feat_code"] in ("2620", "2630", "2660")])
    edge = shapely.intersection(shapely.union_all([g for _, g in areas]), shapely.buffer(shapely.simplify(tide, 5 / KX), 60 / KX))
    scale = lambda g: shapely.transform(g, lambda c: c * [KX, KY])
    marks = shapely.points(np.array([x["ll"] for x in sites if x["k"] != 2]) * [KX, KY])
    reach = [*shapely.get_parts(scale(edge)), *marks]
    H = np.array([(num(r["longitude"]), num(r["latitude"]), num(r["unitsres"])) for r in rows("lot_homes.csv") if r["latitude"]])
    homes = shapely.points(H[:, :2] * [KX, KY])
    _, d = shapely.STRtree(reach).query_nearest(homes, return_distance=True, all_matches=False)
    boro = np.full(len(H), -1)
    names = []
    for j, f in enumerate(load("boroughs_water.geojson")["features"]):
        g = shapely.make_valid(shape(f["geometry"])); shapely.prepare(g)
        names.append(next(v for v in f["properties"].values() if str(v).title() in {b.title() for b in BOROS}).title())
        boro[shapely.contains_xy(g, H[:, 0], H[:, 1])] = j
    share = lambda m: round(100 * float(H[m & (d <= WALKS["half"]), 2].sum() / H[m, 2].sum()), 1)
    from fetch import FERRY_LEGS
    legs, who, stops = {e["id"]: e for e in load("ferry_osm.json")["elements"]}, [], defaultdict(set)
    for firm, ids in FERRY_LEGS.items():
        for i in ids:
            e = legs[i]                                                       # a missing one means the map's volunteers redrew it: find its new number
            assert e["tags"].get("route") == "ferry" and firm.split()[0] in e["tags"].get("operator", ""), e["tags"]
            path = ring(e)
            summer = e["tags"].get("seasonal") == "summer"
            who.append({"type": "Feature", "properties": {"name": firm} | ({"summer": 1} if summer else {}), "geometry": geo(shapely.simplify(shapely.LineString(path), 8 / KX))})
            for end in (path[0], path[-1]):
                spots = [n for n, at in ACROSS.items() if far(at, end) < 120]
                assert spots or min(far(x["ll"], end) for x in sites if x["k"] == 0) < 350, (i, end)
                for n in spots:
                    stops[n].add(firm)
    across = [{"name": n, "ll": spot(*at), "by": sorted(stops[n])} for n, at in ACROSS.items()]
    assert all(x["by"] for x in across), across
    write("waterfront.json", {"across": across, "routes": {"type": "FeatureCollection", "features": who}, "sites": sites, "beaches": {"type": "FeatureCollection", "features": beaches}, "parks": {"type": "FeatureCollection", "features": parks}, "lines": {"type": "FeatureCollection", "features": lines}})
    ferry = sorted((x for x in sites if x["k"] == 0 and "n" in x), key=lambda x: -x["n"])
    return {"kinds": [sum(x["k"] == i for x in sites) for i in range(len(WATER_KINDS))], "half_pct": share(np.ones(len(H), bool)), "per_boro": {n: share(boro == j) for j, n in enumerate(names)},
            "ferry_top": ferry[0]["name"], "ferry_n": sum(x["n"] for x in ferry), "nyc_ferry": len(ferry), "beach_n": sum(x.get("n", 0) for x in sites if x["k"] == 3), "free": len(FREE_KAYAKS), "pier_fish": sum("fish" in x for x in sites)}


# ---------- utilities ----------
PIPE_OWNER = {"Brooklyn Union Gas Co": "National Grid", "Keyspan": "National Grid", "Consolidated Edison Co Of Ny": "Con Edison", "Transcontinental Gas PL": "Transco (Williams)",
              "Texas Eastern Trans Co": "Texas Eastern (Enbridge)", "Iroquois Gas Trans Co": "Iroquois Gas Transmission"}
# The state's water map leaves four lines unnamed. These names follow from where each one starts and ends.
WATER_LINES = {4: "Aqueduct from Kensico to Hillview", 5: "Aqueduct from Kensico to Hillview", 7: "Croton supply into Manhattan", 15: "Delaware Aqueduct"}
PLANT_NAMES = {"NYU LANGONE HEALTH": "NYU Langone Health", "NYC-HH - CONEY ISLAND HOSPITAL": "Coney Island Hospital", "NYC-HH-New Bellevue Hospital": "Bellevue Hospital", "Montefieor Medical Center Moses Division": "Montefiore Medical Center, Moses Division",
               "New York Presbyterian Hospital- 68th Street": "NewYork-Presbyterian Hospital, 68th Street", "New York Presbyterian Hospital-168th St": "NewYork-Presbyterian Hospital, 168th Street", "Bayswater Peaking Facility LLC": "Bayswater Peaking Facility"}
STEAM_KBTU_PER_SQFT = 500      # above this a building's report is an error, or one meter for several buildings


def utilities():
    """Where the city's electricity, gas, steam, and water come from, and the large public routes they take. Street mains are not published."""
    city = shapely.union_all([shapely.make_valid(shape(f["geometry"])) for f in load("boroughs_water.geojson")["features"]])
    near = shapely.buffer(city, 3000 / KX)
    shapely.prepare(city), shapely.prepare(near)
    pt = lambda x, y: [round(float(x), 5), round(float(y), 5)]
    plants = []
    for f in load("power_plants.geojson")["features"]:
        p = f["properties"]
        ll = pt(p["Longitude"], p["Latitude"])
        if city.contains(shapely.Point(ll)):
            plants.append({"name": PLANT_NAMES.get(p["Plant_Name"], p["Plant_Name"]), "ll": ll, "mw": p["Total_MW"], "fuel": {"natural gas": "gas", "petroleum": "oil"}.get(p["PrimSource"], p["PrimSource"])})
    plants.sort(key=lambda p: -p["mw"])
    lines, subs = [], []
    for e in load("power_osm.json")["elements"]:
        t = e["tags"]
        kv = max([int(v) // 1000 for v in re.findall(r"\d+", t.get("voltage", ""))] or [0])
        if t["power"] == "substation":
            if e["type"] == "node":
                x, y = e["lon"], e["lat"]
            else:
                b = e["bounds"]
                x, y = (b["minlon"] + b["maxlon"]) / 2, (b["minlat"] + b["maxlat"]) / 2
            if kv >= 69 and t.get("substation") not in ("traction", "converter", "industrial") and city.contains(shapely.Point(x, y)):
                subs.append({"ll": pt(x, y), "kv": kv, **({"name": t["name"]} if t.get("name") else {})})
        elif kv >= 69:
            g = shapely.LineString([(q["lon"], q["lat"]) for q in e["geometry"]])
            if g.intersects(city) and t.get("name") != "Neptune Cable":      # Neptune only passes offshore, on its way to Long Island
                under = t["power"] == "cable" or t.get("location") in ("underground", "underwater")
                lines.append({"type": "Feature", "properties": {"kv": kv, "under": int(under), **({"name": t["name"]} if t.get("name") else {})}, "geometry": geo(shapely.simplify(g, 5 / KX))})
    pipes = []
    for f in load("gas_pipelines.geojson")["features"]:
        g = shapely.intersection(shape(f["geometry"]), near)
        if not g.is_empty:
            p = f["properties"]
            pipes.append({"type": "Feature", "properties": {"owner": PIPE_OWNER.get(p["Operator"], p["Operator"]), "inter": int(p["TYPEPIPE"] == "Interstate")}, "geometry": geo(g)})
    land = shapely.union_all(shapely.buffer(tracts()[0], 0))
    def areas(file, names):
        out = []
        for f in load(file)["features"]:
            g = shapely.intersection(shapely.make_valid(shape(f["geometry"])), land)
            if g.area * KX * KY > 1e5:
                out.append({"type": "Feature", "properties": {"name": names[f["properties"]["comp_short"]]}, "geometry": geo(shapely.simplify(g, 15 / KX))})
        return {"type": "FeatureCollection", "features": out}
    gas = areas("gas_territories.geojson", {"NGRID - NYC": "National Grid", "NGRID - LI": "National Grid", "CONED": "Con Edison"})
    electric = areas("electric_territories.geojson", {"ConEd": "Con Edison", "LIPA": "PSEG Long Island"})
    tunnels = [{"type": "Feature", "properties": {"name": f["properties"].get("Name") or WATER_LINES[f["properties"]["OBJECTID"]]}, "geometry": geo(shapely.simplify(shape(f["geometry"]), 30 / KX))}
               for f in load("water_tunnels.geojson")["features"]]
    pieces = {}
    for f in load("water_reservoirs.geojson")["features"]:
        p = f["properties"]
        name = p["NAME"].replace("Muskoot", "Muscoot").replace("Lake Kirk", "Kirk Lake")
        r = pieces.setdefault(name, {"g": [], "west": p["WATERSHED"] == "WOH", "bg": None, "year": None})
        r["g"].append(shapely.make_valid(shape(f["geometry"])))
        if p["Capacity"]:
            r["bg"] = float(p["Capacity"])
        if (p["YearCompleted"] or 0) > 1800:
            r["year"] = p["YearCompleted"]
    pieces["Croton"]["bg"] = pieces["Croton"]["bg"] or 19.0        # missing from the file. DEP's page on the New Croton Reservoir gives 19 billion gallons
    reservoirs = [{"type": "Feature", "properties": {"name": n if "Lake" in n else f"{'New Croton' if n == 'Croton' else n} Reservoir", "west": int(r["west"]), "bg": r["bg"], "year": r["year"]},
                   "geometry": geo(shapely.simplify(shapely.union_all(r["g"]), 40 / KX))} for n, r in sorted(pieces.items())]
    osm = {e["tags"]["name"]: pt(e["center"]["lon"], e["center"]["lat"]) for e in load("water_sites.json")["elements"]}
    place = lambda f: pt(*load(f)["features"][0]["geometry"]["coordinates"])
    plant = lambda n: next(p for p in plants if p["name"] == n)
    water = [{"name": "Hillview Reservoir", "ll": osm["Hillview Reservoir"], "what": "hillview"}, {"name": "Jerome Park Reservoir", "ll": osm["Jerome Park Reservoir"], "what": "jerome"},
             {"name": "Croton Filtration Plant", "ll": place("place_croton.json"), "what": "croton"},
             {"name": "Ultraviolet disinfection plant", "ll": osm["Catskill-Delaware Ultraviolet Light Disinfection Facility"], "what": "uv"}]
    steam = [{"name": "East River", "ll": plant("East River")["ll"], "power": 1}, {"name": "59th Street", "ll": plant("59th Street")["ll"], "power": 1}, {"name": "74th Street", "ll": plant("74th Street")["ll"], "power": 1},
             {"name": "60th Street", "ll": place("place_steam60.json")}, {"name": "Ravenswood", "ll": plant("Ravenswood")["ll"]},
             {"name": "Brooklyn Navy Yard", "ll": plant("Brooklyn Navy Yard Cogeneration")["ll"], "power": 1, "contract": 1}]
    rows = load("steam_buildings.json")
    year = max(r["year_ending"][:4] for r in rows)
    users, elsewhere, odd = {}, 0, 0
    for r in rows:
        if r["year_ending"][:4] != year or "latitude" not in r:
            continue
        use, sqft = float(r["district_steam_use_kbtu"]), num(r.get("property_gfa_calculated")) or 0
        ll = pt(r["longitude"].strip(", "), r["latitude"].strip(", "))
        if ll[1] > 40.796 or not -74.02 < ll[0] < -73.94:
            elsewhere += 1                            # a campus or a housing complex with a boiler plant of its own, not Con Edison's system
        elif not sqft or use / sqft > STEAM_KBTU_PER_SQFT:
            odd += 1
        elif use > 0 and (tuple(ll) not in users or users[tuple(ll)]["sqft"] < sqft):
            users[tuple(ll)] = {"name": " ".join(html.unescape(r["property_name"]).split()), "at": " ".join(r["address_1"].split()), "sqft": int(sqft), "ll": ll}    # one per spot: a complex and its parts report separately
    users = sorted(users.values(), key=lambda u: -u["sqft"])
    write("utilities.json", {"plants": plants, "lines": {"type": "FeatureCollection", "features": lines}, "subs": subs, "electric": electric, "pipes": {"type": "FeatureCollection", "features": pipes}, "gas": gas,
                             "newtown": place("place_newtown.json"), "steam": steam, "users": users, "tunnels": {"type": "FeatureCollection", "features": tunnels},
                             "reservoirs": {"type": "FeatureCollection", "features": reservoirs}, "water": water})
    big = [p for p in plants if p["mw"] >= 20]
    mw = sum(p["mw"] for p in plants)
    return {"plants": len(plants), "big": len(big), "mw": round(mw), "gas_oil_pct": round(100 * sum(p["mw"] for p in plants if p["fuel"] in ("gas", "oil")) / mw, 1),
            "queens_pct": round(100 * sum(p["mw"] for p in plants if p["name"] in ("Ravenswood", "Zeltmann", "Astoria Energy", "Astoria Energy II", "Astoria Generating Station")) / mw),
            "lines": len(lines), "under_pct": round(100 * sum(shape(f["geometry"]).intersection(city).length for f in lines if f["properties"]["under"]) / sum(shape(f["geometry"]).intersection(city).length for f in lines)),
            "subs": len(subs), "pipes": len(pipes), "steam_users": len(users), "steam_year": int(year), "steam_elsewhere": elsewhere, "steam_odd": odd, "reservoirs": sum("Reservoir" in f["properties"]["name"] for f in reservoirs),
            "west_bg": round(sum(f["properties"]["bg"] for f in reservoirs if f["properties"]["west"]))}


# ---------- art ----------
FILM_YEARS = {"Dog Day Afternoon": 1975, "Godzilla": 1998, "Midnight Cowboy": 1969, "My Dinner with André": 1981}      # misprints in the City's list
FILM_NAMES = {"BIG": "Big", "LUV": "Luv", "Downtown 81 / New York Beat Movie": "Downtown 81", "The Late Show with David Letterman": "Late Show with David Letterman", "The Professional": "Léon: The Professional"}
# Places in the City's list too vague to be one spot, or not where filming took place.
FILM_VAGUE = {"Manhattan", "Midtown, Manhattan", "Subway", "The Bronx", "Harlem", "Chelsea", "Forest Hills", "Long Island City", "New York Harbor", "Sunnyside, Queens", "Howard Beach, Queens", "Lower East Side, Manhattan",
              "Chinatown, Manhattan", "West Village, Manhattan", "Little Italy, Manhattan", "Hell's Kitchen, Manhattan", "Greenpoint, Brooklyn", "Bensonhurst, Brooklyn", "New York City Bus, Manhattan", "Subway Car, Brooklyn",
              "Rooftops, Lower Manhattan", "Burned-out blocks in the Bronx", "A South Bronx rooftop, The Bronx", "Williamsburg Tenaments, Brooklyn", "Washington Heights, Harlem, Manhattan", "East Harlem (El Barrio), Manhattan",
              "East 80's, Upper East Side, Manhattan", "Hoboken, New Jersey, View of Manhattan", "358 Chauncy St., Bensonhurst, Brooklyn", "Subway Car, Coney Island, Brooklyn", "E. 60-66th St. and Madison Ave., Upper East Side, Manhattan",
              "Third Ave. from E. 55th to 110th St., Upper East Side to E. Harlem, Manhattan", "Central Park, Manhattan"}
NOT_ART = re.compile(r"plaque|flagstaff|flagpole|tablet|marker|stele|boulder|plinth|artillery|gateposts?|memorial seat|bench|railing|fence|manhole|medallion|planter|pier|granite|cross|urn", re.I)
MUSEUMS = {"Metropolitan Museum of Art": "Metropolitan Museum of Art", "The Cloisters": "The Met Cloisters", "Museum of Modern Art": "Museum of Modern Art", "The Frick Collection": "The Frick Collection", "Neue Galerie": "Neue Galerie",
           "Solomon R. Guggenheim Museum": "Guggenheim Museum", "Whitney Museum of American Art": "Whitney Museum of American Art", "Hispanic Society of America": "Hispanic Society"}
STATIONS = {"14 St-6 Av and 14 St-7 Av": "14 St", "14 St-8 Av": "14 St", "Fulton Center": "Fulton St", "Broadway-Lafayette St / Bleecker St": "Bleecker St", "E 105 St": "East 105 St", "Lexington Av/53rd St": "Lexington Av/53 St",
            "Whitehall St": "Whitehall St-South Ferry", "Woodside-61 St": "61 St-Woodside", "Botantic Garden/Franklin Av": "Franklin Av-Medgar Evers College", "40 St": "40 St-Lowery St", "Chambers St/Park Pl": "Park Place",
            "Central Park North (110 St)": "110 St-Malcolm X Plaza", "Brooklyn Bridge-City Hall/Chambers St": "Brooklyn Bridge-City Hall", "Christopher St-Sheridan Sq": "Christopher St-Stonewall",
            "Jamaica Ctr-Parsons/Archer": "Jamaica Center-Parsons/Archer", "Newkirk Av": "Newkirk Plaza", "Grand Central Madison": "Grand Central"}      # the art list's name for a station: today's name
ACCENTS = {"Marâ€™a Berrâ€™o": "María Berrío", "sueÃƒÂ±o": "sueño", "Bâez": "Báez", "Sâ€¡nchez": "Sánchez", "RaÅ“l Colâ€”n": "Raúl Colón", "Muâ€“oz": "Muñoz", "Tufiâ€“o": "Tufiño"}      # damaged in the MTA's file


def art():
    """Places where famous pictures and films were made, art stands in public, and artists lived and worked."""
    city = shapely.union_all([shapely.make_valid(shape(f["geometry"])) for f in load("boroughs_water.geojson")["features"]])
    shapely.prepare(city)
    pt = lambda x, y: [round(float(x), 5), round(float(y), 5)]
    out = {k: [] for k in ("film", "outdoor", "transit", "picture", "haunt", "museum")}
    # The hand-picked list: every address in it was checked against the page it links to.
    found = json.loads((CACHE / "art_places.json").read_text())
    for r in csv.DictReader((ROOT / "scripts/art_places.csv").open(encoding="utf-8"), delimiter="|", quoting=csv.QUOTE_NONE):
        ll = found[r["at"]]["ll"] if r["at"] in found else reversed(r["at"].split(","))
        year = r["year"].replace("-", "–") if r["year"][:1].isdigit() else r["year"]
        out[r["kind"]].append({"name": r["name"], "by": r["by"], "year": year, "text": r["text"], "url": "https://en.wikipedia.org/wiki/" + r["wiki"], "ll": pt(*ll)})
    # Films: a spreadsheet saved as XML. Blank cells are skipped, and the next one says which column it is in.
    S, rows = "{urn:schemas-microsoft-com:office:spreadsheet}", []
    for row in next(ElementTree.parse(CACHE / "film_locations.xml").getroot().iter(S + "Worksheet")).iter(S + "Row"):
        cells, i = {}, 0
        for c in row.iter(S + "Cell"):
            i = int(c.get(S + "Index", i + 1))
            cells[i] = " ".join("".join(c.itertext()).split())
        rows.append(cells)
    head, vague, seen = rows[1], 0, set()
    for r in ({head[i]: v for i, v in r.items() if i in head} for r in rows[2:]):
        at = ", ".join(x.strip(" ,") for x in r.get("Location Display Text", "").split("<br>"))
        if not r.get("Film") or not num(r.get("LATITUDE")):
            continue
        ll, name = pt(r["LONGITUDE"], r["LATITUDE"]), FILM_NAMES.get(r["Film"], r["Film"])
        if at in FILM_VAGUE or not city.contains(shapely.Point(ll)):
            vague += 1
            continue
        if (name, at) in seen:
            continue
        seen.add((name, at))
        at = at.replace("Bellmore", "Belmore").replace("Prospect Park South and 16th", "Prospect Park West and 16th")
        year = str(FILM_YEARS.get(name, r["Year"])).replace(" ", "").replace("-Today", "-").replace("-today", "-").replace("-?", "-2015").replace("-", "–")
        out["film"].append({"name": name.replace("'", "’"), "by": r.get("Director/Filmmaker Name", "") if r.get("Media") == "Film" else "TV series", "year": year, "text": at, "ll": ll, "city": 1})
    # Outdoor art the City owns. Plaques, flagpoles, and markers are left out.
    clean = lambda v: "" if v in (None, "NULL") else " ".join(v.split())
    markers = 0
    for r in load("art_outdoor.json"):
        if NOT_ART.search(re.sub(r",.*", "", r["artwork_type1"])) or not num(r["latitude"]):
            markers += 1
            continue
        who = " and ".join(filter(None, (" ".join(filter(None, (clean(r[f"{n}_artist_{p}"]) for p in ("first", "middle", "last")))) for n in ("primary", "secondary"))))
        ll = pt(r["longitude"].strip(", "), r["latitude"].strip(", "))
        if city.contains(shapely.Point(ll)):
            out["outdoor"].append({"name": clean(r["title"]), "by": who, "year": clean(r["date_dedicated"]) or clean(r["date_created"]), "text": r["artwork_type1"].split(",")[0] + (f", {clean(r['location_name'])}" if clean(r["location_name"]) else ""), "ll": ll})
    # Station art: one mark for each station, with all its works.
    key = lambda n: re.sub(r"[^a-z0-9]", "", re.sub(r"\b(st|sts|street|av|avs|avenue|station|terminal)\b", "", n.lower().replace("byrant", "bryant").replace("pk", "park")))
    subway = defaultdict(list)
    for x in load("stations.json"):
        subway[key(x["stop_name"])].append((set(x["daytime_routes"].split()), pt(x["gtfs_longitude"], x["gtfs_latitude"]), x["complex_id"]))
    rail = {key(x["station_name"]): pt(x["longitude"], x["latitude"]) for x in load("rail_stations.json")}
    def fix(v):
        for bad, good in ACCENTS.items():
            v = v.replace(bad, good)
        return " ".join(v.split())
    stops, lost = {}, []
    for r in load("art_transit.json"):
        name, lines, ll, k = r["station_name"], set(re.findall(r"[A-Z0-9]+", r.get("line") or "")), None, None
        name = STATIONS.get(name, name) if name != "23 St" or lines != {"6"} else "23 St-Baruch College"
        if name.startswith("Jackson Hts-Roosevelt"):
            name = "Jackson Hts-Roosevelt Av"
        if name == "42 St-Byrant Pk":
            name = "42 St-Bryant Pk"
        if r["agency"] in ("NYCT", "SIR"):
            hits = sorted(((len(lines & a), ll, c) for a, ll, c in subway.get(key(name), [])), key=lambda h: -h[0])
            if hits and (hits[0][0] or len(hits) == 1):
                ll, k = hits[0][1], hits[0][2]
        else:
            ll = rail.get(key(name))
            k = r["agency"] + name
        if not ll:
            lost.append((r["agency"], name, r.get("line")))
        elif city.contains(shapely.Point(ll)):
            st = stops.setdefault(k, {"name": name, "lines": set(), "ll": ll, "rail": r["agency"] not in ("NYCT", "SIR"), "works": []})
            st["lines"] |= lines
            link = (r.get("art_image_link") or {}).get("url", "")
            st["works"].append({"name": fix(r["art_title"]), "by": fix(r["artist"]), "year": r["art_date"][:4], **({"url": link} if link.startswith("https://") else {})})
    for st in stops.values():
        st["works"].sort(key=lambda w: w["year"], reverse=True)
        lines = [] if st["rail"] else sorted(st["lines"])
        out["transit"].append({**{k: v for k, v in st.items() if k not in ("rail", "lines")}, "text": f"{', '.join(lines)} train{'s' if len(lines) > 1 else ''}" if lines else "Commuter rail"})
    # Well-known works in museums, most-written-about first.
    halls = {}
    for b in load("masterpieces.json")["results"]["bindings"]:
        v = {k: x["value"] for k, x in b.items()}
        if v["placeLabel"] in MUSEUMS and not re.fullmatch(r"Q\d+", v["wLabel"]):
            x, y = re.findall(r"[-\d.]+", v["ll"])
            h = halls.setdefault(v["placeLabel"], {"name": MUSEUMS[v["placeLabel"]], "ll": pt(x, y), "w": {}})
            by = v.get("creatorLabel", "")
            h["w"].setdefault(v["w"], {"name": v["wLabel"], "by": "" if by.startswith("http") else {"Q155626": "John Singer Sargent"}.get(by, by), "links": int(v["links"])})
    for h in halls.values():
        w = sorted(h.pop("w").values(), key=lambda w: -w["links"])
        out["museum"].append({**h, "works": [{"name": x["name"], "by": x["by"]} for x in w[:10]]})
    write("art.json", out)
    if lost:
        print("  not placed:", lost)
    films = Counter(f["name"] for f in out["film"])
    manhattan = next(shapely.make_valid(shape(f["geometry"])) for f in load("boroughs_water.geojson")["features"] if f["properties"]["BoroName"] == "Manhattan")
    pct = lambda xs: round(100 * sum(manhattan.contains(shapely.Point(x["ll"])) for x in xs) / len(xs))
    return {**{k: len(v) for k, v in out.items()}, "films": len(films), "film_manhattan_pct": pct([f for f in out["film"] if f.get("city")]), "outdoor_manhattan_pct": pct(out["outdoor"]), "transit_manhattan_pct": pct(out["transit"]),
            "transit_works": sum(len(s["works"]) for s in out["transit"]), "film_vague": vague, "markers": markers, "top_films": films.most_common(4)}


# ---------- pollution ----------
def arc_grid(z, folder):
    """Read one float grid in the ArcInfo binary format (the folder of .adf files ESRI wrote for years) from an open zip.
    Rows run north to south. Returns the values, with NaN where there is none, and the upper left corner and cell size."""
    import struct
    rd = lambda n: z.read(f"{folder}/{n}")
    hdr = rd("hdr.adf")
    kind, = struct.unpack(">i", hdr[16:20])
    assert kind == 2, f"{folder} holds whole numbers, not measurements"
    cx, cy = struct.unpack(">dd", hdr[256:272])
    per_row, per_col, bx = struct.unpack(">iii", hdr[288:300])
    by, = struct.unpack(">i", hdr[304:308])
    llx, lly, urx, ury = struct.unpack(">dddd", rd("dblbnd.adf"))
    idx, data = rd("w001001x.adf"), rd("w001001.adf")
    out = np.full((per_col * by, per_row * bx), np.nan, "f4")
    for b in range((len(idx) - 100) // 8):
        off, size = struct.unpack(">ii", idx[100 + 8 * b:108 + 8 * b])
        if not size:
            continue                                 # an empty block: all of it lies outside the city
        assert size * 2 >= bx * by * 4, "a compressed block, which float grids never use"
        r, c = divmod(b, per_row)
        out[r * by:(r + 1) * by, c * bx:(c + 1) * bx] = np.frombuffer(data[off * 2 + 2:off * 2 + 2 + bx * by * 4], ">f4").reshape(by, bx)
    out = out[:round((ury - lly) / cy), :round((urx - llx) / cx)]
    out[out < -1e30] = np.nan
    return out, (llx, ury, cx, cy)


SITE_PROGRAM = {"HW": "State Superfund", "BCP": "Brownfield Cleanup Program", "VCP": "Voluntary Cleanup Program", "ERP": "Environmental Restoration Program",
                "RCRA": "Hazardous waste facility", "SP": "Petroleum spill cleanup"}
# The State's classes, gathered into what they mean for a neighbor. The first is the State Superfund's "significant threat".
SITE_STATUS = {"02": 0, "A": 1, "03": 1, "P": 2, "PR": 2, "04": 3, "C": 3, "N": 4}
WATER_USE = {"sa": 0, "sb": 0, "a": 0, "b": 0, "sc": 1, "i": 1, "c": 1, "sd": 2}   # swimming; fishing and boating; fish survival only


def pollution():
    """Air quality from the City's air survey, contaminated land from the State's cleanup sites, water quality and sewer overflows,
    and federal Superfund sites."""
    from pyproj import Transformer
    geoms, _ = tracts()
    land = shapely.union_all(shapely.buffer(geoms, 0))
    city = shapely.union_all([shapely.make_valid(shape(f["geometry"])) for f in load("boroughs_water.geojson")["features"]])   # the city line, out into the water
    near = shapely.buffer(land, 600 / KX)
    shapely.prepare(near)

    # air: the latest year of the survey, December 2023 to December 2024
    z = zipfile.ZipFile(CACHE / "nyccas.zip")
    pm, (x0, y0, cx, cy) = arc_grid(z, "aa16_pm300m")
    no2, corner = arc_grid(z, "aa16_no2300m")
    assert corner == (x0, y0, cx, cy) and pm.shape == no2.shape
    h_, w_ = pm.shape
    # The grid is square in the State's Long Island plane, in feet. Over one city, a second-order fit from row and column to
    # longitude and latitude is within a metre or two, so the page can draw each cell from its row and column alone.
    to_ll = Transformer.from_crs(2263, 4326, always_xy=True)
    cc, rr = np.meshgrid(np.linspace(0, w_, 12), np.linspace(0, h_, 12))
    lon, lat = to_ll.transform(x0 + cc.ravel() * cx, y0 - rr.ravel() * cy)
    c_, r_ = cc.ravel() / w_, rr.ravel() / h_                 # scaled, so the squared terms stay well conditioned
    A = np.column_stack([np.ones(cc.size), c_, r_, c_ * c_, c_ * r_, r_ * r_])
    fx, fy = np.linalg.lstsq(A, lon, rcond=None)[0], np.linalg.lstsq(A, lat, rcond=None)[0]
    err = np.hypot((A @ fx - lon) * KX, (A @ fy - lat) * KY).max()
    assert err < 3, err
    have = ~np.isnan(pm) & ~np.isnan(no2)
    # every year of the survey, as the median over the same cells, so the trend compares like with like
    folder = lambda y, k: next(f"{p}aa{y}_{k}300m" for p in ("", "AnnAvg_1_15_300m/") if f"{p}aa{y}_{k}300m/hdr.adf" in z.namelist())
    years = sorted(int(n.split("_")[0][2:]) for n in {x.split("/")[-2] for x in z.namelist() if x.endswith("pm300m/hdr.adf")})
    trend = {k: [round(float(np.nanmedian(np.where(have, arc_grid(z, folder(y, k))[0], np.nan))), 1) for y in years] for k in ("pm", "no2")}
    assert years == list(range(1, len(years) + 1)) and years[-1] == 16, years
    air = {"years": [2009 + y - 1 for y in years], "trend": trend, "w": w_, "h": h_, "fx": [round(float(v), 8) for v in fx], "fy": [round(float(v), 8) for v in fy],
           "pm": [round(float(v), 1) if ok else None for v, ok in zip(pm.ravel(), have.ravel())],
           "no2": [round(float(v), 1) if ok else None for v, ok in zip(no2.ravel(), have.ravel())]}

    # contaminated land: one entry per site, from rows that repeat for each part of the work
    by = defaultdict(list)
    for r in load("remediation.json"):
        by[r["program_number"]].append(r)
    sites = []
    for no, rs in by.items():
        r = rs[0]
        if not r.get("latitude") or r.get("siteclass") not in SITE_STATUS:
            continue
        ll = [round(num(r["longitude"]), 5), round(num(r["latitude"]), 5)]
        if not near.contains(shapely.Point(ll)):
            continue                                 # a few are placed far outside the county they name
        site = {"name": school_name(" ".join(r["program_facility_name"].split())), "prog": r["program_type"], "st": SITE_STATUS[r["siteclass"]], "id": no, "ll": ll}
        if r.get("address1"):
            site["at"] = school_name(" ".join(r["address1"].split()))
        sites.append(site)
    sites.sort(key=lambda x: (x["st"], x["name"]))

    # water: what each waterbody is meant to be fit for, and whether the State found it falls short
    waters = []
    for kind in ("estuaries", "lakes", "streams", "shorelines"):
        for f in load(f"waters_{kind}.geojson")["features"]:
            g, p = shapely.make_valid(shape(f["geometry"])), f["properties"]
            cls = (p.get("CLASS") or "").lower().strip("()t ")
            if g.is_empty or not near.intersects(g) or cls not in WATER_USE:
                continue
            g = g.intersection(city)                     # the city's share of waters it borders
            if g.is_empty or ("Polygon" in g.geom_type and g.area * KX * KY < 20_000):
                continue
            g = shapely.simplify(g, 15 / KX)
            props = {"name": " ".join(p["WATERBODY"].split()), "cls": cls.upper(), "use": WATER_USE[cls], "impaired": int(p["WATERBODY_CATEGORY"] == "Impaired"),
                     "kind": kind[0], "url": p.get("FACTSHEET")}
            waters.append({"type": "Feature", "id": len(waters), "properties": props, "geometry": geo(g)})
    outfalls = [{"id": r["unitid"], "into": " ".join(r["receiving_"].split()).title().replace("(Class I)", "").strip(), "ll": [round(num(r["longitude"]), 5), round(num(r["latitude"]), 5)]}
                for r in load("cso_outfalls.json") if r.get("latitude")]

    # federal Superfund sites (the National Priorities List), with their boundaries
    npl = defaultdict(list)
    for f in load("superfund.geojson")["features"]:
        g = shapely.make_valid(shape(f["geometry"]))
        if f["geometry"] and near.intersects(g):
            npl[f["properties"]["EPA_ID"]].append((f["properties"], g))
    superfund = []
    for eid, parts in npl.items():
        p, g = parts[0][0], shapely.union_all([x[1] for x in parts])
        if not g.intersects(land):
            g = g.intersection(near)                 # a river site that reaches the city: keep only the city's stretch
            if g.area * KX * KY < 1e6:
                continue                             # a plume next door, on Long Island, that stops short of the city line
        if g.geom_type == "Point" or g.area * KX * KY < 2000:
            g = shapely.buffer(g.centroid, 60 / KX)     # a site the EPA records only as a point
        listed = p["NPL_STATUS_CODE"] != "D"
        superfund.append({"type": "Feature", "id": len(superfund), "properties": {"name": school_name(p["SITE_NAME"]).replace("Co., Inc.", "Company").replace("Pcbs", "PCBs"), "listed": int(listed),
                          "url": p.get("URL_ALIAS_TXT"), "at": [round(c, 5) for c in shapely.point_on_surface(g).coords[0]]}, "geometry": geo(shapely.simplify(g, 4 / KX))})
    superfund.sort(key=lambda f: -f["properties"]["listed"])
    for i, f in enumerate(superfund):
        f["id"] = i
    assert sum(f["properties"]["listed"] for f in superfund) >= 4, [f["properties"]["name"] for f in superfund]

    write("pollution.json", {"air": air, "sites": sites, "waters": {"type": "FeatureCollection", "features": waters}, "outfalls": outfalls,
                             "superfund": {"type": "FeatureCollection", "features": superfund}})
    v = lambda a: np.array([x for x in a if x is not None])
    P, N = v(air["pm"]), v(air["no2"])
    st = Counter(x["st"] for x in sites)
    return {"pm_median": round(float(np.median(P)), 1), "pm_range": [round(float(P.min()), 1), round(float(P.max()), 1)], "pm_p90": round(float(np.percentile(P, 90)), 1),
            "no2_median": round(float(np.median(N)), 1), "no2_range": [round(float(N.min()), 1), round(float(N.max()), 1)], "no2_p90": round(float(np.percentile(N, 90)), 1),
            "pm_first": trend["pm"][0], "no2_first": trend["no2"][0], "first": 2009, "last": 2008 + years[-1],
            "cells": int(len(P)), "fit_m": round(float(err), 1), "sites": len(sites), "by_status": [st[i] for i in range(5)], "outfalls": len(outfalls),
            "waters": len(waters), "impaired": sum(f["properties"]["impaired"] for f in waters), "swim": sum(f["properties"]["use"] == 0 for f in waters),
            "superfund": [f["properties"]["name"] for f in superfund if f["properties"]["listed"]], "deleted": [f["properties"]["name"] for f in superfund if not f["properties"]["listed"]]}


# ---------- police and fire ----------
HOSPITAL_NAMES = {             # the State's register abbreviates; these are the names on the buildings
    "Montefiore Med Center - Jack D Weiler Hosp of A Einstein College Div": "Montefiore Einstein, Weiler Hospital",
    "Montefiore Medical Center - Henry & Lucy Moses Div": "Montefiore Medical Center, Moses Campus",
    "Montefiore Medical Center - Montefiore Westchester Square": "Montefiore Westchester Square",
    "Montefiore Medical Center-Wakefield Hospital": "Montefiore Wakefield Hospital",
    "Staten Island University Hosp-North": "Staten Island University Hospital, North",
    "Staten Island University Hospital Prince's Bay": "Staten Island University Hospital, South",
    "St Johns Episcopal Hospital So Shore": "St. John’s Episcopal Hospital",
    "Mount Sinai Hospital - Mount Sinai Hospital of Queens": "Mount Sinai Queens",
    "New York-Presbyterian Hospital - Allen Hospital": "NewYork-Presbyterian Allen Hospital",
    "New York-Presbyterian Hospital - Columbia Presbyterian Center": "NewYork-Presbyterian Columbia",
    "New York-Presbyterian Hospital - New York Weill Cornell Center": "NewYork-Presbyterian Weill Cornell",
    "New York-Presbyterian/Lower Manhattan Hospital": "NewYork-Presbyterian Lower Manhattan",
    "NewYork-Presbyterian/Queens": "NewYork-Presbyterian Queens",
    "NYU Langone Hospitals": "NYU Langone, Tisch Hospital",
    "NYU Langone Hospital - Joseph S. and Diane H. Steinberg Ambulatory Care Center": "NYU Langone Cobble Hill",
    "Memorial Hospital for Cancer and Allied Diseases": "Memorial Sloan Kettering",
    "Maimonides Health Bay Ridge Emergency Department": "Maimonides Bay Ridge Emergency Department",
    "Brooklyn Hospital Center - Downtown Campus": "The Brooklyn Hospital Center",
    "Calvary Hospital Inc": "Calvary Hospital",
    "Montefiore Einstein Children's Center for Mental Health of the Children's Hospital at Montefiore Einstein": "Montefiore Einstein Children’s Center for Mental Health",
    "Mount Sinai - Behavioral Health Center": "Mount Sinai Behavioral Health Center",
}
STROKE = ["Comprehensive Stroke Center", "Thrombectomy Capable Stroke Center", "Primary Stroke Center"]   # most capable first


UNITS = ["Engine", "Ladder", "Rescue", "Squad", "Battalion", "Marine", "Hazmat", "Division"]


def ordinal(n):
    return f"{n}{'th' if 10 <= n % 100 <= 20 else {1: 'st', 2: 'nd', 3: 'rd'}.get(n % 10, 'th')}"


SERVICES = ("fire", "ems", "police")


def median_from(counts):
    """Median of a histogram {value: count}."""
    total, run = sum(counts.values()), 0
    for v in sorted(counts):
        run += counts[v]
        if run >= total / 2:
            return v
    return None


def safety():
    """Police stations, firehouses, and ambulance stations; the precinct and first-due fire companies for every spot;
    and how long firefighters, ambulances, and police took to arrive, by precinct and time of day."""
    stations, park = [], None
    for r in load("safety_stations.json"):
        up, kind = " ".join(r["facname"].upper().split()), r["factype"]
        if not r.get("latitude") or "FUTURE" in up:
            continue
        ll = [round(num(r["longitude"]), 5), round(num(r["latitude"]), 5)]
        at = address(r["address"]) if r.get("address") else ""
        if kind == "POLICE STATION":
            if up == "CENTRAL PARK":
                park = ll                                # the one station house with no street address
            continue                                     # the facilities list misses some station houses: the NYPD's own list is used below
        elif kind == "FIREHOUSE":
            units = [(u, int(n)) for u in UNITS for n in re.findall(rf"\b{u.upper()}\s*(\d+)", up)]
            stations.append({"k": "fire", "name": " · ".join(f"{u} {n}" for u, n in units) or school_name(up), "units": [f"{u[0]}{n}" for u, n in units], "at": at, "ll": ll})
        elif "EMS" in up and r.get("opname") in ("NYC Fire Department", "NYC Health and Hospitals Corporation"):
            m = re.search(r"EMS(?: STATION| ST\.?)?\s*(\d+)", up)
            if m:                                        # numbered stations only, not offices and training campuses
                stations.append({"k": "ems", "name": f"EMS Station {m[1]}", "at": at, "ll": ll})
    for r in load("precinct_places.json"):
        ll = r["ll"] or (park if r["p"] == 22 else None)
        assert ll, r
        stations.append({"k": "police", "name": r["name"], "p": r["p"], "at": r["at"], "phone": r["phone"], "slug": r["slug"], "ll": [round(ll[0], 5), round(ll[1], 5)]})
    # hospitals: the State's register, with what each is certified to do
    serv = defaultdict(set)
    beds = Counter()
    for r in load("hospital_services.json"):
        if r["attribute_type"] == "Bed":
            if r["attribute_value"] != "RHCF":           # nursing home beds in a hospital building are not hospital beds
                beds[r["fac_id"]] += int(num(r["measure_value"]) or 0)
        else:
            serv[r["fac_id"]].add(r["attribute_value"])
    seen = set()
    for r in load("hospitals.json"):
        if r["fac_id"] in seen:
            continue
        seen.add(r["fac_id"])
        sv, name = serv[r["fac_id"]], " ".join(r["facility_name"].split())
        if not beds[r["fac_id"]] and "Emergency Department" not in sv and r["description"] == "Hospital":
            continue                                     # still on the register, but no longer has beds or an emergency room
        at = re.sub(r"\bE\b", "East", school_name(" ".join(r["address1"].split()))).replace(" Blvd", " Boulevard")
        h = {"k": "hosp", "name": HOSPITAL_NAMES.get(name, name), "at": at, "ll": [round(num(r["longitude"]), 5), round(num(r["latitude"]), 5)]}
        if r.get("fac_phone"):
            h["phone"] = re.sub(r"^(\d{3})(\d{3})(\d{4})$", r"\1-\2-\3", r["fac_phone"])
        if "Emergency Department" in sv:
            h["ed"] = 1
        if r["description"] != "Hospital":
            h["standalone"] = 1                          # an emergency room away from its hospital
        stroke = next((i for i, x in enumerate(STROKE) if x in sv), None)
        if stroke is not None:
            h["stroke"] = stroke
        if "Comprehensive Psychiatric Emergency Program" in sv:
            h["psych"] = 1
        if r.get("ownership_type") == "Municipality":
            h["public"] = 1                              # NYC Health + Hospitals
        if beds[r["fac_id"]]:
            h["beds"] = beds[r["fac_id"]]
        stations.append(h)
    names = Counter(s["name"] for s in stations if s["k"] == "hosp")
    for h in stations:
        if h["k"] == "hosp" and names[h["name"]] > 1:
            h["name"] += f", {h['at']}"                  # one name, two campuses
    stations = sorted({(s["k"], s["name"]): s for s in stations}.values(), key=lambda s: (s["k"], s.get("p") or 0, s["name"]))

    def areas(name, key):
        F = load(name)["features"]
        return F, coverage(shapely.make_valid(np.array([shape(f["geometry"]) for f in F])), 8)

    # precincts, with their station and response times
    PF, PG = areas("precincts.geojson", "precinct")
    times = {k: defaultdict(Counter) for k in SERVICES}                       # by precinct and hour: how many calls took each number of seconds
    for kind in ("fire", "ems"):
        for r in rows(f"{kind}_times.csv"):
            if r["policeprecinct"] and r["incident_response_seconds_qy"]:
                times[kind][int(r["policeprecinct"]), int(r["hour"])][int(float(r["incident_response_seconds_qy"]))] += int(r["n"])
    known, calls, no_time = {int(float(f["properties"]["precinct"])) for f in PF}, {}, 0
    for name in ("police_times_old.csv", "police_times_new.csv"):
        calls |= {r["cad_evnt_id"]: r for r in rows(name)}                    # a call can be listed more than once
    for r in calls.values():
        # Sensors that hear gunshots, and officers asking for help, are not people calling 911.
        if not r["nypd_pct_cd"].isdigit() or int(r["nypd_pct_cd"]) not in known or "SHOT SPOTTER" in r["typ_desc"] or "ASSIST POLICE" in r["typ_desc"]:
            continue
        if not r["arrivd_ts"]:
            no_time += 1
            continue
        start = dt.datetime.fromisoformat(r["add_ts"])
        took = int((dt.datetime.fromisoformat(r["arrivd_ts"]) - start).total_seconds())
        if took >= 10:                                                       # less means officers were already there
            times["police"][int(r["nypd_pct_cd"]), start.hour][took] += 1
    added = lambda kind, p=None, part=None: sum((c for (q, h), c in times[kind].items() if p in (None, q) and part in (None, h // 6)), Counter())
    police = {s["p"]: i for i, s in enumerate(stations) if s["k"] == "police" and s.get("p")}
    precincts = []
    for f, g in zip(PF, PG):
        n = int(float(f["properties"]["precinct"]))
        p = shapely.point_on_surface(g)
        props = {"n": n, "at": [round(p.x, 5), round(p.y, 5)]}
        if n in police:
            props["st"] = police[n]
        for kind in SERVICES:
            for part in (None, 0, 1, 2, 3):              # the whole day, then six hours at a time from midnight
                c = added(kind, n, part)
                if sum(c.values()) >= 30:                # too few calls for a steady figure otherwise
                    end = "" if part is None else str(part)
                    props[kind + end], props[f"{kind}_n{end}"] = median_from(c), sum(c.values())
        precincts.append({"type": "Feature", "id": n, "properties": props, "geometry": geo(g)})
    missing = [f["id"] for f in precincts if "st" not in f["properties"]]
    assert not missing, missing

    # Fire company areas. The City divides its land once among engine, ladder, and squad companies: each area belongs to one.
    house = {u: i for i, s in enumerate(stations) if s["k"] == "fire" for u in s["units"]}
    CF, CG = areas("fire_companies.geojson", "fire_co_num")
    companies = []
    for f, g in zip(CF, CG):
        t, n = f["properties"]["fire_co_type"], int(float(f["properties"]["fire_co_num"]))
        t = {"Q": "S"}.get(t, t)                         # Q in the City's file is a squad
        props = {"t": t, "n": n} | ({"st": house[f"{t}{n}"]} if f"{t}{n}" in house else {})
        companies.append({"type": "Feature", "id": len(companies), "properties": props, "geometry": geo(shapely.simplify(g, 4 / KX))})
    unhoused = [f"{f['properties']['t']}{f['properties']['n']}" for f in companies if "st" not in f["properties"]]
    assert not unhoused, unhoused
    write("safety.json", {"stations": stations, "precincts": {"type": "FeatureCollection", "features": precincts},
                          "companies": {"type": "FeatureCollection", "features": companies}})

    city = {k: median_from(added(k)) for k in SERVICES}
    hours = {k: [median_from(sum((c for (_, h), c in times[k].items() if h == hour), Counter())) for hour in range(24)] for k in SERVICES}
    rank = lambda k: sorted((f["properties"][k], f["id"]) for f in precincts if k in f["properties"])
    return {"hospitals": sum(s["k"] == "hosp" for s in stations), "er": sum(s["k"] == "hosp" and "ed" in s for s in stations),
            "police": sum(s["k"] == "police" for s in stations), "fire": sum(s["k"] == "fire" for s in stations), "ems": sum(s["k"] == "ems" for s in stations),
            "precincts": len(precincts), "companies": len(companies), "no_station": missing,
            "hours": hours, "parts": {k: [median_from(added(k, None, part)) for part in range(4)] for k in SERVICES}, "no_time_pct": round(100 * no_time / (no_time + sum(added("police").values()))),
            **{f"{k}_median": city[k] for k in SERVICES}, **{f"{k}_calls": sum(added(k).values()) for k in SERVICES}, **{f"{k}_range": [rank(k)[0], rank(k)[-1]] for k in SERVICES}, "from": "2025-10-01", "to": "2026-09-30"}


# ---------- elections ----------
# office, election day, and the earlier race for the same office it is compared with (same two parties at the top)
RACES = {"gov26": ("Governor", "2026-11-03", "gov22"), "mayor25": ("Mayor", "2025-11-04", None), "pres24": ("President", "2024-11-05", "pres20"),
         "gov22": ("Governor", "2022-11-08", None), "mayor21": ("Mayor", "2021-11-02", None), "pres20": ("President", "2020-11-03", None)}
RACES |= {f"prop25_{i}": (f"Proposal {i}", "2025-11-04", None) for i in range(1, 7)}     # ballot proposals: Yes or No
RACES |= {f"prop26_{i}": (f"Proposal {i}", "2026-11-03", None) for i in range(1, 6)}
COUNTY_BORO = {"New York": "Manhattan", "Bronx": "Bronx", "Kings": "Brooklyn", "Queens": "Queens", "Richmond": "Staten Island"}
BALLOTS = {"Public Counter", "Absentee / Military", "Affidavit", "Federal", "Manually Counted Emergency", "Special Presidential"}
KEEP_PCT = 2       # candidates with less of the citywide vote are grouped as "others", with write-ins


def ed_results(key):
    """Ballots and votes on each party line, by election district (assembly district x 1000 + district).
    Districts the Board folded into a neighbor have no votes of their own, so they are returned as a map to that neighbor."""
    out, into, county = defaultdict(Counter), {}, {}
    with open(CACHE / f"votes_{key}.csv", encoding="utf-8-sig", newline="") as f:
        for r in csv.reader(f):
            ad, ed, cty, status, _, _, _, _, _, unit, tally = r[11:22]
            k, n = int(ad) * 1000 + int(ed), int(tally.replace(",", "") or 0)
            if status != "IN-PLAY":
                m = re.match(r"COMBINED INTO (\d+)/(\d+)", status)
                assert m and n == 0, (key, status, n)
                into[k] = int(m[2]) * 1000 + int(m[1])
                continue
            out[k][unit] += n
            county[k] = COUNTY_BORO[cty]
    return out, into, county


def ed_shapes(version):
    """Election district outlines from one City Planning release, in lon/lat."""
    import shapefile
    from pyproj import CRS, Transformer
    with zipfile.ZipFile(CACHE / f"nyed_{version}.zip") as zf:
        part = {n.rsplit(".", 1)[1].lower(): io.BytesIO(zf.read(n)) for n in zf.namelist() if n.rsplit(".", 1)[1].lower() in ("shp", "dbf", "shx", "prj")}
    to = Transformer.from_crs(CRS.from_wkt(part["prj"].read().decode()), 4326, always_xy=True)
    keys, geoms = [], []
    for s in shapefile.Reader(shp=part["shp"], dbf=part["dbf"], shx=part["shx"]).iterShapeRecords():
        keys.append(int(s.record["ElectDist"]))
        geoms.append(shapely.transform(shape(s.shape.__geo_interface__), lambda c: np.column_stack(to.transform(c[:, 0], c[:, 1]))))
    return keys, shapely.make_valid(np.array(geoms))


def candidate(unit):
    """'Kamala D. Harris / Tim Walz (Working Families)' -> ('Kamala D. Harris', 'Working Families')"""
    if unit in ("Yes", "No"):
        return unit, unit
    m = re.match(r"(.+?)(?: / .+?)? \((.+)\)$", unit)
    return (m[1], m[2]) if m else (None, None)


def packed(g):
    """A polygon as rings of whole 1e-5 degree steps (about a metre), each point stored as its step from the last.
    About a third the size of GeoJSON. js/layers/votes.js unpacks it."""
    out = []
    for poly in shapely.get_parts(shapely.force_2d(g)):
        if poly.geom_type != "Polygon" or poly.is_empty:
            continue
        rings = []
        for ring in [poly.exterior, *poly.interiors]:
            q = np.round(np.asarray(ring.coords) * 1e5).astype(np.int64)
            q = q[np.r_[True, np.any(np.diff(q, axis=0) != 0, axis=1)]]          # drop repeats made by rounding
            if len(q) >= 4:
                rings.append(np.r_[q[:1], np.diff(q, axis=0)].ravel().tolist())
        if rings:
            out.append(rings)
    return out


def votes():
    """Each race: a file of election districts with votes per candidate, and an index with the citywide results."""
    H = np.array([(num(r["longitude"]), num(r["latitude"]), num(r["unitsres"])) for r in rows("lot_homes.csv") if r["latitude"]])
    (OUT / "votes").mkdir(exist_ok=True)
    races, kept = [], {}
    for key, (office, day, before) in RACES.items():
        res, into, county = ed_results(key)
        _, path, maps = next(e for e in ELECTIONS if e[0] == key)
        # candidates, their lines, and who is kept by name
        lines = defaultdict(Counter)
        for c in res.values():
            for unit, n in c.items():
                who, line = candidate(unit)
                if who:
                    lines[who][line] += n
        total = sum(sum(c[u] for u in c if u not in BALLOTS) for c in res.values())        # every vote for the office, write-ins included
        names = sorted([w for w in lines if 100 * sum(lines[w].values()) / total >= KEEP_PCT], key=lambda w: -sum(lines[w].values()))
        if key.startswith("prop"):
            names = ["Yes", "No"]
        party = {w: lines[w].most_common(1)[0][0] for w in names}
        # outlines: fold districts into the ones that counted their votes
        keys, geoms = ed_shapes(maps)
        groups = defaultdict(list)
        for k, g in zip(keys, geoms):
            host = k
            while host in into:
                host = into[host]
            groups[host].append(g)
        eds = sorted(groups)
        merged = shapely.make_valid(np.array([shapely.union_all(groups[k]) for k in eds]))
        simple = coverage(merged, 5)
        lost = sum(sum(c[u] for u in c if u not in BALLOTS) for k, c in res.items() if k not in groups)
        assert lost / total < 0.01, (key, lost / total)
        V = np.zeros((len(eds), len(names) + 1)); B = np.zeros(len(eds))
        for i, k in enumerate(eds):
            for unit, n in res.get(k, {}).items():
                if unit in BALLOTS:
                    B[i] += n
                    continue
                who, _ = candidate(unit)
                V[i, names.index(who) if who in names else len(names)] += n
        kept[key] = (eds, merged, V, names)
        line_votes = {w: [[l, n] for l, n in lines[w].most_common()] for w in names}
        boro = defaultdict(lambda: np.zeros(len(names) + 1))
        for i, k in enumerate(eds):
            boro[county.get(k, "")] += V[i]
        races.append({"id": key, "office": office, "kind": "question" if key.startswith("prop") else "office", "day": day, "before": before, "maps": maps,
                      "names": names, "party": [party[w] for w in names], "lines": line_votes,
                      "city": [int(x) for x in V.sum(0)], "boros": {b: [int(x) for x in boro[b]] for b in COUNTY_BORO.values()}, "ballots": int(B.sum()), "lost": int(lost), "eds": len(eds),
                      "src": "https://www.vote.nyc/sites/default/files/pdf/election_results/" + path})
        feats = []
        for i, (k, g) in enumerate(zip(eds, simple)):
            p = {"ad": k // 1000, "ed": k % 1000, "boro": county.get(k, ""), "v": [int(x) for x in V[i]], "b": int(B[i])}
            feats.append({"properties": p, "g": packed(g)})
        kept[key] += (feats,)
    # Shift from the earlier race: spread its votes over the homes in each old district, then add them up in the new districts.
    # The parties' candidates are matched by their main line.
    pt = shapely.points(H[:, :2])
    for r in races:
        if not r["before"]:
            continue
        eds, merged, V, names, feats = kept[r["id"]]
        oe, om, OV, onames, _ = kept[r["before"]]
        here_new, here_old = locate(merged, H[:, 0], H[:, 1]), locate(om, H[:, 0], H[:, 1])
        ok = (here_new >= 0) & (here_old >= 0)
        units_old = np.bincount(here_old[ok], weights=H[ok, 2], minlength=len(oe))
        share = H[ok, 2] / units_old[here_old[ok]]
        OVn = np.zeros((len(eds), OV.shape[1]))
        np.add.at(OVn, here_new[ok], OV[here_old[ok]] * share[:, None])
        # old districts with no homes (parks, airports) go to the new district at their center
        empty = np.where(units_old == 0)[0]
        at = locate(merged, *np.array([[p.x, p.y] for p in shapely.point_on_surface(om[empty])]).T) if len(empty) else []
        for j, i in zip(empty, at):
            if i >= 0:
                OVn[i] += OV[j]
        rep_new, rep_old = r["party"].index("Republican"), next(x for x in races if x["id"] == r["before"])["party"].index("Republican")
        for i, f in enumerate(feats):
            a, b = V[i].sum(), OVn[i].sum()
            if a >= 50 and b >= 50:
                f["properties"]["s"] = round(100 * (V[i, rep_new] / a - OVn[i, rep_old] / b), 1)
        r["moved"] = round(100 * float(OV.sum() and OVn.sum() / OV.sum()), 1)       # share of the earlier votes that found a new district
    for r in races:
        if r["kind"] == "office":
            feats = kept[r["id"]][4]
            write(f"votes/{r['id']}.json", {"eds": [f["properties"] | {"g": f["g"]} for f in feats]})
    # A year's proposals were on one ballot, so they share one map: one file a year, with each district's Yes and No for every proposal.
    for year in sorted({r["id"].split("_")[0] for r in races if r["kind"] == "question"}):
        props = [r["id"] for r in races if r["id"].startswith(year + "_")]
        first = kept[props[0]][4]
        assert all([(f["properties"]["ad"], f["properties"]["ed"]) for f in kept[p][4]] == [(f["properties"]["ad"], f["properties"]["ed"]) for f in first] for p in props)
        write(f"votes/{year}.json", {"ids": props, "eds": [{k: v for k, v in f["properties"].items() if k != "v"} | {"vs": [kept[p][4][i]["properties"]["v"][:2] for p in props], "g": f["g"]}
                                                          for i, f in enumerate(first)]})
    write("votes.json", {"races": races})
    p24, p20 = (next(r for r in races if r["id"] == k) for k in ("pres24", "pres20"))
    rep = lambda r: round(100 * r["city"][r["party"].index("Republican")] / sum(r["city"]), 1)
    shifts = [f["properties"]["s"] for f in kept["pres24"][4] if "s" in f["properties"]]
    blank = lambda r: round(100 * (1 - sum(r["city"]) / r["ballots"]), 1)
    return {"races": len(races), "eds": {r["id"]: r["eds"] for r in races}, "rep_pct": {r["id"]: rep(r) for r in races if r["kind"] == "office"},
            "yes_pct": {r["id"]: round(100 * r["city"][0] / sum(r["city"]), 1) for r in races if r["kind"] == "question"},
            "blank_pct": {r["id"]: blank(r) for r in races if r["kind"] == "question"},
            "pres_shift_toward_rep_pct": round(100 * sum(s > 0 for s in shifts) / len(shifts), 1)}


# ---------- the land: height, surface, and bedrock ----------

SURFACE = ["t", "tm", "og", "k", "ls", "ld", "bi", "pm", "af", "r"]         # in the order the legend lists them, with related ones together
BEDROCK = ["Om", "Oht", "Ohr", "f", "y", "OCi", "Os", "Trs", "Trb", "Trp", "Kr", "Km", "Q"]
DEPTH_EDGES = [5, 15, 30, 45, 60]        # feet
# Lakes with a depth in an official source: a spot inside each, the depth in feet used for its color, and the words shown.
# State lake pages are at dec.ny.gov/places/, and the two Central Park figures are from the State's 2014 lake inventory.
# Meadow and Willow share one outline; theirs is from the Gaia Institute's restoration study for Flushing Meadows.
# Jerome Park is the gap between floor and highest water level in the City's Croton filter plant review (chapter 8.2).
LAKES = {
    "The Lake, Central Park": [(-73.97282, 40.77687), 6, "Up to 6 feet deep"],
    "Harlem Meer": [(-73.95107, 40.7962), 5, "Up to 5 feet deep"],
    "Prospect Park Lake": [(-73.96559, 40.65705), 7, "Up to about 7 feet deep"],
    "Oakland Lake": [(-73.75975, 40.75863), 20, "Up to 20 feet deep"],
    "Willowbrook Lake": [(-74.15804, 40.60553), 4.5, "Up to 4 or 5 feet deep"],
    "Meadow Lake and Willow Lake": [(-73.83718, 40.72936), 4.5, "4 to 5 feet deep on average"],
    "Kissena Lake": [(-73.80577, 40.74813), 4.5, "4 to 5 feet deep on average"],
    "Van Cortlandt Lake": [(-73.8893, 40.89209), 6, "4 to 8 feet deep on average"],
    "Golden Pond": [(-73.76478, 40.77116), 4, "About 4 feet deep"],
    "Jerome Park Reservoir": [(-73.89704, 40.87641), (-73.89263, 40.88032), 25, "About 25 feet deep when full"],
}
CONTOUR_FEET, LAND_ZOOMS, WATER = 20, range(8, 13), -4


def museum(name, kinds, N):
    """One of the State Museum's geologic maps, cut to the city: an outline for each code, and its share of the land."""
    import shapefile
    from pyproj import CRS, Transformer
    with zipfile.ZipFile(CACHE / f"{name}.zip") as zf:
        part = {n.rsplit(".", 1)[1].lower(): io.BytesIO(zf.read(n)) for n in zf.namelist() if n.count(".") == 1}
    to = Transformer.from_crs(CRS.from_wkt(part["prj"].read().decode()), 4326, always_xy=True)
    land, by = shapely.union_all(N), defaultdict(list)
    for s in shapefile.Reader(shp=part["shp"], dbf=part["dbf"], shx=part["shx"]).iterShapeRecords():
        if s.record["MATERIAL"] in kinds:
            g = shapely.make_valid(shapely.transform(shape(s.shape.__geo_interface__), lambda c: np.column_stack(to.transform(c[:, 0], c[:, 1]))))
            if shapely.intersects(g, land):
                by[s.record["MATERIAL"]].append(g)
    codes = [c for c in kinds if c in by]
    assert len(codes) == len(kinds), set(kinds) - set(codes)
    g = shapely.intersection(np.array([shapely.union_all(by[c]) for c in codes]), land)
    # The museum's shoreline is rougher than the City's, so some land falls in a gap. Give each piece to what it touches most.
    for gap in shapely.get_parts(land.difference(shapely.union_all(g))):
        if gap.geom_type == "Polygon" and not gap.is_empty:
            near = shapely.distance(g, gap)
            i = int(np.argmax(np.where(near < 1e-9, shapely.area(shapely.intersection(g, gap.buffer(30 / KX))), -near)))
            g[i] = g[i].union(gap)
    area = metric_area(g)
    feats = [{"type": "Feature", "id": i, "properties": {"c": c, "g": i}, "geometry": geo(shapely.simplify(s, 6 / KX))} for i, (c, s) in enumerate(zip(codes, g))]
    share = [round(100 * float(a / area.sum()), 2) for a in area]
    return {"type": "FeatureCollection", "features": feats}, share


def height_tiles(folder, values, box, bounds, outside):
    """Height pictures for the browser. Each color is a height in metres, as the 'terrarium' format has it."""
    from PIL import Image
    from scipy.ndimage import gaussian_filter, map_coordinates
    x0, y1 = box[0], box[3]
    west, south, east, north = bounds
    half, total, have = math.pi * 6378137, 0, {}
    shutil.rmtree(folder, ignore_errors=True)
    for z in LAND_ZOOMS:
        px = 2 * half / 2 ** z / 512
        src = gaussian_filter(values, px / DEM_STEP / 2.5) if px > 2 * DEM_STEP else values
        (ax, ay), (bx, by) = [((lo + 180) / 360 * 2 ** z, (1 - math.asinh(math.tan(math.radians(la))) / math.pi) / 2 * 2 ** z) for lo, la in ((west, north), (east, south))]
        have[z] = []
        for tx in range(int(ax), int(bx) + 1):
            for ty in range(int(ay), int(by) + 1):
                mx, my = -half + (tx * 512 + np.arange(512) + .5) * px, half - (ty * 512 + np.arange(512) + .5) * px
                r, c = np.meshgrid((y1 - my) / DEM_STEP - .5, (mx - x0) / DEM_STEP - .5, indexing="ij")
                v = np.round((map_coordinates(src, [r, c], order=1, cval=outside) + 32768) * 4).astype(int)             # steps of a quarter metre
                im = Image.fromarray(np.dstack([v >> 10, v >> 2 & 255, (v & 3) << 6]).astype("u1"))
                p = folder / str(z) / str(tx) / f"{ty}.webp"
                p.parent.mkdir(parents=True, exist_ok=True)
                im.save(p, lossless=True, quality=100, method=6)
                total += p.stat().st_size; have[z].append(f"{tx}/{ty}")
    print(f"{folder.name}/".ljust(17) + f"{total / 1e6:6.2f} MB in {sum(map(len, have.values()))} tiles")


def contour_lines(values, box, levels, least, clip=None):
    """Lines of equal height (or depth), as one shape for each level. Pieces shorter than `least` metres are left out."""
    import contourpy
    H, W = values.shape
    lon = lambda x: x / (math.pi * 6378137) * 180
    lat = lambda y: np.degrees(2 * np.arctan(np.exp(y / 6378137)) - math.pi / 2)
    lines, out = contourpy.contour_generator(box[0] + DEM_STEP * (np.arange(W) + .5), box[3] - DEM_STEP * (np.arange(H) + .5), values), []
    for level in levels:
        g = [shapely.LineString(np.column_stack([lon(c[:, 0]), lat(c[:, 1])])) for c in lines.lines(level) if len(c) > 25]
        g = shapely.simplify(np.array(g), 7 / KX) if g else []
        g = [q for s in (shapely.intersection(g, clip) if clip is not None and len(g) else g) for q in shapely.get_parts(s) if q.geom_type == "LineString" and q.length * KX > least]
        if g:
            out.append({"type": "Feature", "properties": {"ft": level}, "geometry": geo(shapely.MultiLineString(g))})
    return {"type": "FeatureCollection", "features": out}


def water(city):
    """How deep the water is. The sea and tidal rivers come from NOAA's survey. Ponds and lakes have no survey, only a greatest depth for a few."""
    import tifffile
    from scipy.ndimage import gaussian_filter, label, median_filter
    from fetch import DEM_BLOCK, SEA_BOX as box
    side = DEM_BLOCK * DEM_STEP
    sea = np.vstack([np.hstack([tifffile.imread(CACHE / f"sea_{r}_{c}.tif") for c in range((box[2] - box[0]) // side)]) for r in reversed(range((box[3] - box[1]) // side))]).astype("f4")
    H, W = sea.shape
    lon = np.degrees((box[0] + DEM_STEP * (np.arange(W) + .5)) / 6378137)
    lat = np.degrees(2 * np.arctan(np.exp((box[3] - DEM_STEP * (np.arange(H) + .5)) / 6378137)) - math.pi / 2)

    def cover(g):
        g = shapely.union_all(g); shapely.prepare(g)
        return np.vstack([shapely.contains_xy(g, lon, np.full(W, la)) for la in lat])

    F = [(f["properties"]["feat_code"], " ".join((f["properties"]["name"] or "").split()), shapely.make_valid(shape(f["geometry"]))) for f in load("water.geojson")["features"] if f["geometry"]]
    ours = cover([g for c, n, g in F if c in ("2620", "2630", "2660") or "CREEK" in n])
    # Beyond the city, water is whatever lies below sea level and joins the sea. Streams well above sea level are not in the survey.
    parts, _ = label((sea < -.3) & ~cover([city]))
    joined = parts == np.argmax(np.bincount(parts.ravel())[1:]) + 1
    wet = joined | (ours & (sea < 1))
    depth = np.where(wet, np.minimum(sea, -.5), 0).astype("f4")           # the shallowest water still counts as water
    bounds = [float(v) for v in (lon[0], lat[-1], lon[-1], lat[0])]
    height_tiles(OUT / "depth", depth, box, bounds, 0)

    known, ponds = {n: 0 for n in LAKES}, []
    for code, name, g in F:
        if code not in ("2600", "2610") or "CREEK" in name or float(metric_area(np.array([g]))[0]) < 400 or not shapely.intersects(g, city):
            continue
        at = shapely.point_on_surface(g)
        hit = next((n for n, (*spots, _, _) in LAKES.items() if any(shapely.contains_xy(g, *q) for q in spots)), None)
        p = {"n": hit or name_case(name)}
        if hit:
            known[hit] += 1
            p |= {"d": LAKES[hit][-2], "s": LAKES[hit][-1]}
        ponds.append({"type": "Feature", "properties": p, "geometry": geo(shapely.simplify(g, 2 / KX))})
    assert all(known.values()), [n for n, k in known.items() if not k]

    # A lone deep reading is more likely a bad sounding than a hole, so the deepest spot is judged after smoothing.
    calm = median_filter(depth, 5)
    k = int(np.argmin(np.where(ours, calm, 0)))
    v = -sea[ours & wet] * 3.28084
    feet = -gaussian_filter(depth, 2) * 3.28084
    lines = contour_lines(feet, box, range(20, int(feet.max()), 20), 900)
    return {"depth_bounds": [round(b, 4) for b in bounds], "depth_edges": DEPTH_EDGES, "depth_lines": lines, "ponds": {"type": "FeatureCollection", "features": ponds}}, {
        "deep_ft": round(-float(calm.flat[k]) * 3.28084), "deep_at": [round(float(lon[k % W]), 4), round(float(lat[k // W]), 4)], "water_median_ft": round(float(np.median(v))),
        "ponds": len(ponds), "ponds_known": len(LAKES)}


def name_case(s):
    s = s.title().replace("'S", "\u2019s")
    return {"Reservoir": "Central Park Reservoir", "Ohrback Lake": "Ohrbach Lake"}.get(s, "" if s in ("Unset", "<Null>", "No Name", "Marsh", "Pond") else s)


def ground():
    """Heights of the ground in metres on the web map's grid, which cells are in the city, and the longitude and latitude of each column and row."""
    import tifffile
    from fetch import DEM_BLOCK, DEM_BOX
    x0, y0, x1, y1 = DEM_BOX
    side = DEM_BLOCK * DEM_STEP
    dem = np.vstack([np.hstack([tifffile.imread(CACHE / f"dem_{r}_{c}.tif") for c in range((x1 - x0) // side)]) for r in reversed(range((y1 - y0) // side))]).astype("f4")
    H, W = dem.shape
    half = math.pi * 6378137
    lon_of = lambda x: x / half * 180
    lat_of = lambda y: np.degrees(2 * np.arctan(np.exp(y / 6378137)) - math.pi / 2)
    N = shapely.make_valid(np.array([shape(f["geometry"]) for f in load("nta.geojson")["features"]]))
    city = shapely.union_all(N)
    shapely.prepare(city)
    lon, lat = lon_of(x0 + DEM_STEP * (np.arange(W) + .5)), lat_of(y1 - DEM_STEP * (np.arange(H) + .5))
    inside = np.vstack([shapely.contains_xy(city, lon, np.full(W, la)) for la in lat])
    dem = np.where((dem > -100) & (dem < 1000), dem, 0)
    return dem, inside, lon, lat, N, city


# Ten watersheds, each with the smaller waters that feed it, and the names the City's water outlines use for those.
WATERSHEDS = {
    "hudson": {"Hudson River": ["HUDSON RIVER"]},
    "harlem": {"Harlem River": ["HARLEM RIVER", "BRONX KILL"], "Spuyten Duyvil Creek": ["SPUYTEN DUYVIL CREEK"]},
    "bronx": {"Bronx River": ["BRONX RIVER"]},
    "east": {"East River": ["EAST RIVER", "EAST CHANNEL", "BUSHWICK INLET", "LUYSTER CREEK"], "Wallabout Bay": ["WALLABOUT CHANNEL", "NAVY YARD BASIN"], "Bowery Bay": ["BOWERY BAY"],
             "Newtown Creek": ["NEWTOWN CREEK", "ENGLISH KILLS", "MASPETH CREEK", "DUTCH KILLS", "WHALE CREEK"], "Flushing Creek and Bay": ["FLUSHING CREEK"], "Westchester and Pugsley Creeks": ["WESTCHESTER CREEK", "PUGSLEY'S CREEK"]},
    "sound": {"Long Island Sound": ["LONG ISLAND SOUND"], "Eastchester Bay and the Hutchinson River": ["EASTCHESTER BAY"], "Little Neck Bay and Alley Creek": ["LITTLE NECK BAY", "ALLEY CREEK"]},
    "upper": {"Upper New York Bay": ["UPPER NEW YORK BAY", "BUTTERMILK CHANNEL", "ERIE BASIN", "HENRY ST BASIN"], "Gowanus Canal and Bay": ["GOWANUS CANAL", "GOWANUS BAY", "4 ST. BASIN", "6 ST. BASIN", "7 ST. BASIN"]},
    "lower": {"Lower New York Bay": ["LOWER NEW YORK BAY", "GREAT KILLS HARBOR"], "Raritan Bay": ["RARITAN BAY", "LEMON CREEK"], "Gravesend Bay": ["GRAVESEND BAY"], "Coney Island Creek": ["CONEY ISLAND CREEK"]},
    "kills": {"Arthur Kill": ["ARTHUR KILL", "PRALL'S RIVER", "NECK CREEK", "SAWMILL CREEK", "OLD PLACE CREEK"], "Fresh Kills": ["FRESH KILLS"], "Kill Van Kull": ["KILL VAN KULL"]},
    "jamaica": {"Jamaica Bay": ["JAMAICA BAY", "GRASSY BAY", "GRASS HASSOCK CHANNEL", "ISLAND CHANNEL", "BROAD CHANNEL", "NEGRO BAR CHANNEL", "SOMMERVILLE BASIN", "HORSE CHANNEL", "VERNAM BASIN", "BIG MUCKS CREEK",
                "BIG FISHKILL CHANNEL", "CONCH BASIN", "BARBADOES BASIN", "STRAIGHT CR", "JACKSON HOLE CREEK"], "Head of Bay and Thurston Basin": ["HEAD OF BAY", "THURSTON BASIN", "HOOK CREEK"], "Paerdegat Basin": ["PAERDEGAT BASIN"],
                "Spring Creek": ["OLD MILL CREEK"], "Fresh Creek": ["FRESH CREEK BASIN"], "Hendrix Creek": ["HENDRIX CREEK"], "Bergen, Hawtree, and Shellbank Basins": ["BERGEN BASIN", "HAWTREE BASIN", "SHELLBANK BASIN"],
                "Mill Basin": ["MILL BASIN", "EAST MILL BASIN", "MILL CREEK"], "Gerritsen Creek and Sheepshead Bay": ["SHELL BANK CREEK", "MARINE PARK CREEK", "SHEEPSHEAD BAY", "PLUM BEACH CHANNEL"], "Rockaway Inlet": ["ROCKAWAY INLET"]},
    "ocean": {"Atlantic Ocean": ["ATLANTIC OCEAN", "EAST ROCKAWAY INLET"]},
}
FRESH_KILLS = [(-74.1796, 40.5896), (-74.1995, 40.5759), (-74.1765, 40.5698)]           # the City's outlines leave these unnamed


def watersheds():
    """Which named water rain would reach from each spot, if it ran downhill over the ground.

    Water rises from every named waterway at once. Each spot joins the first one to reach it, so a dip fills and spills over its lowest edge.
    """
    import tifffile
    from scipy.ndimage import distance_transform_edt, label
    from skimage.segmentation import watershed
    from fetch import DEM_BLOCK, DEM_BOX, SEA_BOX
    dem, inside, lon, lat, _, city = ground()
    H, W = dem.shape
    side = DEM_BLOCK * DEM_STEP
    sea = np.vstack([np.hstack([tifffile.imread(CACHE / f"sea_{r}_{c}.tif") for c in range((SEA_BOX[2] - SEA_BOX[0]) // side)]) for r in reversed(range((SEA_BOX[3] - SEA_BOX[1]) // side))])
    top, left = (SEA_BOX[3] - DEM_BOX[3]) // DEM_STEP, (DEM_BOX[0] - SEA_BOX[0]) // DEM_STEP
    subs = [(b, n, raw) for b, group in WATERSHEDS.items() for n, raw in group.items()]
    number = {r: i + 1 for i, (_, _, raw) in enumerate(subs) for r in raw}
    mark, wet = np.zeros((H, W), "i4"), ~inside & (sea[top:top + H, left:left + W] < -.3)
    unknown = set()
    for f in load("water.geojson")["features"]:
        if f["properties"]["feat_code"] not in ("2620", "2630", "2660") or not f["geometry"]:
            continue
        name, g = " ".join((f["properties"]["name"] or "").split()), shapely.make_valid(shape(f["geometry"])).buffer(8 / KX)
        if any(shapely.contains_xy(g, *p) for p in FRESH_KILLS):
            name = "FRESH KILLS"
        shapely.prepare(g)
        a, b, c, d = g.bounds
        cols = slice(*np.searchsorted(lon, [a, c]))
        for r in range(*np.searchsorted(-lat, [-d, -b])):
            m = shapely.contains_xy(g, lon[cols], np.full(len(lon[cols]), lat[r]))
            wet[r, cols] |= m
            if name in number:
                mark[r, cols][m] = number[name]
                if name == "ROCKAWAY INLET":                         # its outline runs west along the beaches from Manhattan Beach to Coney Island, which face the ocean
                    mark[r, cols][m & (lon[cols] < -73.935)] = number["ATLANTIC OCEAN"]
        if name not in number and name.upper() not in ("", "UNSET", "NO NAME", "LAGOON"):
            unknown.add(name)
    assert not unknown, f"Put these in WATERSHEDS: {unknown}"
    got = watershed(np.where(wet, -5, np.maximum(dem, -2)).astype("f4"), mark, connectivity=2)
    # Scraps under about 5 acres are noise in the heights. Give each to the area around it.
    for i in range(1, len(subs) + 1):
        parts, _ = label(got == i)
        size = np.bincount(parts.ravel())
        got[(size[parts] < 140) & (parts > 0)] = 0
    got = got[tuple(distance_transform_edt(got == 0, return_distances=False, return_indices=True))]
    # Outline each area from its runs of cells, on the grid. A corner at every cell makes shared borders match, so smoothing the steps opens no gaps.
    west, south, east, north = city.bounds
    r0, r1 = np.searchsorted(-lat, [-north, -south]) + [-2, 2]
    c0, c1 = np.searchsorted(lon, [west, east]) + [-2, 2]
    runs = defaultdict(list)
    for r, row in enumerate(got[r0:r1, c0:c1]):
        cut = np.concatenate([[0], np.flatnonzero(np.diff(row)) + 1, [len(row)]])
        for a, b in zip(cut[:-1], cut[1:]):
            runs[int(row[a])].append((a, r, b, r + 1))
    here = sorted(runs)
    grid = [np.arange(q) for q in (W, H)]
    place = lambda c: np.column_stack([np.interp(np.round(c[:, 0]) + c0 - .5, grid[0], lon), np.interp(np.round(c[:, 1]) + r0 - .5, grid[1], lat)])
    shapes = np.array([shapely.transform(shapely.segmentize(shapely.union_all(shapely.box(*np.array(runs[i]).T)), 1), place) for i in here])
    assert shapely.coverage_is_valid(shapes)
    shapes = shapely.make_valid(shapely.coverage_simplify(shapes, 45 / KX))
    shapes = shapely.intersection(shapes, shapely.simplify(city, 8 / KX))
    order, feats, area = list(WATERSHEDS), [], defaultdict(float)
    for i, g in zip(here, shapes):
        size = 0 if g.is_empty else float(metric_area(np.array([g]))[0])
        if size:
            b, n, _ = subs[i - 1]
            area[b] += size
            feats.append({"type": "Feature", "properties": {"c": b, "g": order.index(b), "n": n}, "geometry": geo(g)})
    feats.sort(key=lambda f: f["properties"]["g"])
    total = sum(area.values())
    pct = [round(100 * area[b] / total, 2) for b in order]
    write("watersheds.json", {"watershed": {"type": "FeatureCollection", "features": feats}, "watershed_pct": pct})
    return dict(zip(order, pct))


def land():
    import tifffile
    from scipy.ndimage import gaussian_filter
    from fetch import DEM_BLOCK, DEM_BOX
    dem, inside, lon, lat, N, city = ground()
    W = dem.shape[1]
    feet = np.maximum(dem, 0) * 3.28084

    # Water and New Jersey sit a little below zero, so they can be left clear.
    bounds = city.bounds
    height_tiles(OUT / "land", np.where(inside, np.maximum(dem, 0), WATER).astype("f4"), DEM_BOX, bounds, WATER)
    smooth = gaussian_filter(feet, 2)
    contours = contour_lines(smooth, DEM_BOX, range(CONTOUR_FEET, int(smooth[inside].max()) + 1, CONTOUR_FEET), 250, city)
    sea, sea_facts = water(city)
    surface, s_share = museum("surficial", SURFACE, N)
    bedrock, b_share = museum("bedrock", BEDROCK, N)
    edges = [10, 25, 50, 100, 200]
    v = feet[inside]
    k = int(np.argmax(np.where(inside, feet, -1)))
    write("land.json", {"zooms": [LAND_ZOOMS[0], LAND_ZOOMS[-1]], "bounds": [round(q, 4) for q in bounds], "edges": edges, "shares": [round(100 * float(np.mean(np.digitize(v, edges) == i)), 1) for i in range(6)],
                        "contours": contours, "surface": surface, "surface_pct": s_share, "bedrock": bedrock, "bedrock_pct": b_share} | sea)
    return {"high_ft": round(float(feet.flat[k])), "high_at": [round(float(lon[k % W]), 4), round(float(lat[k // W]), 4)], "median_ft": round(float(np.median(v))), "low_pct": round(100 * float(np.mean(v < 10)), 1), "over200_pct": round(100 * float(np.mean(v >= 200)), 1)} | sea_facts


# ---------- the 2027-2031 Streets Plan ----------

def streets_plan():
    """Package what scripts/streets_plan.py read from the plan, plus the City layers shown beside it."""
    src = CACHE / "plan"
    if not (src / "layers.json").exists():
        print("skipping the Streets Plan maps: run scripts/streets_plan.py first")
        return None
    L, area, report = (json.loads((src / f"{n}.json").read_text()) for n in ("layers", "areas", "report"))
    m = 1 / KX     # one metre, in degrees

    def fc(name, tol=2, props=lambda p: p, digits=5):
        return {"type": "FeatureCollection", "features": [
            {"type": "Feature", "id": i, "properties": props(f["properties"]), "geometry": geo(shapely.simplify(shape(f["geometry"]), tol * m), digits)}
            for i, f in enumerate(L[name]["features"])]}

    def street(s):
        """City street names are stored short and in capitals. Spell them out."""
        if re.search(r"\b(ET|EN|EXIT|RAMP|CONNECTOR|ACCESS)\b", s) or s == "UNNAMED ST":
            return "Highway ramp" if s != "UNNAMED ST" else "Unnamed street"
        long = {"AVE": "Avenue", "BLVD": "Boulevard", "RD": "Road", "PKWY": "Parkway", "EXPY": "Expressway", "EXPWY": "Expressway", "PL": "Place", "PLZ": "Plaza",
                "HWY": "Highway", "FWY": "Freeway", "DR": "Drive", "LN": "Lane", "TER": "Terrace", "CONC": "Concourse", "BR": "Bridge", "BRG": "Bridge", "TUNL": "Tunnel",
                "BCH": "Beach", "PED": "Pedestrian", "NY": "NY", "FDR": "FDR", "RFK": "RFK", "OF": "of", "THE": "the", "AND": "and", "EXPRESSWAY": "Expressway"}
        w = s.split()
        out = [long.get(x, x.title()) for x in w]
        for k, x in enumerate(w):
            if x == "ST" and (k or 0):
                out[k] = "Street"
            elif x == "ST":
                out[k] = "St."
            elif x == "DR" and k == 0:
                out[k] = "Dr."
            elif x in ("E", "W") and k == 0:
                out[k] = {"E": "East", "W": "West"}[x]
        return " ".join(out)

    def title(p):
        return p | ({"name": " and ".join(street(x) for x in p["name"].split(" and "))} if p.get("name") else {})

    ntas = load("nta.geojson")["features"]
    shapes = shapely.make_valid(np.array([shape(f["geometry"]) for f in ntas]))
    lived = np.array([f["properties"]["ntatype"] == "0" for f in ntas])

    corridors = fc("vz_corridors", 4, title)
    mid = np.array([shapely.line_interpolate_point(max(shapely.get_parts(shape(f["geometry"])), key=lambda g: g.length), .5, normalized=True) for f in corridors["features"]])
    for f, n in zip(corridors["features"], shapely.STRtree(shapes).nearest(mid)):
        f["properties"]["boro"] = ntas[n]["properties"]["boroname"]
    write("plan_vz.json", {"corridors": corridors, "spots": fc("vz_spots", 0, title), "areas": fc("vz_areas", 15)})
    write("plan_bus.json", fc("bus", 3))
    write("plan_bike.json", fc("bike", 5))
    write("plan_overlap.json", fc("overlap_lines", 4))

    tr = [shape(f["geometry"]) for f in load("trucks.geojson")["features"] if f["geometry"]]
    routes = shapely.simplify(shapely.line_merge(shapely.union_all(shapely.set_precision(np.array(tr), 1e-6))), 6 * m)
    write("plan_freight.json", {"routes": {"type": "Feature", "properties": {}, "geometry": geo(routes)},
                                "added": fc("truck_added", 3), "offhour": fc("offhour", 10), "industrial": fc("industrial", 10), "landings": fc("landings", 0)})

    # Where people live farther than a walk from a park: the neighborhoods minus the Parks Department's walksheds.
    walk = shapely.union_all(shapely.make_valid(np.array([shape(f["geometry"]) for f in load("walkpark.geojson")["features"]])))
    far = shapely.difference(shapely.union_all(shapes[lived]), walk)
    far = shapely.simplify(shapely.buffer(shapely.buffer(far, -20 * m), 20 * m), 12 * m)
    far = shapely.MultiPolygon([p for p in shapely.get_parts(far) if p.geom_type == "Polygon" and metric_area(p) > 15_000])
    nycha = np.array([shape(f["geometry"]) for f in load("nycha.geojson")["features"]])
    nycha = shapely.make_valid(shapely.simplify(nycha, 4 * m))

    tract = {f["properties"]["geoid"]: f["properties"]["nta2020"] for f in load("tracts.geojson")["features"]}
    poor = defaultdict(lambda: [0, 0])
    for f in CACHE.glob("pov_*.json"):
        for gid, t in json.loads(f.read_text())["data"].items():
            e = t["C17002"]["estimate"]
            if gid[-11:] in tract:
                n = poor[tract[gid[-11:]]]
                n[0] += e["C17002001"]; n[1] += e["C17002002"] + e["C17002003"]
    classes = {k: {name: v[k] for name, v in area.items()} | {"poverty": round(100 * poor[k][1] / poor[k][0], 1)} for k in area["tier"]}
    write("plan_areas.json", {"areas": classes, "far": {"type": "Feature", "properties": {}, "geometry": geo(far)},
                              "nycha": {"type": "Feature", "properties": {}, "geometry": geo(shapely.union_all(nycha))}})

    # One figure for corridor length: widen the lines so the two sides of a divided road merge, then divide by the width.
    merged = shapely.union_all([shapely.transform(shape(f["geometry"]), lambda c: c * [KX, KY]) for f in L["vz_corridors"]["features"]])
    miles = merged.buffer(40, cap_style="flat").area / 80 / 1609.34
    return {"vz_miles": int(round(miles, -1)), "vz_spots": len(L["vz_spots"]["features"]), "bus": len(L["bus"]["features"]),
            "fit": report["lines"], "bike_miles": {f["properties"]["kind"]: int(round(f["properties"]["miles"], -1)) for f in L["bike"]["features"]},
            "landings": len(L["landings"]["features"])}


# ---------- bridges and tunnels ----------
# The crossings people know by name. The federal lists leave out trains and footpaths, split big bridges into pieces, and give the year
# work began for some, so each of these was checked one by one: opening year, length in feet, who charges what, who runs it, and its name(s) in OpenStreetMap.
# Lengths include the approaches where a source gives them. "water" means measured here, along the stretch under the water.
CROSSINGS = [
    # name, tunnel?, carries, opened, feet, toll, run by, note, names in OpenStreetMap
    ("George Washington Bridge", 0, "road", 1931, 5188, "pa", "Port Authority", "The lower level was added in 1962.", "George Washington Bridge( (Upper|Lower) Level| \\(Upper Level\\)| \\(upper level\\))?"),
    ("Holland Tunnel", 1, "road", 1927, 8558, "pa", "Port Authority", "The first long underwater road tunnel with machines to change its air.", "Holland Tunnel"),
    ("Lincoln Tunnel", 1, "road", 1937, 8216, "pa", "Port Authority", "Three tubes, opened in 1937, 1945, and 1957.", "Lincoln Tunnel"),
    ("Bayonne Bridge", 0, "road", 1931, 5780, "pa", "Port Authority", "Its roadway was rebuilt higher up, between 2013 and 2019, to let taller ships pass.", "Bayonne Bridge"),
    ("Goethals Bridge", 0, "road", 2017, 7109, "pa", "Port Authority", "Two new spans, opened in 2017 and 2018, replaced a bridge from 1928.", "Goethals Bridge"),
    ("Outerbridge Crossing", 0, "road", 1928, 8800, "pa", "Port Authority", "Named for a person, Eugenius Outerbridge, the Port Authority\u2019s first chair.", "Outerbridge Crossing"),
    ("Verrazzano-Narrows Bridge", 0, "road", 1964, 13700, "mta", "MTA", "The lower level opened in 1969.", "Verrazzano.Narrows Bridge"),
    ("Robert F. Kennedy (Triborough) Bridge", 0, "road", 1936, 13110, "mta", "MTA", "Three bridges that meet on Randalls Island. The length is for the road from Queens to the Bronx.", "Robert F. Kennedy (Triborough )?Bridge"),
    ("Bronx-Whitestone Bridge", 0, "road", 1939, 6890, "mta", "MTA", "", "Bronx.Whitestone Bridge"),
    ("Throgs Neck Bridge", 0, "road", 1961, 11250, "mta", "MTA", "", "Throgs Neck Bridge"),
    ("Queens-Midtown Tunnel", 1, "road", 1940, 6414, "mta", "MTA", "", "Queens.Midtown Tunnel"),
    ("Hugh L. Carey (Brooklyn-Battery) Tunnel", 1, "road", 1950, 9117, "mta", "MTA", "The longest road tunnel in the city.", "Brooklyn.Battery Tunnel"),
    ("Henry Hudson Bridge", 0, "road", 1936, 2208, "hh", "MTA", "", "Henry Hudson Bridge"),
    ("Marine Parkway-Gil Hodges Bridge", 0, "road", 1937, 4022, "rock", "MTA", "", "Marine Parkway.Gil Hodges Memorial Bridge"),
    ("Cross Bay Veterans Memorial Bridge", 0, "road", 1970, 3000, "rock", "MTA", "", "Cross Bay Bridge|Cross Bay Veterans Memorial Bridge"),
    ("Atlantic Beach Bridge", 0, "road", 1952, 1173, "abb", "Nassau County Bridge Authority", "Leaves the city from Far Rockaway.", "Atlantic Beach Bridge"),
    ("Brooklyn Bridge", 0, "road", 1883, 5989, "free", "City", "The longest suspension bridge in the world when it opened.", "Brooklyn Bridge"),
    ("Manhattan Bridge", 0, "road", 1909, 6855, "free", "City", "Also carries four subway tracks.", "Manhattan Bridge"),
    ("Williamsburg Bridge", 0, "road", 1903, 7308, "free", "City", "Also carries two subway tracks.", "Williamsburg Bridge"),
    ("Ed Koch Queensboro (59th Street) Bridge", 0, "road", 1909, 7449, "free", "City", "", "Queensboro Bridge"),
    ("Roosevelt Island Bridge", 0, "road", 1955, 2877, "free", "City", "", "Roosevelt Island Bridge"),
    ("Rikers Island Bridge", 0, "road", 1966, 4200, "free", "City", "Leads only to the city\u2019s jails.", "Rikers Island Bridge"),
    ("Willis Avenue Bridge", 0, "road", 2010, 3212, "free", "City", "Replaced a bridge from 1901.", "Willis Avenue Bridge"),
    ("Third Avenue Bridge", 0, "road", 2004, 2800, "free", "City", "Replaced a bridge from 1898.", "Third Avenue Bridge"),
    ("Madison Avenue Bridge", 0, "road", 1910, 1892, "free", "City", "", "Madison Avenue Bridge"),
    ("145th Street Bridge", 0, "road", 2007, 1602, "free", "City", "Replaced a bridge from 1905.", "145th Street Bridge"),
    ("Macombs Dam Bridge", 0, "road", 1895, 2540, "free", "City", "", "Macombs Dam Bridge"),
    ("Alexander Hamilton Bridge", 0, "road", 1963, 2375, "free", "State", "Carries I-95 over the Harlem River.", "Alexander Hamilton Bridge"),
    ("Washington Bridge", 0, "road", 1888, 2375, "free", "City", "Not the George Washington. This one crosses the Harlem River.", "Washington Bridge"),
    ("University Heights Bridge", 0, "road", 1908, 548, "free", "City", "Its swing span was first used farther north, from 1895, and was floated here.", "University Heights Bridge"),
    ("Broadway Bridge", 0, "road", 1960, 558, "free", "City", "The 1 train runs on its upper level.", "Broadway Bridge"),
    ("Kosciuszko Bridge", 0, "road", 2017, 2966, "free", "State", "Two new spans, opened in 2017 and 2019, replaced a bridge from 1939.", "Kosciuszko Bridge"),
    ("Pulaski Bridge", 0, "road", 1954, 2810, "free", "City", "", "Pulaski Bridge"),
    ("Joseph P. Addabbo Memorial Bridge", 0, "road", 1991, 2844, "free", "City", "The year is from the federal list.", "Joseph P. Addabbo Memorial Bridge"),
    ("Mill Basin Bridge", 0, "road", 2017, 2653, "free", "City", "Replaced a drawbridge.", "Mill Basin Bridge"),
    ("City Island Bridge", 0, "road", 2017, 569, "free", "City", "Replaced a bridge from 1901. The year is from the federal list.", "City Island Bridge"),
    ("Pelham Bridge", 0, "road", 1908, 891, "free", "City", "", "Pelham Bridge"),
    ("Carroll Street Bridge", 0, "road", 1889, 107, "free", "City", "Rolls back on rails to let boats pass. One of only four of its kind in the country.", "Carroll Street Bridge"),
    ("High Bridge", 0, "foot", 1848, 1450, "foot", "City", "The oldest bridge still standing in the city. It was built to carry drinking water into Manhattan.", "High Bridge"),
    ("Wards Island Bridge", 0, "foot", 1951, 1247, "foot", "City", "", "Wards Island Bridge"),
    ("Hell Gate Bridge", 0, "rail", 1917, 17000, "train", "Amtrak", "The length includes the long viaducts on each side.", "Hell Gate Bridge"),
    ("Spuyten Duyvil Bridge", 0, "rail", 1900, 610, "train", "Amtrak", "", "Spuyten Duyvil Bridge"),
    ("Park Avenue (Harlem River Lift) Bridge", 0, "rail", 1956, None, "train", "Metro-North", "Replaced a bridge from 1897. Its lifting span is 340 feet long.", "Harlem River Lift Bridge"),
    ("Arthur Kill Vertical Lift Bridge", 0, "rail", 1959, None, "train", "City", "Freight trains only. Its lifting span is 558 feet long.", "Arthur Kill Vertical Lift Bridge"),
    ("Pelham Bay Bridge", 0, "rail", 1907, None, "train", "Amtrak", "", "Pelham Bay Bridge"),
    ("North River Tunnels", 1, "rail", 1910, 14575, "train", "Amtrak", "Amtrak and NJ Transit trains to Penn Station. The length includes the part under the hills of New Jersey.", "North River Tunnels"),
    ("East River Tunnels", 1, "rail", 1910, "water", "train", "Amtrak", "Four tubes for Amtrak, the Long Island Rail Road, and NJ Transit.", "East River Tunnels"),
    ("Uptown Hudson Tubes", 1, "rail", 1908, 5650, "train", "PATH", "The length is the part under the river.", "Uptown Hudson Tubes"),
    ("Downtown Hudson Tubes", 1, "rail", 1909, 5700, "train", "PATH", "", "Downtown Hudson Tubes"),
    ("63rd Street Tunnel", 1, "subway", 1989, "water", "train", "MTA", "Two levels: the subway opened in 1989, and Long Island Rail Road trains to Grand Central in 2023.", "63rd Street Tunnel"),
    ("60th Street Tunnel", 1, "subway", 1920, "water", "train", "MTA", "N, R, and W trains.", "60th Street Tunnel"),
    ("53rd Street Tunnel", 1, "subway", 1933, "water", "train", "MTA", "", "53rd Street Tunnel"),
    ("Steinway Tunnel", 1, "subway", 1915, "water", "train", "MTA", "7 train. Digging began in 1892.", "Steinway Tunnel"),
    ("14th Street Tunnel", 1, "subway", 1924, "water", "train", "MTA", "L train.", "14th Street Tunnel"),
    ("Rutgers Street Tunnel", 1, "subway", 1936, "water", "train", "MTA", "", "Rutgers Street Tunnel"),
    ("Cranberry Street Tunnel", 1, "subway", 1933, "water", "train", "MTA", "A and C trains.", "Cranberry Street Tunnel"),
    ("Clark Street Tunnel", 1, "subway", 1919, "water", "train", "MTA", "2 and 3 trains.", "Clark Street Tunnel"),
    ("Montague Street Tunnel", 1, "subway", 1920, "water", "train", "MTA", "R train.", "Montague Street Tunnel"),
    ("Joralemon Street Tunnel", 1, "subway", 1908, "water", "train", "MTA", "4 and 5 trains. The first subway tunnel between Manhattan and Brooklyn.", "Joralemon Street Tunnel"),
    ("Greenpoint Tubes", 1, "subway", 1933, "water", "train", "MTA", "G train, under Newtown Creek.", "Greenpoint Tunnel"),
    ("Concourse Tunnel", 1, "subway", 1933, "water", "train", "MTA", "B and D trains, under the Harlem River.", "Concourse Tunnel"),
    ("149th Street Tunnel", 1, "subway", 1905, None, "train", "MTA", "2 train, under the Harlem River. The first subway tunnel under a river in the city.", "149th Street Tunnel"),
    ("Cobble Hill Tunnel", 1, "rail", 1844, 2517, "shut", "Sealed", "Dug for steam trains under Atlantic Avenue, and closed since 1861. It is not open to the public.", "Cobble Hill Tunnel"),
]
# Parts of the crossings above, by the start of their number in the federal list, so nothing is drawn twice.
CROSSING_PARTS = "5521229 1240090 2240019 2240027 2240028 224002 2240039 224003 2240047 2240048 2240049 224004 2240059 224005 2240069 224006 2240079 224007 2240089 224008 2240120 2240137 2240200 2240210 2240260 2240499 2240639 2240640 2240660 2066919 1066889 1079731 1079732 2231471 2231472".split()
STATE_ROADS = {"907A": "Cross Island Parkway", "907C": "Belt Parkway", "907D": "Belt Parkway", "907F": "Pelham Parkway", "907H": "Bronx River Parkway", "907L": "FDR Drive", "907M": "Grand Central Parkway", "907P": "Harlem River Drive",
               "907V": "Henry Hudson Parkway", "908A": "Hutchinson River Parkway", "908B": "Jackie Robinson Parkway", "908F": "Mosholu Parkway", "909C": "Korean War Veterans Parkway", "440": "Route 440"}
RAIL_WORDS = re.compile(r"\b(amtrak|amtrk|csx|lirr|metro n|metro north|mnrr|long island rr|long is|sirt|nycta|nya|n y & atlantic|railroad|conrail|b&o|ex-nycrr)", re.I)


def road_name(s):
    """A readable road or feature from the federal list's shorthand, or nothing when the shorthand cannot be read."""
    s = re.sub(r"\s+", " ", s).strip()
    m = re.fullmatch(r"RTE (I?)(\w+)", s, re.I)
    if m:
        i, n = m[1], m[2].upper()
        return f"I-{n}" if i and n in ("78", "87", "95", "278", "295", "478", "495", "678", "695", "878", "895") else STATE_ROADS.get(n) or ({"278": "I-278", "678": "I-678", "95": "I-95"}.get(n) or (f"Route {n}" if n in ("1", "9", "9A", "22", "25", "25A", "25B", "24", "27") else None))
    if RAIL_WORDS.search(s):
        return "train tracks"
    if re.search(r"\d{2,3}[A-Z]{0,2}I?X|^\d{3}[IMLPX]|^(RTE|RT|R|RELIEF|TERRAIN|SO|NYC|I|RAMP)$|RTE I?$|HR ?\d|^\W*$", s) or len(s) < 5:
        return None
    if len(s) == 18 and " " in s and not re.search(r"(AVENUE|STREET|PKWY|BLVD|ROAD|DRIVE)$", s, re.I):
        s = s.rsplit(" ", 1)[0]                  # the list cuts names at 18 letters, so the last one is likely half a word
    s = re.sub(r"\b(BRDGE|BRG)\b", "BRIDGE", s, flags=re.I)
    s = re.sub(r"^(EAST|WEST)(?=\d)", r"\1 ", re.sub(r"(\d) (ST|ND|RD|TH)\b(?= )", r"\1\2", s, flags=re.I), flags=re.I)
    for a, b in (("AVE?", "Avenue"), ("BLVD|BVD|BLV", "Boulevard"), ("PKWY|PKY", "Parkway"), ("EXPWY|EXPRWY|EXPY", "Expressway"), ("ST", "Street"), ("RD|ROAD", "Road"), ("DR", "Drive"), ("PL", "Place"), ("PNT|PT", "Point"), ("TRANSVERS", "Transverse"), ("VLGE", "Village"), ("PED", "Pedestrian"), ("PK", "Park"), ("HOSP", "Hospital"), ("APPR", "Approach"), ("FT", "Fort"), ("SERV", "Service"), ("SERVC", "Service"), ("CRK", "Creek"), ("CRS", "Cross")):
        s = re.sub(rf"\b({a})\b\.?(?= |$)", b, s, flags=re.I)
    s = re.sub(r"^St(reet)? (?=[A-Z])", "St. ", s, flags=re.I)
    s = " ".join(w if re.fullmatch(r"JFK|FDR|LIE|BQE|GCP|I-?\d+|[NSEW]B|US", w) else w[:1].upper() + w[1:].lower() if not w[:1].isdigit() else w.lower() for w in s.split())
    s = s.replace("Mcd", "McD").replace("Mcg", "McG")
    for a, b in SPELLINGS:
        s = re.sub(rf"\b{a}" + r"\b" * (a[-1] != " "), b, s)
    s = re.sub(r"\b(\d*)(1|2|3)(st|nd|rd|th)?\b(?= Avenue| Street)", lambda m: m[0] if m[3] else m[0] + ("th" if m[1][-1:] == "1" else ("st", "nd", "rd")[int(m[2]) - 1]), s)
    s = re.sub(r"\b(\d*[04-9])(?= (Avenue|Street))", r"\1th", re.sub(r"^E\.? (?=\w)", "East ", re.sub(r"^W\.? (?=\w)", "West ", s)))
    s = re.sub(r" (NB|SB|EB|WB|Nb|Sb|N\.b\.|S\.b\.|E B|W|S)$", "", s)
    # Much of the list is shorthand only an engineer could read. Keep a name only if it reads as one.
    return s if re.fullmatch(PLAIN_NAME, s) else None


SPELLINGS = [("Eigth", "Eighth"), ("Frncis", "Francis"), ("Grdn", "Garden"), ("Cem", "Cemetery"), ("Islnd", "Island"), ("Vlley", "Valley"), ("Riv", "River"), ("Hud", "Hudson"), ("Rvrsd", "Riverside"), ("Paedergat", "Paerdegat"), ("Enew", "East New"),
             ("Laguardia", "LaGuardia"), ("Chan", "Channel"), ("Cbe", "Cross Bronx"), ("Ent", "Entrance"), ("Prv", "Private"), ("Mac Cracken", "MacCracken"), ("Mta", "MTA"), ("(Pedestrian|Bridle) Opp", "Path near"), ("Opp ", ""), ("Col", "College"), ("Wse ", ""), ("From ", "")]
PLAIN_NAME = (r"((East|West|North|South|Avenue|near|MacCracken|LaGuardia|MTA|St\.|Fort|Mc[A-Z][a-z]+|[A-Z][a-z]{2,}|\d+(st|nd|rd|th)) )*"
              r"(Avenue( [A-Z])?|Street|Boulevard|Parkway|Drive|Road|Expressway|Place|Creek|River|Canal|Kills?|Basin|Bay|Inlet|Lake|Bridge|Viaduct|Plaza|Terrace|Lane|Court|Turnpike|Broadway|Concourse|Path|Kill)|"
              r"Broadway|Grand Concourse|FDR Drive|JFK Expressway|Riverside Park|Park Avenue Viaduct|Flushing Meadow Park|Parking Lot")


def crossings():
    """Every road bridge in the federal inventory, and the big crossings of every kind, with age, length, and toll class."""
    nta = json.loads((OUT / "nta.json").read_text())["features"]
    land = shapely.union_all(shapely.make_valid([shape(f["geometry"]) for f in nta]))
    near = land.buffer(2500 / KX)
    feet = lambda g: metres_of(g) * 3.28084
    ways = [(e["tags"].get("bridge:name") or e["tags"].get("tunnel:name"), e["tags"].get("name"), e["tags"], e) for e in load("crossings_osm.json")["elements"]]
    tubes = defaultdict(list)
    for e in load("tubes_osm.json")["elements"]:
        l = shapely.LineString([(p["lon"], p["lat"]) for p in e["geometry"]])
        for c in (l.coords[0], l.coords[-1]):
            tubes[c].append(l)
    shapely.prepare(shoreline := land.buffer(0))
    big, shapes = [], []
    for name, tunnel, carries, opened, length, toll, by, note, pattern in CROSSINGS:
        hits = [(t, e) for a, b, t, e in ways if any(x and re.fullmatch(pattern, x) for x in (a, b)) and (not tunnel) == ("tunnel" not in t or t["tunnel"] == "no")]
        lines = [shapely.LineString([(p["lon"], p["lat"]) for p in e["geometry"]]) for t, e in hits if e["type"] == "way" and ("highway" in t or "railway" in t)]
        if not lines:                       # only its outline is drawn there: use the line down the middle
            for t, e in hits:
                rings = [e["geometry"]] if e["type"] == "way" else [m["geometry"] for m in e["members"] if m.get("role") == "outer"]
                box = shapely.minimum_rotated_rectangle(shapely.MultiPoint([(p["lon"] * KX, p["lat"] * KY) for r in rings for p in r]))
                c = list(box.exterior.coords); a, b = (c[0], c[1]), (c[1], c[2])
                if math.dist(*a) > math.dist(*b): a, b = (c[1], c[2]), (c[3], c[0])
                else: a, b = (c[0], c[1]), (c[2], c[3])
                lines.append(shapely.LineString([((p[0] + q[0]) / 2 / KX, (p[1] + q[1]) / 2 / KY) for p, q in (a, b)]))
        lines = [g for g in lines if g.intersects(near)]
        assert lines, name
        g = shapely.line_merge(shapely.union_all(lines))
        row = {"name": name, "t": tunnel, "c": carries, "y": opened, "f": length, "toll": toll, "by": by}
        if length == "water":
            # Only part of a tube may carry its name there, so follow the track from each end until it reaches land.
            ends = [c for l in lines for c in (l.coords[0], l.coords[-1])]
            while ends:
                c = ends.pop()
                if not shoreline.contains(shapely.Point(c)):
                    for l in tubes.pop(c, []):
                        if not any(l.equals(k) for k in lines):
                            lines.append(l)
                            ends += [l.coords[0], l.coords[-1]]
            g = shapely.line_merge(shapely.union_all(lines))
            wet = shapely.difference(g, land)
            tracks = {"East River Tunnels": 4, "63rd Street Tunnel": 4, "Concourse Tunnel": 3}.get(name, 2)
            row |= {"f": 3690 if name == "Montague Street Tunnel" else int(round(feet(wet) / tracks, -1)), "wet": 1}      # two extra branches join Montague under the harbor, so one track was measured by hand
        if note:
            row["note"] = note
        c = shapely.centroid(shapely.union_all(lines))
        p = shapely.shortest_line(c, g).coords[-1]
        row["ll"] = [round(p[0], 5), round(p[1], 5)]
        big.append(row)
        shapes.append(geo(shapely.simplify(g, 3 / KX)))

    dms = lambda s, n: (lambda v: int(v[:n]) + int(v[n:n + 2]) / 60 + int(v[n + 2:]) / 360000)(s.strip().zfill(n + 6))
    keep, seen = [], Counter()
    with (CACHE / "nbi_ny.txt").open(encoding="latin1", newline="") as f:
        for r in csv.DictReader(f, quotechar="'"):
            if r["COUNTY_CODE_003"].zfill(3) not in ("005", "047", "061", "081", "085") or r["RECORD_TYPE_005A"] != "1":
                continue
            seen["all"] += 1
            code = r["STRUCTURE_NUMBER_008"].strip().lstrip("0")
            if r["OPEN_CLOSED_POSTED_041"] == "K":
                seen["closed"] += 1
                continue
            if any(code.startswith(p) for p in CROSSING_PARTS) or r["TOLL_020"] == "1" and r["OWNER_022"] == "32":
                seen["parts"] += 1
                continue
            on = road_name(r["FACILITY_CARRIED_007"])
            under = list(dict.fromkeys(x for x in map(road_name, re.split(r"\s{2,}", r["FEATURES_DESC_006A"].strip())) if x and x != on))
            if len(r["FEATURES_DESC_006A"].rstrip()) >= 24 and len(under) > 1 and "train tracks" != under[-1]:
                under.pop()                     # the list cuts long entries short, so the last one may be half a word
            if code == "1065318":
                on, under = "Gowanus Expressway (I-278)", []
            keep.append((round(-dms(r["LONG_017"], 3), 5), round(dms(r["LAT_016"], 2), 5), int(r["YEAR_BUILT_027"]), int(round(num(r["STRUCTURE_LEN_MT_049"]) * 3.28084)),
                         int(num(r["YEAR_RECONSTRUCTED_106"])), (on or ("Ramp" if re.search(r"ramp|exit|entr|\bent\b|\bto\b|^fr(om)?\b|^fm\b", r["FACILITY_CARRIED_007"], re.I) else "Road bridge")) + (f" over {under[0]}" if under else ""), int(r["SERVICE_UND_042B"] in "56789")))
    keep.sort(key=lambda k: k[3])                # long ones are drawn last, on top
    x, y, built, length, redone, names, wet = map(list, zip(*keep))
    roads = []
    for r in list(sheet(CACHE / "nti.xlsx", 1))[1:]:
        if r.get("C") == "36" and r.get("D") == "61" and not re.search("Holland|Lincoln|Midtown Tunnel|Carey", r["B"]):
            roads.append({"name": {"34th Street Park Avenue Tunnel": "Park Avenue Tunnel", "First Avenue Near UN Plaza": "First Avenue Tunnel"}.get(r["B"], r["B"]), "t": 1, "c": "road", "y": 1951 if "Battery" in r["B"] else int(r["S"]), "f": int(float(r["AI"])), "toll": "free", "by": "Port Authority" if r["AA"] == "32" else "City", "ll": [round(float(r["N"]), 5), round(float(r["M"]), 5)]}
                         | ({"note": "First dug in the 1830s for a railroad. The federal list dates the road tunnel to 1919."} if "Park Avenue" in r["B"] else {}))
    write("crossings.json", {"big": big + roads, "shapes": shapes, "x": x, "y": y, "b": built, "f": length, "r": redone, "n": names})
    years = built + [b["y"] for b in big + roads]
    longest = max(range(len(length)), key=length.__getitem__)
    return {"records": seen["all"], "closed": seen["closed"], "parts": seen["parts"], "n": len(x), "big": len(big), "tunnels": sum(b["t"] for b in big + roads), "median": int(np.median(years)), "before1940": sum(v < 1940 for v in years), "since2000": sum(v >= 2000 for v in years),
            "total": len(years), "tolled": sum(b["toll"] in ("pa", "mta", "hh", "rock", "abb") for b in big), "over_water": sum(wet), "small_median": int(np.median(length)), "longest": [names[longest], length[longest], built[longest], [x[longest], y[longest]]]}


def metres_of(g):
    return float(shapely.length(shapely.transform(g, lambda c: c * [KX, KY])))


# ---------- public and affordable housing ----------
HOME_KINDS = ["nycha", "pact", "ml", "s8", "aff", "tax"]
# What each program is called on the map, by its column in the Furman Center's file. The first few decide which kind of housing a lot is.
HOME_PROGRAMS = [("Mitchell-Lama", ["ml"]), ("project-based Section 8", ["proj8", "lmsa", "202_8", "rad"]), ("federal housing for older or disabled people", ["202_8", "prac_202"]), ("other federal rent help", ["hud_proj_oth"]),
                 ("Low-Income Housing Tax Credit", ["lihtc4", "lihtc9"]), ("inclusionary zoning", ["inclus_hous"]), ("a City housing program", ["mfp", "hpd_oth", "tpt", "nep", "nrp", "plp", "8a", "year15", "lamp"]),
                 ("a federal housing loan", ["hud_fin_oth", "221d"]), ("tax exemption for affordable housing (420-c)", ["420c"]), ("421-a tax break", ["421a"]), ("J-51 tax break", ["j51"])]
INCOME_BANDS = ["extremely_low", "very_low", "low", "moderate", "middle"]


def home_name(s):
    """A readable name from a list in capitals, or nothing when it is a code rather than a name."""
    s = re.sub(r"\s+", " ", (s or "").replace("_", " ")).strip(" .")
    if not s or re.search(r"\.(FY|YR|HPO|HRP|HUD)|CONFIDENTIAL|LLC|\bL\.?P\b", s, re.I):
        return None
    s = " ".join(w if re.search(r"[a-z]", w) or re.fullmatch(r"[IVX]+|HDFC|NYCHA|UPACA|PSS|LES|[NSEW]\.?[EW]\.?", w) else re.sub(r"(^|[-(/&.])([a-z])", lambda m: m[1] + m[2].upper(), w.lower()) for w in s.split())
    s = re.sub(r"\b(\d+)(St|Nd|Rd|Th)\b", lambda m: m[1] + m[2].lower(), s)
    s = re.sub(r"\b(Ii|Iii|Iv|Vi|Vii|Viii|Ix|Xi|Xii|Nw|Sw|Ne|Se|Ii?i?[A-C])\b|\b\d+[a-h]\b", lambda m: m[0].upper(), s)
    return re.sub(r"(?<!^)\b(Of|The|And|At|For|On)\b", lambda m: m[0].lower(), s).replace("'", "\u2019").replace("\u2019S ", "\u2019s ")


def home_address(s):
    """'41-34 10 AVENUE' becomes '41-34 10th Avenue'. The hyphen in a Queens address is part of the number."""
    s = re.sub(r"^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)-(?=\d)", lambda k: f"{'JanFebMarAprMayJunJulAugSepOctNovDec'.index(k[1]) // 3 + 1}-", s or "") or "Address not listed"      # a spreadsheet took 4-34 for a date
    m = re.match(r"(\d+(?:-\d+)?[A-Za-z]?) (.+)", " ".join(s.split()))
    number, street = m.groups() if m else (None, s or "")
    street = re.sub(r"\b(\d+)(?= (St|Ave|Av|Rd|Pl|Dr|Street|Avenue|Road|Place|Drive|Terrace|Lane|Court)\b)", lambda k: ordinal(int(k[1])), " ".join(w.capitalize() if w.isupper() else w for w in street.split()))
    street = re.sub(r"\b(\d+)(St|Nd|Rd|Th)\b", lambda k: k[1] + k[2].lower(), street)
    return f"{number} {street}" if number else street


# Lots where tax records, and so the Furman Center's list, count too many or too few homes: the lots, and how many homes they really have together.
HOME_FIXES = {"Starrett City": (["3044520020", "3044350001", "3044520001", "3044520085", "3044520200"], 5881), "Edenwald": ([], 2039)}

def affordable():
    """Every lot with public or subsidized housing, in one kind each, and every building counted toward the City's housing plans since 2014."""
    furman = lambda f: list(csv.DictReader(open(CACHE / f, encoding="cp1252", newline="")))
    lots, plan, book = furman("subsidized_lots.csv"), [r for r in rows("hpd_affordable.csv")], list(rows("nycha_book.csv"))
    count = lambda v: int(num((v or "").replace(",", "")))
    book = [r for r in book if r["development"] not in ("RED HOOK I", "RED HOOK II", "DOUGLASS")]     # the same homes again, grouped the old way
    names = defaultdict(list)
    for r in furman("subsidized_programs.csv"):
        if home_name(r["project_name"]):
            names[r["ref_bbl"]].append((r["prog_ml"] != "1", r["data_nycha"] != "1", home_name(r["project_name"])))

    # NYCHA's own list of what it still runs, with apartments and residents from its data book
    codes = defaultdict(list)
    for r in book:
        for t in r["tds_"].replace("*", "").split(","):
            codes[t.strip().zfill(3)].append(r)
    devs, used = [], set()
    for f in load("nycha.geojson")["features"]:
        p, g = f["properties"], shapely.make_valid(shape(f["geometry"]))
        recs = [r for r in codes[(p["tds_num"] or "").zfill(3)] if id(r) not in used]
        used |= {id(r) for r in recs}
        assert recs, p["developmen"]
        c = shapely.point_on_surface(max(shapely.get_parts(g), key=lambda q: q.area))
        devs.append({"name": home_name(p["developmen"]), "n": sum(count(r["total_number_of_apartments"]) for r in recs), "people": sum(count(r["total_population"]) for r in recs), "b": min((int(r["completion_date"][:4]) for r in recs if r["completion_date"]), default=0),
                     "old": int("SENIOR" in p["program"]), "ll": [round(c.x, 5), round(c.y, 5)], "g": g})
    grounds = shapely.STRtree([d["g"].buffer(20 / KX) for d in devs])

    at = defaultdict(list)
    for r in plan:
        if r["latitude"] and r["bbl"]:
            at[r["bbl"]].append(r)
    P = {k: [] for k in "xynhkpbf"}
    combos, seen, held = {}, Counter(), []
    def add(x, y, n, total, kind, programs, built, name, addr, some):
        for k, v in zip("xynhkpbf", (round(x * 1e5), round(y * 1e5), n, total, HOME_KINDS.index(kind), combos.setdefault(programs, len(combos)), built, some)):
            P[k].append(v)
        held.append([name, addr])
    for r in lots:
        on = lambda *k: any(r["prog_" + c] == "1" for c in k)
        x, y, total = float(r["longitude"]), float(r["latitude"]), count(r["res_units"])
        ny = r["data_nycha"] == "1"
        if ny and (on("nycha_ph") or len(grounds.query(shapely.Point(x, y), predicate="within"))):
            if len(grounds.query(shapely.Point(x, y), predicate="within")):
                seen["nycha_lots"] += 1
                continue                                    # drawn from NYCHA's own map instead
        promised = sum(count(h["all_counted_units"]) for h in at.pop(r["bbl"], []))
        kind = ("pact" if ny else "ml" if on("ml") else "s8" if on("proj8", "202_8", "prac_202", "lmsa", "hud_proj_oth", "rad") else
                "aff" if promised or on("mfp", "lihtc4", "lihtc9", "hpd_oth", "tpt", "nep", "nrp", "plp", "8a", "inclus_hous", "year15", "lamp", "420c", "hud_fin_oth", "221d") else "tax" if on("421a", "j51") else None)
        if not kind or not total:
            seen["left_out"] += 1
            continue
        programs = tuple(i for i, (_, cs) in enumerate(HOME_PROGRAMS) if on(*cs))
        n = min(promised, total) if kind == "aff" and promised else total
        some = int(kind == "aff" and not promised and on("421a", "inclus_hous"))      # part of the building is likely at market rent, and we do not know how much
        named = min(names[r["bbl"]])[2] if names[r["bbl"]] and kind in ("pact", "ml", "s8") else None
        if r["standard_address"] == "120 Erskine Place":
            named = "Co-op City"
        named = {"Co-Op City (Riverbay)": "Co-op City"}.get(named, named)
        for fixed, (bbls, homes) in HOME_FIXES.items():
            if r["bbl"] in bbls:
                named = fixed
        if r["bbl"] == "1013730001":                        # one tax lot covers most of Roosevelt Island, subsidized or not
            n, total, some, named = 0, 0, 1, "Roosevelt Island, several buildings"
        add(x, y, n, total, kind, programs, count(r["year_built"]), named, home_address(r["standard_address"]), some)
    # Where a development's lots add up to more homes than it has, share out the real number. NYCHA's data book has the count for those it handed over.
    real = {k: v for k, (_, v) in HOME_FIXES.items()} | {home_name(r["development"]): count(r["total_number_of_apartments"]) for r in book}
    extra = [0] * len(held)
    for name, homes in real.items():
        its = [i for i, h in enumerate(held) if h[0] == name and (name in HOME_FIXES or P["k"][i] == 1)]
        listed = sum(P["n"][i] for i in its)
        if its and homes and (listed > 1.1 * homes or name in HOME_FIXES):
            for i in its:
                now = round(P["n"][i] * homes / listed)
                extra[i], P["n"][i], P["h"][i] = max(0, P["n"][i] - now), now, now
    tree = shapely.STRtree(shapely.points(np.array(P["x"]) / 1e5, np.array(P["y"]) / 1e5))
    for b, hs in at.items():                                # buildings too new or too small for the Furman Center's list
        x, y = num(hs[0]["longitude"]), num(hs[0]["latitude"])
        total, promised = sum(count(h["total_units"]) for h in hs), sum(count(h["all_counted_units"]) for h in hs)
        twins = [i for i in tree.query(shapely.Point(x, y), predicate="dwithin", distance=30 / KX) if P["k"][i] != 5 and abs(P["h"][i] - total) <= .1 * total]
        if twins or not promised:
            seen["twins"] += 1
            continue
        add(x, y, min(promised, total), total, "aff", (6,), 0, None, home_address(f"{hs[0]['house_number']} {hs[0]['street_name']}"), 0)
        seen["from_plan"] += 1

    # the City's own count since 2014, building by building
    H = {k: [] for k in ("x", "y", "n", "t", "y0", "new", "done", "addr", *INCOME_BANDS)}
    hidden = Counter()
    for r in sorted(plan, key=lambda r: -count(r["all_counted_units"])):
        n = count(r["all_counted_units"])
        if not r["latitude"]:
            hidden.update(rows=1, homes=n)
            continue
        for k, v in zip(H, (round(num(r["longitude"]) * 1e5), round(num(r["latitude"]) * 1e5), n, count(r["total_units"]), int(r["project_start_date"][:4]), int(r["reporting_construction_type"] == "New Construction"), int(bool(r["building_completion_date"])),
                            home_address(f"{r['house_number']} {r['street_name']}"), *(count(r[b + "_income_units"]) for b in INCOME_BANDS))):
            H[k].append(v)

    # share of each neighborhood's homes
    nta = load("nta.geojson")["features"]
    geoms = shapely.make_valid(np.array([shape(f["geometry"]) for f in nta]))
    L = np.array([[num(r["longitude"]), num(r["latitude"]), num(r["unitsres"])] for r in rows("lot_homes.csv") if r["longitude"]])
    where, all_homes = locate(geoms, L[:, 0], L[:, 1]), np.zeros(len(nta))
    np.add.at(all_homes, where[where >= 0], L[where >= 0, 2])
    for i, a in enumerate(locate(geoms, np.array(P["x"][:len(extra)]) / 1e5, np.array(P["y"][:len(extra)]) / 1e5)):
        all_homes[a] -= extra[i] if a >= 0 else 0       # the same tax records are the count of all homes
    tally = np.zeros((len(nta), 6))
    for xs, ys, ns, ks in ((np.array(P["x"]) / 1e5, np.array(P["y"]) / 1e5, P["n"], P["k"]), ([d["ll"][0] for d in devs], [d["ll"][1] for d in devs], [d["n"] for d in devs], [0] * len(devs))):
        for i, n, k in zip(locate(geoms, xs, ys), ns, ks):
            if i >= 0:
                tally[i, k] += n
    areas = {f["properties"]["nta2020"]: [int(v) for v in t] + [int(a)] for f, t, a in zip(nta, tally, all_homes) if a >= 1000}
    write("affordable.json", {"p": P, "names": held, "programs": [[HOME_PROGRAMS[i][0] for i in c] for c in combos], "nycha": [{k: v for k, v in d.items() if k != "g"} for d in devs], "plan": H, "areas": areas,
                              "grounds": {"type": "FeatureCollection", "features": [{"type": "Feature", "properties": {"i": i}, "geometry": geo(shapely.make_valid(shapely.simplify(d["g"], 2 / KX)))} for i, d in enumerate(devs)]}})
    homes = [sum(d["n"] for d in devs)] + [sum(n for n, k in zip(P["n"], P["k"]) if k == i) for i in range(1, 6)]
    bands = [sum(count(r[b + "_income_units"]) for r in plan) for b in INCOME_BANDS]
    boro = {"BX": "The Bronx", "BK": "Brooklyn", "MN": "Manhattan", "QN": "Queens", "SI": "Staten Island"}
    per_boro = {name: round(sum(sum(v[:5]) for a, v in areas.items() if a[:2] == k) / sum(v[6] for a, v in areas.items() if a[:2] == k), 4) for k, name in boro.items()}
    return {"homes": homes, "sites": [len(devs)] + [P["k"].count(i) for i in range(1, 6)], "all_homes": int(L[:, 2].sum()), "pct": round(100 * sum(homes[:5]) / (L[:, 2].sum() - sum(extra)), 1), "nycha_people": sum(d["people"] for d in devs), "some": sum(P["f"]), "seen": dict(seen),
            "plan": sum(count(r["all_counted_units"]) for r in plan), "plan_new": sum(count(r["all_counted_units"]) for r in plan if r["reporting_construction_type"] == "New Construction"), "bands": bands, "hidden": dict(hidden), "per_boro": per_boro, "asof": max(r["project_start_date"] for r in plan)[:10]}


# ---------- birds ----------
BIRD_GROUPS = ["Ducks, geese, and swans", "Herons, cormorants, and other waterbirds", "Shorebirds, gulls, and terns", "Hawks, eagles, and falcons", "Woodpeckers", "Pigeons, parakeets, hummingbirds, and others",
               "Warblers", "Sparrows and finches", "Other songbirds"]
BIRD_LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"
BIRD_LISTS = 20              # a month with fewer checklists than this says little about a place


# Where to crop a photo square when the middle would cut off the bird's head: 0 is the left or top edge, 1 the right or bottom.
BIRD_CROPS = {"Red-bellied Woodpecker": (.5, 0), "Swamp Sparrow": (.5, 0), "Orchard Oriole": (.5, 0), "Northern Harrier": (.5, 0), "Broad-winged Hawk": (.5, 0), "Yellow-breasted Chat": (0, .5), "Blue Grosbeak": (.5, 0), "Saltmarsh Sparrow": (.5, .2),
              "Northern Cardinal": (.5, .2), "Hairy Woodpecker": (.5, 0), "Nelson\u2019s Sparrow": (.2, .5), "Rusty Blackbird": (.5, 0)}


def bird_photo(bird, credit):
    """Crop the photo square, save it small, and return what the page needs to credit it."""
    from PIL import Image, ImageOps
    slug = re.sub(r"[^a-z]+", "-", bird["name"].lower().replace("\u2019", "")).strip("-")
    out = OUT / "birds" / f"{slug}.webp"
    out.parent.mkdir(exist_ok=True)
    img = Image.open(CACHE / "bird_photos" / (bird["latin"].lower().replace(" ", "-") + ".jpg")).convert("RGB")
    ImageOps.fit(img, (320, 320), Image.LANCZOS, centering=BIRD_CROPS.get(bird["name"], (.5, .5))).save(out, quality=74, method=6)
    by = html.unescape(re.sub(r"<[^>]+>", " ", re.sub(r"<(style|script).*?</\1>", "", credit["by"], flags=re.S)))
    link = re.search(r"https?://(?:www\.)?(\S+?)/?(?:\s|$)", by)
    by = re.sub(r"\s+", " ", re.sub(r"This picture was realized by|by using.*|No machine-readable author provided\.|assumed.*|User:|\(talk.*|https?://\S+", " ", by)).strip(" .,;")
    return {"f": slug, "by": by if 0 < len(by) <= 70 else (by[:67].rsplit(" ", 1)[0] + "\u2026" if by else link[1] if link else "Mdf"), "lic": credit["license"], "page": credit["page"].rsplit("/File:", 1)[1], "wiki": credit["article"].replace(" ", "_")}


def bird_group(order, family):
    if order == "Passeriformes":
        return 6 if family == "Parulidae" else 7 if family in ("Passerellidae", "Passeridae", "Fringillidae", "Calcariidae") else 8
    return {"Anseriformes": 0, "Gaviiformes": 1, "Podicipediformes": 1, "Suliformes": 1, "Pelecaniformes": 1, "Gruiformes": 1, "Charadriiformes": 2, "Accipitriformes": 3, "Falconiformes": 3, "Cathartiformes": 3, "Piciformes": 4}.get(order, 5)


def birds():
    """How often each kind of bird is reported at each birding place, by month, from eBird checklists."""
    spec = json.loads((ROOT / "scripts" / "bird_places.json").read_text())["places"]
    known = load("birds/_species.json")
    data = {name: load("birds/" + re.sub(r"[^a-z]+", "-", name.lower()).strip("-") + ".json") for name in spec}
    everywhere = Counter()
    for months in data.values():
        for m in months:
            everywhere.update(m["species"])
    is_kind = lambda k: known[k][0] and not re.search(r"\bsp\.|/| x |hybrid", known[k][0])
    places = []
    for name, months in data.items():
        places.append({"name": name, "ll": spec[name]["ll"], "lists": [m["lists"] for m in months], "kinds": [round(m["records"] / m["lists"], 1) if m["lists"] >= BIRD_LISTS else 0 for m in months],
                       "seen": [sum(map(is_kind, m["species"])) for m in months], "all": len({k for m in months for k in m["species"] if is_kind(k)})})
    # Owls are left out of the birds people can look up: they sit in one place all day, and crowds harm them. eBird hides many of them for the same reason.
    kept = []
    for k, n in everywhere.most_common():
        common, latin, order, family = known[k]
        if not is_kind(k) or order == "Strigiformes":
            continue
        share = [m["species"].get(k, 0) / m["lists"] if m["lists"] >= BIRD_LISTS else 0 for months in data.values() for m in months]
        regular = sum(max(share[i:i + 12]) >= .03 for i in range(0, len(share), 12))
        if regular >= 3 and n >= 150:                    # in more than one or two places: a single lost bird can draw hundreds of people
            # square roots keep small shares apart: 0 to 63, as one letter for each place and month
            kept.append({"name": common.replace("'", "\u2019"), "latin": latin, "g": bird_group(order, family), "s": "".join(BIRD_LETTERS[min(63, round(63 * math.sqrt(min(1, v))))] for v in share)})
    path = CACHE / "bird_photos" / "_credits.json"              # fetch.py gets the photos once this list exists, so a first build has none
    credits = json.loads(path.read_text()) if path.exists() else {}
    for b in kept:
        if b["latin"] in credits:
            b.update(bird_photo(b, credits[b["latin"]]))
    write("birds.json", {"groups": BIRD_GROUPS, "places": places, "birds": kept})
    lists = [sum(p["lists"][m] for p in places) for m in range(12)]
    month = [round(sum(p["kinds"][m] for p in places if p["kinds"][m]) / sum(1 for p in places if p["kinds"][m]), 1) for m in range(12)]
    return {"places": len(places), "kinds": sum(map(is_kind, everywhere)), "birds": len(kept), "owls": sum(known[k][2] == "Strigiformes" and bool(is_kind(k)) for k in everywhere), "lists": sum(lists), "records": sum(everywhere.values()), "month": month, "per_month": lists,
            "months_ok": sum(v > 0 for p in places for v in p["kinds"])}


# ---------- how the city grew ----------

GROWTH_STEPS = [1660, 1700, 1730, 1760, *range(1790, 2021, 10), 2025]
GROWTH_CELL = 50                      # metres
GROWTH_CODE = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789"      # first 29: dated by a record. Next 29: estimated
ATLAS = {"Manhattan": 1857, "Brooklyn": 1855}


def ohm_shape(e):
    """An area from OpenHistoricalMap, put together from its pieces."""
    line = lambda m: shapely.LineString([(p["lon"], p["lat"]) for p in m["geometry"] if p])
    area = lambda parts: shapely.union_all(shapely.get_parts(shapely.polygonize(shapely.get_parts(shapely.union_all(parts)).tolist()))) if parts else shapely.Polygon()
    if e["type"] == "way":
        return area([line(e)])
    parts = {True: [], False: []}
    for m in e["members"]:
        if m["type"] == "way" and len(m.get("geometry") or []) > 1:
            parts[m["role"] == "inner"].append(line(m))
    return area(parts[False]).difference(area(parts[True]))


def growth():
    """When each 50 metre square of the city was first built on, from four kinds of record.

    1. The year in the City's building file, and in its file of buildings torn down since the 1990s.
    2. The Landmarks Commission's researched dates, which replace the City's for about 35,000 older buildings.
    3. Insurance atlases of 1855 to 1915 traced by the New York Public Library. They prove a block was built up, but not since when.
    4. Where only an atlas, or one of the City's placeholder years (1899 to 1901), is known, an estimate: see `spread` below.
    """
    csv.field_size_limit(1 << 28)
    shapes = [(f["properties"]["boro"], shape(f["geometry"])) for f in json.loads((OUT / "nta.json").read_text())["features"]]
    boros = ["Manhattan", "Bronx", "Brooklyn", "Queens", "Staten Island"]
    land = [shapely.union_all([g.buffer(0) for b, g in shapes if b == n]) for n in boros]
    west, south, east, north = shapely.union_all(land).bounds
    my = lambda la: np.log(np.tan(np.pi / 4 + np.radians(la) / 2))
    dx = GROWTH_CELL / KX; dy = np.radians(dx)                            # square on the web map
    W, H = math.ceil((east - west) / dx), math.ceil((my(north) - my(south)) / dy)
    top = float(my(north))
    def cells(c):
        i, j = ((c[:, 0] - west) / dx).astype(int), ((top - my(c[:, 1])) / dy).astype(int)
        ok = (i >= 0) & (i < W) & (j >= 0) & (j < H)
        return np.where(ok, j * W + i, -1)
    NONE = 9999
    known, vague, atlas = np.full(W * H, NONE), np.full(W * H, NONE), np.full(W * H, NONE)

    def mark(grid, geoms, years):
        """Every cell a building touches gets the earliest year seen there."""
        g = shapely.segmentize(geoms, dx / 2)
        c, at = shapely.get_coordinates(g, return_index=True)
        k = cells(np.vstack([c, shapely.get_coordinates(shapely.centroid(geoms))]))
        y = np.concatenate([years[at], years[~shapely.is_empty(shapely.centroid(geoms))]])
        np.minimum.at(grid, k[k >= 0], y[k >= 0])

    researched = {r["bin"]: int(num(r["date_low"])) for r in rows("landmark_dates.csv") if 1640 <= num(r["date_low"]) <= 2025 and r["build_type"] != "Garage"}
    used = 0
    def take(src, year):
        nonlocal used
        while batch := list(islice(src, 40_000)):
            batch = [r for r in batch if r["feature_code"] == "2100" and r["the_geom"]]
            y = []
            for r in batch:
                fix = researched.get(r["bin"]); used += fix is not None
                y.append(fix or year(r))
            y = np.array(y)
            g = shapely.from_wkt(np.array([r["the_geom"] for r in batch], dtype=object))
            ph = (y >= 1899) & (y <= 1901) & np.array([r["bin"] not in researched for r in batch])
            for grid, on in ((known, (y > 0) & ~ph), (vague, ph)):
                if on.any():
                    mark(grid, g[on], y[on])
    fair = lambda r: y if 1650 <= (y := int(num(r["construction_year"]))) <= 2025 else 0
    take(rows("buildings.csv"), fair)
    take(rows("buildings_gone.csv"), fair)

    with zipfile.ZipFile(CACHE / "atlas_buildings.zip") as z:
        name = next(n for n in z.namelist() if n.endswith("building-inspector.csv"))
        A = [(int(r["validSince"]), r["geometry"]) for r in csv.DictReader(io.TextIOWrapper(z.open(name), "utf-8")) if r["type"] == "st:Building" and r["geometry"]]
    ag = shapely.make_valid(shapely.from_geojson(np.array([g for _, g in A], dtype=object)))
    mark(atlas, ag, np.array([y for y, _ in A]))

    # Cell centers, and the borough each is in.
    any_ = np.minimum(np.minimum(known, vague), atlas)
    idx = np.flatnonzero(any_ < NONE)
    lon = west + (idx % W + .5) * dx
    lat = np.degrees(2 * np.arctan(np.exp(top - (idx // W + .5) * dy)) - np.pi / 2)
    b = locate(np.array([g.buffer(60 / KX) for g in land]), lon, lat)
    idx, lon, lat, b = (v[b >= 0] for v in (idx, lon, lat, b))
    K, V, T = known[idx], vague[idx], atlas[idx]
    x, y = lon * KX, lat * KY
    far = lambda lo, la: np.hypot(x - lo * KX, y - la * KY)

    P = {int(r["year"]): [float(r[n]) for n in boros] for r in csv.DictReader((ROOT / "scripts" / "growth_population.csv").open())}
    people = lambda yr, k: float(np.interp(yr, sorted(P), [P[t][k] for t in sorted(P)]))
    est = np.full(len(idx), NONE)

    # Before the first atlases. Manhattan: Angel and Lamson-Hall (2014) measured 290 built-up hectares in 1800, growing 4% a year to 1840 and 1.5% after,
    # at about 200 people a hectare. Earlier areas come from that density and colonial counts. The town filled in from the Battery northward.
    colonial = ([1660, 1698, 1723, 1737, 1756, 1771, 1790], [1500, 4937, 7248, 10664, 13046, 21863, 33131])
    a = math.radians(29)
    order = {0: (x - -74.0155 * KX) * math.sin(a) + (y - 40.7015 * KY) * math.cos(a),
             # Brooklyn: outward from the Fulton ferry, and from the Grand Street ferry in Williamsburgh, which started later.
             2: np.minimum(far(-73.9950, 40.7033), far(-73.9670, 40.7155) + 1200)}
    grown = {0: lambda t: max(20, np.interp(t, *colonial) / 200) if t < 1800 else 290 * 1.04 ** (min(t, 1840) - 1800) * 1.015 ** max(0, t - 1840),
             2: lambda t: max(0, people(t, 2) - 4) if t >= 1790 else 0}           # the first 4,000 or so lived on farms
    for k, n in ((0, "Manhattan"), (2, "Brooklyn")):
        mine = np.flatnonzero((b == k) & (T <= ATLAS[n]))
        rank = np.argsort(np.argsort(order[k][mine])) / len(mine)
        final = grown[k](ATLAS[n])
        for t in reversed([t for t in GROWTH_STEPS if t < ATLAS[n]]):
            est[mine[rank < grown[k](t) / final]] = t
        est[mine] = np.minimum(est[mine], ATLAS[n])
    # From the atlases to 1900: squares spread outward from the oldest dated ones, at the pace each borough's population grew.
    from scipy.spatial import cKDTree
    first = np.minimum(K, est)
    for k in range(5):
        seed = np.flatnonzero((b == k) & (first <= 1870))
        mine = np.flatnonzero((b == k) & (first > 1900) & (np.minimum(V, T) <= 1901))
        gap = cKDTree(np.c_[x[seed], y[seed]]).query(np.c_[x[mine], y[mine]])[0]
        rank = np.argsort(np.argsort(gap, kind="stable")) / max(1, len(mine))
        p0, p1 = people(1857, k), people(1900, k)
        for t in (1900, 1890, 1880, 1870, 1860):
            est[mine[rank < (people(t, k) - p0) / (p1 - p0)]] = t
        est[mine] = np.minimum(est[mine], T[mine])
    late = (T < NONE) & (T > 1857)
    first = np.minimum(np.minimum(K, est), np.where(late, T, NONE))
    guess = est < K
    step = np.searchsorted(GROWTH_STEPS, first)
    ok = step < len(GROWTH_STEPS)
    idx, b, step, guess = idx[ok], b[ok], step[ok], guess[ok]
    n = len(GROWTH_STEPS)

    grid = np.full(W * H, -1); grid[idx] = step + n * guess
    text = "".join("." if v < 0 else GROWTH_CODE[v] for v in grid.tolist())
    packed_ = re.sub(r"(.)\1{3,}", lambda m: f"{m[1]}~{len(m[0])}~", text)     # runs as symbol~length~

    # ---------- lines, limits, and land made from water ----------
    year = lambda s: int(s[:4]) if s and re.match(r"\d{4}", s) else None
    lines = defaultdict(list)
    city = shapely.union_all(land).buffer(400 / KX)
    shapely.prepare(city)
    for e in load("growth_rail.json")["elements"]:
        t = e["tags"]; name = (t.get("name") or t.get("official_name") or "").strip().replace("Canarise", "Canarsie")
        if len(e["geometry"]) < 2 or t.get("service") or re.search(r"Yard|Lead|connector|Loop$", name):
            continue
        g = shapely.LineString([(p["lon"], p["lat"]) for p in e["geometry"]])
        if city.intersects(g):
            lines[name, year(t["start_date"]), year(t.get("end_date")) or 9999, 0 if t["railway"] == "subway" else 1].append(g)
    rail = []
    for (name, y0, y1, kind), gs in sorted(lines.items(), key=lambda v: (v[0][1], v[0][0])):
        g = shapely.simplify(shapely.line_merge(shapely.union_all(gs)), 12 / KX)
        rail.append({"type": "Feature", "properties": {"n": name or ("Transit line" if kind == 0 else "Railroad"), "y": y0, "e": y1, "k": kind}, "geometry": geo(g)})

    L = {e["id"]: shapely.make_valid(ohm_shape(e)) for e in load("growth_limits.json")["elements"] if e["id"] in (2780386, 2780387)}
    west_bronx = land[1].intersection(L[2780386]).buffer(-20 / KX).buffer(20 / KX)
    west_bronx = max(shapely.get_parts(west_bronx), key=shapely.area)
    pieces = [(1660, land[0]), (1874, west_bronx), (1895, land[1].difference(west_bronx.buffer(1 / KX))), (1898, shapely.union_all(land[2:]))]
    def tidy(g):        # close the slivers between neighborhoods, and leave out ponds and islets too small to outline
        g = shapely.make_valid(shapely.simplify(g.buffer(40 / KX, join_style=2).buffer(-40 / KX, join_style=2), 25 / KX))
        whole = [shapely.Polygon(p.exterior, [r for r in p.interiors if shapely.Polygon(r).area * KX * KY > 5e5]) for p in getattr(g, "geoms", [g]) if p.geom_type == "Polygon" and p.area * KX * KY > 5e4]
        return shapely.MultiPolygon(whole)
    limits = [{"type": "Feature", "properties": {"y": y}, "geometry": geo(tidy(g))} for y, g in pieces]

    today, shore = shapely.union_all(land), []
    # OpenHistoricalMap gives all of the land west of West Street one early date. Battery Park City's fill was finished in 1976.
    battery = shapely.Polygon([(-74.0162, 40.7045), (-74.0128, 40.7182), (-74.03, 40.7182), (-74.03, 40.7045)])
    for e in load("growth_shore.json")["elements"]:
        t = e["tags"]; end = year(t.get("end_date"))
        if not end or end > 2000 or (year(t.get("start_date")) or 0) > 1700:       # leaves out reservoirs and pools that came and went
            continue
        g = shapely.make_valid(ohm_shape(e)).intersection(today)
        for part, y in ((g.difference(battery), end), (g.intersection(battery), max(end, 1976))):
            if part.area * KX * KY > 8000:
                shore.append((y, part, t.get("name") or ""))
    shore.sort(key=lambda v: v[0])
    made = [{"type": "Feature", "properties": {"e": y} | ({"n": n_} if n_ else {}), "geometry": geo(shapely.simplify(g, 4 / KX))} for y, g, n_ in shore]

    ev = [{"y": int(r["year"]), "name": r["name"], "text": r["text"], "ll": [float(r["lon"]), float(r["lat"])]} for r in csv.DictReader((ROOT / "scripts" / "growth_events.csv").open(encoding="utf-8"))]
    count = [[int(((b == k) & (step == s)).sum()) for s in range(n)] for k in range(5)]
    write("growth.json", {"steps": GROWTH_STEPS, "w": W, "h": H, "west": west, "top": top, "dx": dx, "cells": packed_, "boros": boros, "count": count,
                          "people": [[y, *map(int, v)] for y, v in sorted(P.items())], "events": ev,
                          "rail": {"type": "FeatureCollection", "features": rail}, "limits": {"type": "FeatureCollection", "features": limits}, "shore": {"type": "FeatureCollection", "features": made}})
    total = np.cumsum(np.sum(count, axis=0))
    by = {str(y): round(100 * float(total[i]) / float(total[-1]), 1) for i, y in enumerate(GROWTH_STEPS)}
    return {"cells": len(idx), "km2": round(len(idx) * GROWTH_CELL ** 2 / 1e6), "estimated": round(100 * float(guess.mean()), 1), "share": by, "researched": used,
            "atlas": len(A), "made_km2": round(float(shapely.union_all([g for _, g, _ in shore]).area) * KX * KY / 1e6, 1)}


# ---------- where rain floods ----------
# The City's model at two strengths: about 2 inches in an hour with today's sea level, and nearly 4 with the sea of 2080.
# Depth classes: 1 is 4 inches to a foot, 2 is a foot or more, and 3 is not rain at all but land the ordinary high tide would reach by 2080.
# The folder also holds a smaller storm, but in a compressed format that open tools can't read.
STORMS = [("Moderate Flood (2.13 inches per hr) with Current", 2), ("Extreme Flood", 3)]      # file name, and how many depth classes
FLOOD_ZOOMS = {8: (10, 1000), 13: (2.5, 60)}         # tile zoom: how much to simplify, in metres, and the smallest patch to keep, in m2
FLOOD_BOX, FLOOD_PX = (-74.26, 40.49, -73.69, 40.92), 5          # the grid used for measuring, in metres
FLOOD_CELL = 5                                       # pixels to a square of the lookup grid, so 25 metres
FLOOD_CODE = "ABCDEFGHIJKLMNOP"


def flooding():
    """Tiles of each storm's flooding by depth, a coarse grid for lookups, and the share of each neighborhood's street length that floods."""
    import pyogrio, pyproj
    from PIL import Image, ImageDraw
    if not (CACHE / "stormwater").exists():
        zipfile.ZipFile(CACHE / "stormwater.zip").extractall(CACHE / "stormwater")
    to = pyproj.Transformer.from_crs(2263, 4326, always_xy=True)
    x0, y0, x1, y1 = FLOOD_BOX
    W, H = (int((x1 - x0) * KX / FLOOD_PX) // FLOOD_CELL * FLOOD_CELL, int((y1 - y0) * KY / FLOOD_PX) // FLOOD_CELL * FLOOD_CELL)
    grids, tiles, km2 = [], [], []
    for si, (name, classes) in enumerate(STORMS):
        gdb = next(p for p in (CACHE / "stormwater").rglob("*.gdb") if name in p.parent.name)
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            _, _, wkb, (kind,) = pyogrio.raw.read(gdb, columns=["Flooding_Category"])
        g = shapely.force_2d(shapely.from_wkb(wkb))
        g = shapely.transform(g, lambda c: np.column_stack(to.transform(c[:, 0], c[:, 1])))
        grid, have, areas = np.zeros((H, W), np.uint8), {}, []
        parts = {}
        for k in range(1, classes + 1):
            p = shapely.get_parts(g[[int(v) == k for v in kind]])
            a = metric_area(p)
            parts[k] = p, a
            areas.append(round(float(a.sum()) / 1e6, 1))
            im = Image.new("1", (W, H)); d = ImageDraw.Draw(im)
            px = lambda c: list(map(tuple, ((c - [x0, y1]) * [KX / FLOOD_PX, -KY / FLOOD_PX]).tolist()))
            for q in p[np.argsort(-a)]:                      # largest first, so a patch inside another's hole is drawn after the hole
                d.polygon(px(shapely.get_coordinates(q.exterior)), fill=1)
                for r in q.interiors:
                    d.polygon(px(shapely.get_coordinates(r)), fill=0)
            grid = np.where(np.asarray(im) & ((grid == 0) | (k == 2)), k, grid).astype(np.uint8)      # deep rain, then shallow rain, then tide
        km2.append(areas)
        for z, (tol, least) in FLOOD_ZOOMS.items():
            tw = TileWriter(OUT / f"flooding-{si}", "flooding", z)
            for k, (p, a) in parts.items():
                p = shapely.make_valid(shapely.simplify(p[a >= least], tol / KX))
                p = shapely.get_parts(p); p = p[shapely.get_type_id(p) == 3]
                lo, hi = shapely.total_bounds(p)[:2], shapely.total_bounds(p)[2:]
                n, tree = 2 ** z, shapely.STRtree(p)
                tx = lambda lon: int((lon + 180) / 360 * n)
                ty = lambda lat: int((1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n)
                north = lambda t: math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * t / n))))
                for i in range(tx(lo[0]), tx(hi[0]) + 1):              # cut at tile edges, since some patches run the length of a creek
                    for j in range(ty(hi[1]), ty(lo[1]) + 1):
                        e = 1e-7
                        box = (i / n * 360 - 180 + e, north(j + 1) + e, (i + 1) / n * 360 - 180 - e, north(j) - e)
                        near = p[tree.query(shapely.box(*box))]
                        cut = shapely.get_parts(shapely.clip_by_rect(near, *box)); cut = cut[(shapely.get_type_id(cut) == 3) & ~shapely.is_empty(cut)]
                        if len(cut):
                            tw.add([shapely.multipolygons(cut)], [{"d": k}])
            have[z], size = tw.finish()
            print(f"  storm {si} z{z}: {len(have[z])} tiles, {size / 1e6:.1f} MB")
        grids.append(grid); tiles.append(have)

    # The worst class in each 25-metre square, for both storms, as one letter. Rain counts ahead of tide.
    rank, back = np.array([0, 2, 3, 1], np.uint8), np.array([0, 3, 1, 2])
    deep = [back[rank[g].reshape(H // FLOOD_CELL, FLOOD_CELL, W // FLOOD_CELL, FLOOD_CELL).max((1, 3))] for g in grids]
    text = "".join(FLOOD_CODE[v] if v else "." for v in (deep[0] + 4 * deep[1]).ravel().tolist())
    text = re.sub(r"(.)\1{3,}", lambda m: f"{m[1]}~{len(m[0])}~", text)

    # Every street, looked at each 5 metres along its middle.
    st = shapely.line_merge(np.array([shape(f["geometry"]) for f in load("streets.geojson")["features"]]))
    metres = shapely.transform(st, lambda c: c * [KX, KY])
    size = shapely.length(metres); steps = np.maximum(1, np.round(size / 5).astype(int))
    at = shapely.get_coordinates(shapely.line_interpolate_point(metres[np.repeat(np.arange(len(st)), steps)], np.concatenate([(np.arange(n) + .5) * s / n for s, n in zip(size, steps)]))) / [KX, KY]
    c, r = ((at[:, 0] - x0) * KX / FLOOD_PX).astype(int).clip(0, W - 1), ((y1 - at[:, 1]) * KY / FLOOD_PX).astype(int).clip(0, H - 1)
    nta = json.loads((OUT / "nta.json").read_text())["features"]
    hood = locate(shapely.make_valid(np.array([shape(f["geometry"]) for f in nta])), at[:, 0], at[:, 1])
    pct = lambda v: round(100 * float(v.mean()), 1)
    wet = [g[r, c] for g in grids]
    shares = lambda on: [pct((wet[0][on] == 1) | (wet[0][on] == 2)), pct(wet[0][on] == 2), pct((wet[1][on] == 1) | (wet[1][on] == 2)), pct(wet[1][on] == 2), pct(wet[1][on] == 3)]
    by = {f["properties"]["nta"]: shares(hood == i) for i, f in enumerate(nta) if (hood == i).sum() >= 600}       # at least 3 km of street
    write("flooding.json", {"west": x0, "north": y1, "dx": FLOOD_PX * FLOOD_CELL / KX, "dy": FLOOD_PX * FLOOD_CELL / KY, "w": W // FLOOD_CELL, "h": H // FLOOD_CELL, "cells": text,
                            "by_nta": by, "tiles": tiles})      # by_nta: % of street length under rain water, and under a foot or more, for each storm, then % reached by the 2080 tide
    return {"km2": km2, "streets": shares(np.ones(len(at), bool)), "street_km": round(len(at) * 5 / 1000)}


# ---------- where people work ----------
JOB_DOTS = {8: 100, 12: 20}                          # tile zoom: jobs per dot
JOB_KINDS = [("Offices, finance, and media", (9, 10, 11, 12, 13, 14)), ("Health care and social services", (16,)), ("Shops, food, hotels, and arts", (7, 17, 18)),
             ("Schools and government", (15, 20)), ("Building, making, and moving things", (1, 2, 3, 4, 5, 6, 8)), ("Other services", (19,))]
BOROS_LIST = ["Manhattan", "Bronx", "Brooklyn", "Queens", "Staten Island"]
OUTSIDE = ["New Jersey", "Long Island", "Westchester and upstate New York", "Connecticut", "Other states"]


def jobs():
    """One dot for every few jobs, inside a building on the right block, and how many people go from each neighborhood to each other one."""
    import gzip
    csv.field_size_limit(1 << 28)
    table = lambda name: csv.DictReader(gzip.open(CACHE / f"jobs_{name}.csv.gz", "rt"))
    B = list(rows("census_blocks.csv")); ids = {b["geoid"]: i for i, b in enumerate(B)}
    shapes = shapely.make_valid(shapely.from_wkt(np.array([b["the_geom"] for b in B], dtype=object)))
    nta = json.loads((OUT / "nta.json").read_text())["features"]
    spot = shapely.get_coordinates(shapely.point_on_surface(shapes))
    tract = {f["properties"]["geoid"]: f["properties"]["nta2020"] for f in load("tracts.geojson")["features"]}
    code = {f["properties"]["nta"]: i for i, f in enumerate(nta)}
    hood = {g: code.get(tract.get(g[:11]), -1) for g in ids}

    # ---- dots ----
    rng = np.random.default_rng(2024)
    n_kind, block, kind, missing = np.zeros(len(JOB_KINDS), int), [], [], 0
    five = tuple("36" + c for c in ("005", "047", "061", "081", "085"))
    per_hood = np.zeros((len(nta), len(JOB_KINDS)), int)
    for r in table("ny_wac_S000_JT00"):
        if not r["w_geocode"].startswith(five):
            continue
        n = [sum(int(r[f"CNS{i:02}"]) for i in which) for _, which in JOB_KINDS]
        n_kind += n
        b = ids.get(r["w_geocode"])
        if b is None:
            missing += sum(n); continue
        per_hood[hood[r["w_geocode"]]] += n
        for k, v in enumerate(n):
            block += [b] * v; kind += [k] * v
    block, kind = np.array(block), np.array(kind)
    order = np.lexsort((kind, block)); step = min(JOB_DOTS.values())
    keep = order[rng.integers(step)::step]                       # every twentieth job, in order of block and kind, so both stay in proportion
    block, kind = block[keep], kind[keep]

    tree, on_block, n = shapely.STRtree(shapes), defaultdict(list), 0
    for g, _, high in building_batches():
        c = shapely.get_coordinates(shapely.centroid(g))
        pt, poly = tree.query(shapely.points(c), predicate="within")
        vol = metric_area(g) * high
        for i, b in zip(pt.tolist(), poly.tolist()):
            on_block[b].append((n + i, float(vol[i])))
        n += len(g)
    xy, want = spot[block].copy(), defaultdict(list)
    for mine in np.split(np.arange(len(block)), np.flatnonzero(np.diff(block)) + 1):
        if here := on_block.get(int(block[mine[0]])):
            w = np.array([v for _, v in here]); big = w >= .05 * w.max()       # a job is likelier in the block's larger buildings
            for d, b in zip(mine.tolist(), rng.choice(np.array([i for i, _ in here])[big], len(mine), p=w[big] / w[big].sum()).tolist()):
                want[b].append(d)
        else:                                                                 # a park or a rail yard: near the middle of the block
            xy[mine] += rng.normal(0, 12, (len(mine), 2)) / [KX, KY]
    n = 0
    for g, *_ in building_batches():
        for k in range(len(g)):
            if ds := want.get(n + k):
                x0, y0, x1, y1 = g[k].bounds
                got = np.empty((0, 2))
                while len(got) < len(ds):
                    p = rng.uniform((x0, y0), (x1, y1), (4 * len(ds) + 8, 2))
                    got = np.vstack([got, p[shapely.contains_xy(g[k], p[:, 0], p[:, 1])]])
                xy[ds] = got[:len(ds)]
        n += len(g)
    tiles, size = {}, 0
    shutil.rmtree(OUT / "jobs", ignore_errors=True)
    for z, per in JOB_DOTS.items():
        tiles[z], b = write_dots(OUT / "jobs", "jobs", xy[::per // step, 0], xy[::per // step, 1], kind[::per // step], z, rng)
        size += b
    print(f"jobs/            {size / 1e6:6.2f} MB in {sum(map(len, tiles.values()))} tiles")

    # ---- who goes where ----
    N = len(nta)
    od = np.zeros((N, N), int); away, into = np.zeros((N, len(OUTSIDE)), int), np.zeros((N, len(OUTSIDE)), int)
    lost = 0
    region = lambda g: 0 if g[:2] == "34" else 1 if g[:5] in ("36059", "36103") else 2 if g[:2] == "36" else 3 if g[:2] == "09" else 4
    for name in ("ny_od_main_JT00", "ny_od_aux_JT00", "nj_od_aux_JT00"):
        for r in table(name):
            w, h, v = r["w_geocode"], r["h_geocode"], int(r["S000"])
            cw, ch = w.startswith(five), h.startswith(five)
            if not (cw or ch):
                continue
            a, b = hood.get(h, -1) if ch else None, hood.get(w, -1) if cw else None
            if a == -1 or b == -1:
                lost += v
            elif cw and ch:
                od[a, b] += v
            elif ch:
                away[a, region(w)] += v
            else:
                into[b, region(h)] += v
    ok = [i for i, f in enumerate(nta) if f["properties"]["ok"] or od[i].sum() + od[:, i].sum() > 2000]
    write("jobs.json", {"kinds": [k for k, _ in JOB_KINDS], "per": JOB_DOTS, "outside": OUTSIDE, "hoods": [nta[i]["properties"]["nta"] for i in ok],
                        "od": od[np.ix_(ok, ok)].tolist(), "away": away[ok].tolist(), "into": into[ok].tolist(), "by_kind": per_hood[ok].tolist(), "tiles": tiles})
    boro = np.array([f["properties"]["boro"] for f in nta])
    held = per_hood.sum(1); residents = od.sum(1) + away.sum(1)
    total = int(n_kind.sum())
    return {"year": JOBS_YEAR, "n": total, "kinds": n_kind.tolist(), "unplaced": missing, "boro": {b: int(held[boro == b].sum()) for b in BOROS_LIST}, "workers": {b: int(residents[boro == b].sum()) for b in BOROS_LIST},
            "from_outside": round(100 * float(into.sum() / (into.sum() + od.sum())), 1), "same_hood": round(100 * float(np.trace(od) / residents.sum()), 1), "away": round(100 * float(away.sum() / residents.sum()), 1)}


# ---------- rats ----------
RATS_ZOOM, RATS_LEAST = 12, 20                     # tile zoom, and the fewest inspections that make a fair rate


def rats():
    """First-visit rat inspections: how often each area fails, month by month, and the latest result at every lot."""
    today = dt.date.fromisoformat(YEAR_END)
    start = dt.date.fromisoformat(RATS_FROM)
    months = (today.year - start.year) * 12 + today.month - start.month
    seen, by_month, last = set(), [[0, 0] for _ in range(months)], {}
    cells, hoods, nta = defaultdict(lambda: [0, 0]), defaultdict(lambda: [0, 0, 0]), json.loads((OUT / "nta.json").read_text())["features"]
    R = []
    for r in rows("rats.csv"):
        d = r["inspection_date"][:10]
        if not RATS_FROM <= d < YEAR_END or r["inspection_type"] != "Initial":       # a few dates are typing errors, years ahead
            continue
        key = (r["bbl"], d)
        if key in seen:                                       # the same visit, listed once per complaint
            continue
        seen.add(key)
        R.append((d, r["bbl"], 1 if "Rat Activity" in r["result"] else 2 if r["result"].startswith("Failed") else 0, float(r["longitude"]), float(r["latitude"])))
    at = locate(shapely.make_valid(np.array([shape(f["geometry"]) for f in nta])), np.array([r[3] for r in R]), np.array([r[4] for r in R]))
    year_ago = f"{today.year - 1}{YEAR_END[4:]}"
    n = [0, 0, 0]
    for (d, bbl, res, lon, lat), i in zip(R, at.tolist()):
        m = (int(d[:4]) - start.year) * 12 + int(d[5:7]) - start.month
        by_month[m][0] += 1; by_month[m][1] += res == 1
        c = cells[h3.latlng_to_cell(lat, lon, 9)]; c[0] += 1; c[1] += res == 1
        if d >= year_ago:
            n[res] += 1
            if i >= 0:
                hoods[nta[i]["properties"]["nta"]][res] += 1
        if bbl not in last or d > last[bbl][0]:
            last[bbl] = (d, res, lon, lat, m)
    feats = []
    for h, (a, b) in cells.items():
        if a >= RATS_LEAST:
            ring = [[round(y, 5), round(x, 5)] for x, y in h3.cell_to_boundary(h)]
            feats.append({"type": "Feature", "id": len(feats), "properties": {"n": a, "r": b}, "geometry": {"type": "Polygon", "coordinates": [ring + ring[:1]]}})
    L = list(last.values())
    lon, lat = np.array([v[2] for v in L]), np.array([v[3] for v in L])
    have, size = write_points(OUT / "rats", "rats", lon, lat, {"r": np.array([v[1] for v in L]), "m": np.array([v[4] for v in L])}, RATS_ZOOM, np.random.default_rng(9))
    print(f"rats/            {size / 1e6:6.2f} MB in {len(have)} tiles")
    write("rats.json", {"hex": {"type": "FeatureCollection", "features": feats}, "from": RATS_FROM, "to": YEAR_END, "months": by_month, "by_nta": hoods, "zoom": RATS_ZOOM, "tiles": have})
    return {"n": len(R), "year": n, "pct": round(100 * n[1] / sum(n), 1), "lots": len(L)}


# ---------- summer heat ----------
HEAT_CELL, HEAT_CODE = 50, "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"      # square size in metres; A is 26 degrees below the city's average


def heat():
    """How much hotter or cooler than the city's average each 50 metre square is on clear summer mornings, and heat risk by ZIP code."""
    import tifffile
    from scipy.ndimage import distance_transform_edt, map_coordinates
    west, south, east, north = -74.26, 40.49, -73.69, 40.92                 # the box the pictures were cut to
    nta = json.loads((OUT / "nta.json").read_text())["features"]
    G = shapely.make_valid(np.array([shape(f["geometry"]) for f in nta]))
    days, sum_mean = [], []
    for scene, ds in HEAT_DAYS.items():
        for day in ds.split():
            a = np.moveaxis(tifffile.imread(CACHE / f"heat_{scene}_{day}_02_T1.tif"), -1, 0)
            clear = (a[0] > 0) & (a[1] & 0b11111 == 0)                    # the first five flags are no data, haze, thin cloud, cloud, and shadow
            t = np.where(clear, (a[0] * .00341802 + 149 - 273.15) * 1.8 + 32, np.nan)
            if not days:
                H0, W0 = t.shape
                X, Y = np.meshgrid(west + (np.arange(W0) + .5) * (east - west) / W0, north - (np.arange(H0) + .5) * (north - south) / H0)
                land = shapely.contains_xy(shapely.union_all(G), X, Y)
            assert np.isfinite(t[land]).mean() > .9, (scene, day)
            sum_mean.append(float(np.nanmean(t[land]))); days.append(t - sum_mean[-1])
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        typical = np.nanmedian(np.array(days), 0)                         # the usual gap from the city's average, whatever that day's weather
    gap = ~np.isfinite(typical)                                            # a few bright roofs are taken for cloud every time, so use the closest reading
    assert (gap & land).sum() < 200, (gap & land).sum()
    print(f"  {int((gap & land).sum())} of {int(land.sum())} readings filled from next door")
    typical = typical[tuple(distance_transform_edt(gap, return_distances=False, return_indices=True))]
    typical -= float(typical[land].mean())

    # squares on the browser's own projection, so the picture lines up
    dx = HEAT_CELL / KX
    merc = lambda lat: math.log(math.tan(math.pi / 4 + lat * math.pi / 360))
    top, dy = merc(north), dx * math.pi / 180
    W, H = int((east - west) / dx), int((top - merc(south)) / dy)
    lon = west + (np.arange(W) + .5) * dx
    lat = np.degrees(2 * np.arctan(np.exp(top - (np.arange(H) + .5) * dy)) - math.pi / 2)
    x, y = np.meshgrid(lon, lat)
    v = map_coordinates(typical, [(north - y) / (north - south) * H0 - .5, (x - west) / (east - west) * W0 - .5], order=1, mode="nearest")
    hood = locate(G, x.ravel(), y.ravel()).reshape(H, W)
    code = np.clip(np.round(v), -26, 25).astype(int) + 26
    text = "".join(HEAT_CODE[c] if h >= 0 else "." for c, h in zip(code.ravel().tolist(), hood.ravel().tolist()))
    text = re.sub(r"(.)\1{3,}", lambda m: f"{m[1]}~{len(m[0])}~", text)
    by = {f["properties"]["nta"]: round(float(v[hood == i].mean()), 1) for i, f in enumerate(nta) if (hood == i).sum() >= 40}
    green = shapely.union_all([shapely.make_valid(shape(f["geometry"])) for f in load("parks.geojson")["features"] if f["geometry"] and num(f["properties"]["acres"]) >= 20])
    park = shapely.contains_xy(green, x, y) & (hood >= 0)

    risk = {r["zcta20"]: int(r["hvi"]) for r in rows("heat_risk.csv")}
    F = [f for f in load("zips.geojson")["features"] if f["properties"]["modzcta"] in risk]
    zg = coverage(shapely.make_valid(np.array([shape(f["geometry"]) for f in F])), 15)
    zips = [{"type": "Feature", "properties": {"zip": f["properties"]["modzcta"], "risk": risk[f["properties"]["modzcta"]], "pop": int(num(f["properties"]["pop_est"]) or 0)}, "geometry": geo(g)} for f, g in zip(F, zg)]
    write("heat.json", {"west": west, "top": top, "dx": dx, "w": W, "h": H, "cells": text, "by_nta": by, "zips": {"type": "FeatureCollection", "features": zips}})
    pop = [sum(z["properties"]["pop"] for z in zips if z["properties"]["risk"] == k) for k in range(1, 6)]
    on = v[hood >= 0]
    return {"days": len(days), "mean_f": round(float(np.mean(sum_mean))), "parks": round(float(v[park].mean()), 1), "hot_pct": round(100 * float((on >= 6).mean()), 1), "cool_pct": round(100 * float((on <= -8).mean()), 1), "risk_pop": pop}

# ---------- sidewalk sheds ----------
SHED_REPAIR = re.compile(r"\b(facade|façade|masonry|brick|parapet|re-?point|pointing|lintel|roof|exterior|stucco|cornice|waterproof|(building|bldg) envelope|fire escape|balcon|local law|fisp|terra|coping|chimney)", re.I)
SHED_REPORT = {"SAFE": 1, "SWARMP": 2, "UNSAFE": 3, "No Report Filed": 4}


def sheds():
    """Every sidewalk shed with a permit, and the likeliest reason for it from the building's other City records."""
    R, seen = [], set()
    for r in rows("sheds.csv"):
        if r["Job Number"] not in seen and float(r["Latitude Point"] or 0) > 40:       # one or two have no location
            seen.add(r["Job Number"]); R.append(r)
    on = dt.datetime.strptime(R[0]["Current Date"], "%m/%d/%Y").date()
    assert abs((on - dt.date.fromisoformat(SHEDS_ON)).days) < 45, "the list and the permits should be from about the same day"
    kinds, by_bin, by_lot, old, report = defaultdict(set), defaultdict(list), defaultdict(list), defaultdict(set), {}
    for j in rows("shed_jobs.csv"):
        kinds[j["job_filing_number"].split("-")[0]].add(j["job_type"])
    for p in rows("shed_permits.csv"):
        by_bin[p["bin"]].append(p); by_lot[p["bbl"]].append(p)
    for b in rows("shed_old_jobs.csv"):
        old[b["bin__"]].add(b["job_type"])
    for f in rows("shed_facades.csv"):
        k = (int(f["cycle"]), f["filing_date"] or f["submitted_on"])
        if f["bin"] not in report or k > report[f["bin"]][0]:
            report[f["bin"]] = (k, SHED_REPORT.get(f["current_status"] or f["filing_status"], 0))
    whole = lambda ps: any(kinds[p["job_filing_number"].split("-")[0]] for p in ps)      # a new building or a teardown
    D = {k: [] for k in ("lon", "lat", "why", "days", "feet", "report", "repair", "addr")}
    for r in R:
        b, ps = r["BIN Number"], by_bin[r["BIN Number"]]
        lot = by_lot[r["Borough Digit"] + r["Block"].zfill(5) + r["Lot"].zfill(4)]
        repair = any(SHED_REPAIR.search(p["job_description"]) for p in ps)
        why = 0 if r["activity"] == "Local Law 11" else 1 if whole(ps) or old[b] & {"NB", "DM"} or not ps and whole(lot) else 2 if repair else 3 if ps or old[b] else 4
        feet = int(float(r["Sidewalk Shed/Linear Feet"] or 0))
        for k, v in dict(lon=round(float(r["Longitude Point"]) * 1e5), lat=round(float(r["Latitude Point"]) * 1e5), why=why, days=int(r["Age"]), feet=feet if feet < 5000 else 0,      # one is two miles long, surely a typing error
                         report=report.get(b, (0, 0))[1], repair=int(repair), addr=f'{r["House Number"].strip()} {street_name(r["Street Name"].strip())}').items():
            D[k].append(v)
    nta = json.loads((OUT / "nta.json").read_text())["features"]
    at = locate(shapely.make_valid(np.array([shape(f["geometry"]) for f in nta])), np.array(D["lon"]) / 1e5, np.array(D["lat"]) / 1e5)
    days, why = np.array(D["days"]), np.array(D["why"])
    hoods = {nta[i]["properties"]["nta"]: [int((at == i).sum()), int(np.median(days[at == i])), int((days[at == i] > 730).sum())] for i in sorted(set(at.tolist()) - {-1})}
    write("sheds.json", {"on": on.isoformat(), "points": D, "by_nta": hoods})
    law = why == 0
    return {"n": len(R), "on": on.isoformat(), "miles": round(sum(D["feet"]) / 5280), "days": int(np.median(days)), "two_years_pct": round(100 * float((days > 730).mean()), 1),
            "why": np.bincount(why, minlength=5).tolist(), "why_days": [int(np.median(days[why == i])) for i in range(5)], "law_no_repair": int((law & (np.array(D["repair"]) == 0)).sum())}


# ---------- energy use in large buildings ----------
ENERGY_KINDS = ["Apartments", "Offices", "Schools", "Colleges and dormitories", "Hotels", "Hospitals", "Stores", "Warehouses and factories", "Other"]
ENERGY_KIND = {"Multifamily Housing": 0, "Office": 1, "Financial Office": 1, "K-12 School": 2, "College/University": 3, "Residence Hall/Dormitory": 3, "Hotel": 4, "Hospital (General Medical & Surgical)": 5,
               "Retail Store": 6, "Strip Mall": 6, "Supermarket/Grocery Store": 6, "Enclosed Mall": 6, "Wholesale Club/Supercenter": 6, "Automobile Dealership": 6,
               "Non-Refrigerated Warehouse": 7, "Refrigerated Warehouse": 7, "Distribution Center": 7, "Self-Storage Facility": 7, "Manufacturing/Industrial Plant": 7}
ENERGY_OK = (5, 1000)                      # thousands of BTU a square foot; outside this, the report is almost surely wrong


def energy():
    """Each large building's yearly energy use and efficiency score, on its outline and as one dot per report."""
    csv.field_size_limit(1 << 28)
    amount = lambda s: float(s) if s and s != "Not Available" else None
    good, reported = {}, set()
    for r in rows("energy.csv"):
        bins = sorted(set(re.findall(r"[1-5]\d{6}", r["nyc_building_identification"])))
        reported.update(bins)
        eui, total, area = amount(r["site_eui_kbtu_ft"]), amount(r["site_energy_use_kbtu"]), amount(r["property_gfa_calculated"])
        if bins and eui and total and area and ENERGY_OK[0] <= eui <= ENERGY_OK[1] and area >= 5000 and r["alert_energy_meter_has_less"] != "Possible Issue":
            good[r["property_id"]] = (r, bins, eui, total, area)
    # Several reports can cover one building, such as a campus and each hall in it. Keep the one about the fewest buildings, then the one covering the most space.
    pick = {}
    for pid, (_, bins, _, _, area) in good.items():
        for b in bins:
            pick[b] = min(pick.get(b, (1 << 30, 0, "")), (len(bins), -area, pid))
    shapes, names = {}, {}
    src = rows("buildings.csv")
    while batch := [r for r in islice(src, 50_000)]:
        for r in batch:
            if r["bin"] in reported and r["feature_code"] == "2100":
                shapes[r["bin"]] = r["the_geom"]; names[r["bin"]] = " ".join(r["name"].split())
    order = sorted(shapes)
    g = dict(zip(order, shapely.from_wkt(np.array([shapes[b] for b in order], dtype=object))))
    use = defaultdict(list)
    for b in order:
        if b in pick:
            use[pick[b][2]].append(b)
    D = {k: [] for k in ("lon", "lat", "eui", "score", "kind", "total")}
    index, extra = {}, []
    for pid, bs in sorted(use.items()):
        r, bins, eui, total, area = good[pid]
        c = shapely.get_coordinates(shapely.centroid(max((g[b] for b in bs), key=shapely.area)))[0]
        index[pid] = len(D["lon"])
        for k, v in dict(lon=round(c[0] * 1e5), lat=round(c[1] * 1e5), eui=round(eui), score=int(amount(r["energy_star_score"]) or 0), kind=ENERGY_KIND.get(r["largest_property_use_type"], 8), total=round(total / 1000)).items():
            D[k].append(v)
        fuel = [amount(r[k]) or 0 for k in ("electricity_use_grid_purchase", "natural_gas_use_kbtu", "district_steam_use_kbtu")]
        fuel.append(sum(amount(r[k]) or 0 for k in ("fuel_oil_1_use_kbtu", "fuel_oil_2_use_kbtu", "fuel_oil_4_use_kbtu", "fuel_oil_5_6_use_kbtu")))
        extra.append({"a": address(r["address_1"].split(",")[0].strip())[:60], "f": round(area), "m": round(amount(r["total_location_based_ghg"]) or 0), "b": len(bins),
                      "x": ",".join(str(round(100 * v / total)) for v in fuel), **({"q": 1} if r["estimated_values_energy"] == "Yes" else {})})
    tiles, geoms, props = TileWriter(OUT / "energy", "energy", TILE_ZOOM), [], []
    for b in order:
        name = {"n": names[b]} if names[b] else {}
        if b in pick:
            i = index[pick[b][2]]
            props.append({"i": i + 1, "e": D["eui"][i], "s": D["score"][i], "k": D["kind"][i], **extra[i], **name})
        else:
            props.append({"i": 0, **name})             # reported, but with no usable reading
        geoms.append(g[b])
    tiles.add(shapely.simplify(np.array(geoms), .4 / KX), props)
    have, size = tiles.finish()
    print(f"energy/          {size / 1e6:6.2f} MB in {len(have)} tiles")
    eui, score, kind = np.array(D["eui"]), np.array(D["score"]), np.array(D["kind"])
    # A campus and its halls can both be here, so for the biggest users count only reports that no other one overlaps.
    alone = sorted((good[p][3] for p, bs in use.items() if set(good[p][1]) & set(order) == set(bs)), reverse=True)
    homes = [t / u for r, _, _, t, _ in good.values() if r["largest_property_use_type"] == "Multifamily Housing" and (u := amount(r["multifamily_housing_total"]) or 0) >= 10]
    grades = [int(((score >= lo) & (score < hi)).sum()) for lo, hi in ((85, 101), (70, 85), (55, 70), (1, 55))]
    write("energy.json", {"points": D, "kinds": ENERGY_KINDS, "typical": [round(float(np.median(eui[kind == k]))) for k in range(len(ENERGY_KINDS))], "zoom": TILE_ZOOM, "tiles": have,
                          "grades": [[int(((score >= lo) & (score < hi) & (kind == k)).sum()) for lo, hi in ((85, 101), (70, 85), (55, 70), (1, 55))] for k in range(len(ENERGY_KINDS))]})
    return {"year": ENERGY_YEAR, "reports": len(eui), "buildings": sum(p["i"] > 0 for p in props), "blank": sum(p["i"] == 0 for p in props), "median": int(np.median(eui)),
            "home": round(float(np.median(homes)) / 1000), "grades": grades, "top5_pct": round(100 * sum(alone[:len(alone) // 20]) / sum(alone)), "estimated_pct": round(100 * sum("q" in x for x in extra) / len(extra))}


# ---------- sunlight ----------
SUN_CELL, SUN_FINE = 40, 10                 # metres on a side, and how many shadow steps fit across one
SUN_DAYS = [(6, 21), (5, 21), (4, 21), (3, 21), (2, 21), (1, 21), (12, 21)]      # from the longest day to the shortest. The 21sts of the other months mirror these.
SUN_AT = (40.71, -73.95)
LOW_FEET = 12


def sun_at(month, day, solar_minutes):
    """Where the sun is at a time by the sun's own clock, when noon is its highest point: angle above the horizon, and direction clockwise from north, in radians. js/layers/sun.js has the same."""
    g = 2 * math.pi / 365 * (dt.date(2026, month, day).timetuple().tm_yday - 1)
    tilt = .006918 - .399912 * math.cos(g) + .070257 * math.sin(g) - .006758 * math.cos(2 * g) + .000907 * math.sin(2 * g) - .002697 * math.cos(3 * g) + .00148 * math.sin(3 * g)
    turn, lat = math.radians(solar_minutes / 4 - 180), math.radians(SUN_AT[0])
    up = math.asin(math.sin(lat) * math.sin(tilt) + math.cos(lat) * math.cos(tilt) * math.cos(turn))
    return up, math.atan2(-math.cos(tilt) * math.sin(turn), math.sin(tilt) * math.cos(lat) - math.cos(tilt) * math.sin(lat) * math.cos(turn)) % (2 * math.pi)


def sun_block(job):
    """Hours of direct sun in one part of the city, on each of SUN_DAYS, as an average over the open ground in each square. Heights come with a margin on every side, for shadows cast from outside."""
    path, x0, y0, size, margin = job
    H = np.load(path, mmap_mode="r")
    a = np.zeros((size + 2 * margin,) * 2, np.int16)
    ya, xa = max(0, y0 - margin), max(0, x0 - margin)
    part = H[ya:y0 + size + margin, xa:x0 + size + margin]
    a[ya - y0 + margin:ya - y0 + margin + part.shape[0], xa - x0 + margin:xa - x0 + margin + part.shape[1]] = part
    top, cell, n = int(a.max()), SUN_CELL / SUN_FINE * 10, size // SUN_FINE              # heights are in tenths of a metre
    inner = slice(margin, margin + size)
    open_ground = a[inner, inner] == 0
    squares = lambda v: v.reshape(n, SUN_FINE, n, SUN_FINE).sum((1, 3))
    free, out = squares(open_ground), []
    for month, day in SUN_DAYS:
        lit = np.zeros((size, size), np.uint8)
        for m in range(SUN_STEP // 2, 1440, SUN_STEP):
            up, way = sun_at(month, day, m)
            if up <= 0:
                continue
            s, far, drop = a, 1, cell * math.tan(up)
            while far * drop < top and far < margin:                          # each pass doubles how far shadows have been carried
                dx, dy, d = round(far * math.sin(way)), round(-far * math.cos(way)), int(min(far * drop, 32000))
                t = np.full_like(s, -1)
                h, w = s.shape
                ys, xs = slice(max(0, dy), h + min(0, dy)), slice(max(0, dx), w + min(0, dx))      # the spot toward the sun
                t[slice(max(0, -dy), h + min(0, -dy)), slice(max(0, -dx), w + min(0, -dx))] = np.maximum(s[ys, xs], d - 1) - d
                s, far = np.maximum(s, t), far * 2
            lit += s[inner, inner] <= 0
        out.append(squares(lit * open_ground) * (SUN_STEP / 60) / np.maximum(free, 1))
    return x0 // SUN_FINE, y0 // SUN_FINE, np.where(free >= 8, np.array(out), np.nan)


SUN_STEP = 30                               # minutes


def sun():
    """Hours of direct sun on open ground on the 21st of each month, in 40 metre squares, from every building's shadow. Needs the building tiles."""
    from concurrent.futures import ProcessPoolExecutor
    from PIL import Image, ImageDraw
    from scipy.ndimage import distance_transform_edt
    csv.field_size_limit(1 << 28)
    west, south, east, north = -74.26, 40.49, -73.69, 40.92
    dx = SUN_CELL / KX
    merc = lambda lat: np.log(np.tan(math.pi / 4 + np.asarray(lat) * math.pi / 360))
    top, dy = float(merc(north)), dx * math.pi / 180
    W, H = int((east - west) / dx), int((top - float(merc(south))) / dy)
    heights, shapes, src = building_heights(), [], rows("buildings.csv")
    while batch := [r for r in islice(src, 50_000)]:
        g, owner = shapely.get_parts(shapely.from_wkt(np.array([r["the_geom"] for r in batch], dtype=object)), return_index=True)
        high = [next(heights) for _ in batch]
        for q, k in zip(g, owner.tolist()):
            rings = [shapely.get_coordinates(r) for r in (q.exterior, *q.interiors)]
            shapes.append((round(high[k] * 3.048), [np.column_stack([(c[:, 0] - west) / dx * SUN_FINE - .5, (top - merc(c[:, 1])) / dy * SUN_FINE - .5]).astype(np.float32) for c in rings]))
    shapes.sort(key=lambda s: s[0])                                              # tallest last, so it wins where outlines overlap
    img = Image.new("I", (W * SUN_FINE, H * SUN_FINE))
    draw = ImageDraw.Draw(img)
    for high, rings in shapes:
        for k, c in enumerate(rings):
            draw.polygon(c.ravel().tolist(), fill=0 if k else high)
    path = CACHE / "sun_heights.npy"
    np.save(path, np.asarray(img).astype(np.int16))
    del shapes, img, draw

    nta = json.loads((OUT / "nta.json").read_text())["features"]
    G = shapely.make_valid(np.array([shape(f["geometry"]) for f in nta]))
    x, y = np.meshgrid(west + (np.arange(W) + .5) * dx, np.degrees(2 * np.arctan(np.exp(top - (np.arange(H) + .5) * dy)) - math.pi / 2))
    hood = locate(G, x.ravel(), y.ravel()).reshape(H, W)
    size, margin = 100 * SUN_FINE, 300                                             # 4 km blocks, with shadows followed for at least 1.2 km
    n = size // SUN_FINE
    jobs = [(path, i * SUN_FINE, j * SUN_FINE, size, margin) for j in range(0, H, n) for i in range(0, W, n) if (hood[j:j + n, i:i + n] >= 0).any()]
    hours = np.full((len(SUN_DAYS), H + n, W + n), np.nan)
    with ProcessPoolExecutor(6) as pool:
        for i, j, v in pool.map(sun_block, jobs):
            hours[:, j:j + n, i:i + n] = v
    hours = hours[:, :H, :W]
    path.unlink()
    gap = np.isnan(hours[0])
    print(f"  {int((gap & (hood >= 0)).sum())} of {int((hood >= 0).sum())} squares are nearly all building, so they take the closest reading")
    near = tuple(distance_transform_edt(gap, return_distances=False, return_indices=True))
    hours = np.array([v[near] for v in hours])
    for k, v in enumerate(hours):
        code = np.round(v * 2).astype(int)
        text = "".join(HEAT_CODE[c] if h >= 0 else "." for c, h in zip(code.ravel().tolist(), hood.ravel().tolist()))
        write(f"sun-{k}.json", {"cells": re.sub(r"(.)\1{3,}", lambda m: f"{m[1]}~{len(m[0])}~", text)})
    by = {f["properties"]["nta"]: [round(float(v[hood == i].mean()), 1) for v in hours] for i, f in enumerate(nta) if (hood == i).sum() >= 40}
    land = hood >= 0
    write("sun.json", {"w": W, "h": H, "west": west, "top": round(top, 9), "dx": dx, "by_nta": by, "zoom": TILE_ZOOM,
                       "tiles": sorted(f"{p.parent.name}/{p.name.split('.')[0]}" for p in (OUT / "buildings" / str(TILE_ZOOM)).glob("*/*.pbf.gz"))})      # the outlines and heights the shadows are drawn from
    day = [round(sum(sun_at(*d, m)[0] > 0 for m in range(0, 1440)) / 60, 1) for d in SUN_DAYS]
    return {"squares": int(land.sum()), "city": [round(float(v[land].mean()), 1) for v in hours], "day": day,
            "dark_pct": [round(100 * float((v[land] < 2).mean()), 1) for v in hours], "low": LOW_FEET}


# ---------- housing violations ----------
UPKEEP_KINDS = {"heat": "Heat and water", "mold": "Mold and leaks", "pest": "Pests", "lead": "Lead paint", "fire": "Fire and gas safety", "wall": "Walls, floors, and windows", "else": "Everything else"}
UPKEEP_CODES = {"heat": "497 499 576 577 664 666 670 671 672 876 877 964 966 970", "mold": "507 550 583 807 850 883", "pest": "566 567 568 569 570 866 867 868 869 870",
                "lead": "614 615 616 617 618 619 620 621 622 623 624 625 626", "fire": "512 513 521 522 524 525 526 529 530 536 538 539 542 546 693 702 742 826 838 846 1042 1503",
                "wall": "501 502 503 504 506 508 509 790 791 801 802 804 806 808 809"}      # the housing department's own number for each kind of violation
COMPANY = re.compile(r"\d|\b(L ?L ?C|INC|INCORPORATED|CORP|CORPORATION|CO|COMPANY|LTD|L ?L?P|TRUST|H\.?D\.?F\.?C|HOUSING|REALTY|MANAGEMENT|MGMT|MGT|ASSOCIATES|ASSOC|PROPERTY|PROPERTIES|HOLDINGS?|GROUP|PARTNERS|OWNERS|"
                     r"CONDO|CONDOMINIUM|CHURCH|FUND|ENTERPRISES?|EQUITIES|DEVELOPMENT|CAPITAL|SERVICES|ESTATES?|UNIVERSITY|COLLEGE|HOSPITAL|SOCIETY|ALLIANCE|CITY|COOPERATIVE|TENANTS|APARTMENTS|INVESTORS|VENTURES|HOMES)\b")


def company_name(s):
    """A tidy company name, or nothing if it looks like a person's."""
    up = " ".join(s.upper().replace(".", "").split())
    if not COMPANY.search(up):
        return ""
    s = re.sub(r"\b(Llc|Llp|Lp|Hdfc|Ii|Iii|Iv|Usa|Ny|Nyc)\b", lambda m: m[1].upper(), re.sub(r"\bL L C\b", "LLC", up).title())
    return re.sub(r"(\d)(St|Nd|Rd|Th)\b", lambda m: m[1] + m[2].lower(), s).replace("'S", "’s").replace("'", "’")[:60]


def upkeep():
    """Hazardous housing violations still open: on each residential building's outline, and added up in hexagons and by neighborhood."""
    csv.field_size_limit(1 << 28)
    kind_of, keys = {c: k for k, v in UPKEEP_CODES.items() for c in v.split()}, list(UPKEEP_KINDS)
    found, latest = defaultdict(Counter), {}
    for p in sorted(CACHE.glob("upkeep_20*.csv")):
        for r in rows(p.name):
            c = found[r["buildingid"]]
            c[p.stem[-1]] += 1; c[kind_of.get(r["ordernumber"], "else")] += 1
            latest[r["buildingid"]] = max(latest.get(r["buildingid"], ""), r["inspectiondate"][:7])
    owner = defaultdict(dict)
    for r in rows("upkeep_owners.csv"):
        if r["registrationid"] != "0" and (n := company_name(r["corporationname"])):
            owner[r["registrationid"]].setdefault(r["type"], n)
    # Several records can share one building. Add them up, and name it after the one with the most homes.
    B, matched = {}, set()
    for r in sorted(rows("upkeep_buildings.csv"), key=lambda r: -num(r["legalclassa"]) - num(r["legalclassb"])):
        homes, c = int(num(r["legalclassa"]) + num(r["legalclassb"])), found.get(r["buildingid"], Counter())
        if (homes < 3 and not c) or len(r["bin"]) != 7 or r["bin"].endswith("000000"):
            continue
        matched.add(r["buildingid"])
        b = B.setdefault(r["bin"], {"u": 0, "c": Counter(), "id": int(r["buildingid"]), "a": address(f"{r['housenumber']} {r['streetname']}"), "public": r["managementprogram"] == "NYCHA", "own": owner.get(r["registrationid"], {}), "t": ""})
        b["u"] += homes; b["c"] += c; b["t"] = max(b["t"], latest.get(r["buildingid"], ""))
    total = sum(c["B"] + c["C"] for c in found.values())
    placed, lon, lat, bins = TileWriter(OUT / "upkeep", "upkeep", TILE_ZOOM), [], [], []
    src = rows("buildings.csv")
    while batch := [r for r in islice(src, 50_000)]:
        batch = [r for r in batch if r["feature_code"] == "2100" and r["bin"] in B]
        if not batch:
            continue
        g, props = shapely.from_wkt(np.array([r["the_geom"] for r in batch], dtype=object)), []
        for r in batch:
            b = B[r["bin"]]; c = b["c"]
            props.append({"u": b["u"], "a": b["a"], "j": b["id"]} | ({"p": 1} if b["public"] else {}) | {k: c[k] for k in ("B", "C", *keys) if c[k]}
                         | ({"t": b["t"]} if b["t"] else {}) | ({"o": b["own"]["CorporateOwner"]} if "CorporateOwner" in b["own"] else {}) | ({"g": b["own"]["Agent"]} if "Agent" in b["own"] and b["own"]["Agent"] != b["own"].get("CorporateOwner") else {}))
        xy = shapely.get_coordinates(shapely.centroid(g))
        lon += xy[:, 0].tolist(); lat += xy[:, 1].tolist(); bins += [r["bin"] for r in batch]
        placed.add(shapely.simplify(g, .4 / KX), props)
    have, size = placed.finish()
    print(f"upkeep/          {size / 1e6:6.2f} MB in {len(have)} tiles")

    # Rates use private buildings with three or more homes, which must register and are all on the list. Public housing is inspected in another way.
    fair = lambda b: b["u"] >= 3 and not b["public"]
    nta = json.loads((OUT / "nta.json").read_text())["features"]
    hood = locate(shapely.make_valid(np.array([shape(f["geometry"]) for f in nta])), lon, lat).tolist()
    cells, hoods, seen = defaultdict(Counter), defaultdict(Counter), set()
    for x, y, n, h in zip(lon, lat, bins, hood):
        b = B[n]
        if n in seen or not fair(b):
            continue
        seen.add(n)
        for box in (cells[h3.latlng_to_cell(y, x, 9)], hoods[nta[h]["properties"]["nta"]] if h >= 0 else Counter()):
            box.update(b["c"]); box["u"] += b["u"]; box["n"] += 1; box["clean"] += not b["c"]
    hexes = []
    for h, c in sorted(cells.items()):
        if c["u"] < 20:
            continue
        ring = [[round(b, 5), round(a, 5)] for a, b in h3.cell_to_boundary(h)]
        hexes.append({"type": "Feature", "id": len(hexes), "geometry": {"type": "Polygon", "coordinates": [ring + ring[:1]]}, "properties": {k: c[k] for k in ("u", "n", "clean", "B", "C", *keys) if c[k]}})
    every = [B[n] for n in seen]
    city, load_ = sum((b["c"] for b in every), Counter()), sorted((b["c"]["B"] + b["c"]["C"] for b in every), reverse=True)
    write("upkeep.json", {"kinds": UPKEEP_KINDS, "zoom": TILE_ZOOM, "tiles": have, "hex": {"type": "FeatureCollection", "features": hexes},
                          "by_nta": {k: {x: v[x] for x in ("u", "n", "clean", "B", "C", *keys)} for k, v in sorted(hoods.items()) if v["u"] >= 200}})
    homes = sum(b["u"] for b in every)
    return {"buildings": len(every), "homes": homes, "open": city["B"] + city["C"], "worst": city["C"], "all_open": total, "drawn": len(set(bins)), "unplaced": len(B) - len(set(bins)),
            "clean_pct": round(100 * sum(not b["c"] for b in every) / len(every), 1), "top5_pct": round(100 * sum(load_[:len(load_) // 20]) / sum(load_), 1),
            "per10": round(10 * (city["B"] + city["C"]) / homes, 2), "kinds": {k: city[k] for k in keys}, "from": UPKEEP_FROM, "to": UPKEEP_ON,
            "owned_pct": round(100 * sum(bool(b["own"]) for b in every) / len(every))}



# ---------- trash ----------
# The three files spell the same places differently. For each: the names in the district list, the number in the yearly files, and a plain name.
TRASH_STOPS = {
    "Reworld - Essex": (["Reworld – Essex"], "115", "Reworld Essex, Newark"),
    "91 St MTS": (["91st St. - MTS"], "181", "East 91st Street Marine Transfer Station"),
    "North Shore MTS": (["North Shore - MTS"], "148", "North Shore Marine Transfer Station"),
    "Hamilton MTS": (["Hamilton"], "54", "Hamilton Avenue Marine Transfer Station"),
    "Southwest MTS": (["Southwest MTS"], "376", "Southwest Brooklyn Marine Transfer Station"),
    "SITS": (["S.I.T.S."], "67", "Staten Island Transfer Station"),
    "WM - Harlem River": (["WM - Harlem River"], "101", "Harlem River Yard, Bronx"),
    "WM - Review": (["WM - Review"], "31", "Review Avenue Transfer Station, Queens"),
    "WM - Varick": (["WM - Varick"], "103", "Varick Avenue Transfer Station, Brooklyn"),
    "Tully": ([], "2", "Tully Environmental, Queens"),
    "American Recycling": (["American Recycling"], "367", "American Recycling, Queens"),
    "Regal": ([], "407", "Regal Recycling, Queens"),
    "SMR - BK": (["Sims - Bklyn"], None, "Sims recycling plant, Sunset Park"),
    "Sims - NJ": (["Sims - Jersey"], None, "Sims, Jersey City"),
    "Sims - BX": (["Sims - Bronx"], None, "Sims, Hunts Point"),
    "Sims - LIC": (["Sims - LIC"], None, "Sims, Long Island City"),
    "Pratt - SI": (["Visy SI"], None, "Pratt paper mill, Staten Island"),
    "59th St MTS": (["Visy 59th St."], None, "West 59th Street paper pier"),
    "SICF": (["Fresh Kills / SI Compost"], None, "Staten Island Compost Facility"),
    "MET-Denali": (["Metropolitan"], None, "Metropolitan Transfer Station, Bronx"),
    "WM - Elizabeth": (["WM - Elizabeth"], None, "Waste Management, Elizabeth"),
    "WM - A1 Yonkers": (["WM A1 Compaction - Yonkers"], None, "Waste Management, Yonkers"),
}
TRASH_ENDS = {"10": "Maplewood Landfill", "370": "Atlantic Waste Landfill", "403": "High Acres Landfill", "180": "Lee County Landfill", "616": "McKean County Landfill", "162": "Seneca Meadows Landfill",
              "345": "Keystone Landfill", "175": "Commonwealth Landfill", "100": "Fairless Landfill", "339": "Tullytown Landfill", "668": "Arrowhead Landfill",
              "115": "Reworld Essex", "65": "Reworld Delaware Valley", "237": "Reworld Niagara", "114": "Reworld Hempstead"}
STATES = {"NY": "New York", "NJ": "New Jersey", "PA": "Pennsylvania", "VA": "Virginia", "SC": "South Carolina", "AL": "Alabama"}


def trash():
    """The trip each district's trash takes: the first stop, then the landfill or the plant that burns it."""
    pop = Counter()
    for f in json.loads((OUT / "nta.json").read_text())["features"]:
        pop[{"MN": 1, "BX": 2, "BK": 3, "QN": 4, "SI": 5}[f["properties"]["nta"][:2]] * 100 + int(f["properties"]["nta"][2:4])] += f["properties"]["pop"]
    raw, sites, got = {r["label"]: r for r in rows("trash_stops.csv")}, {r["unique_id"]: r for r in rows("trash_ends.csv")}, {r["facility_id"]: r for r in rows("trash_received.csv")}
    assert {i for _, i, _ in TRASH_STOPS.values() if i} == set(got), "a transfer station is missing from the list"
    routes = list(rows("trash_routes.csv"))
    far = defaultdict(float)
    for r in routes:
        far[r["disposal_site_id"]] = max(far[r["disposal_site_id"]], num(r["miles_to_site"]))
    where = {"65": (-75.3865, 39.8265, "Chester", "PA")}                          # missing from the City's list of places
    where |= {k: (float(r["longitude"]), float(r["latitude"]), r["borough_city"], r["state"]) for k, r in sites.items()}
    ends, order = {}, []
    stops, alias = [], {}
    for label, (names, fid, name) in TRASH_STOPS.items():
        r = raw[label]
        x, y = map(float, re.findall(r"-?\d+\.\d+", r["point"]))
        s = {"name": name, "at": [round(x, 5), round(y, 5)], "address": f"{r['address']}, {r['city']}"}
        if fid:
            s["tons"] = round(num(got[fid]["facility_actual_tons_delivered"]))
            if got[fid]["facility_type"] == "MTS":
                s["barge"] = 1
            out, mine = [], [r for r in routes if r["facility_id"] == fid]
            day = sum(num(r["facility_tons_day_by_disposal"]) for r in mine)
            for r in sorted(mine, key=lambda r: -num(r["facility_tons_day_by_disposal"])):
                e = r["disposal_site_id"] if r["disposal_site_id"] in TRASH_ENDS else fid      # the plant in Newark burns what it receives
                lo, la, town, state = where[e]
                miles = num(r["miles_to_site"])
                if miles and miles < .9 * math.hypot((lo - x) * KX, (la - y) * 111320) / 1609.34:      # one trip to Alabama is listed as 24 miles
                    miles = far[e]
                share = num(r["facility_tons_day_by_disposal"]) / day
                if e not in ends:
                    ends[e] = {"name": TRASH_ENDS[e], "town": f"{town}, {STATES[state]}", "state": STATES[state], "burn": int(r["type_of_disposal_site"] == "WTE"), "at": [round(lo, 4), round(la, 4)], "tons": 0}
                    order.append(e)
                ends[e]["tons"] += share * s["tons"]
                out.append([order.index(e), round(share, 4), round(miles), {"RR": "rail", "T": "truck", "T/RR": "truck and rail"}.get(r["truck_or_rr"], "")])
            s["out"] = out
            s["burn"] = round(sum(o[1] for o in out if ends[order[o[0]]]["burn"]), 3)
        for n in names:
            alias[n] = len(stops)
        stops.append(s)
    tons = defaultdict(Counter)
    months = set()
    for r in rows("trash_tons.csv"):
        months.add(r["month"])
        cd = {"Manhattan": 1, "Bronx": 2, "Brooklyn": 3, "Queens": 4, "Staten Island": 5}[r["borough"]] * 100 + int(re.sub(r"\D", "", r["communitydistrict"]))
        tons[cd].update(refuse=num(r["refusetonscollected"]), paper=num(r["papertonscollected"]), mgp=num(r["mgptonscollected"]), food=num(r["resorganicstons"]), school=num(r["schoolorganictons"]))
    assert len(months) == 12 and len(tons) == 59, (len(months), len(tons))
    shapes = {int(f["properties"]["boro_cd"]): f for f in load("district_community.geojson")["features"]}
    G = coverage(shapely.make_valid(np.array([shape(f["geometry"]) for f in shapes.values()])), 12)
    geom, feats = dict(zip(shapes, G)), []
    for r in sorted(rows("trash_vendors.csv"), key=lambda r: r["districtcode"]):
        cd = int(r["districtcode"])
        parts = shapely.get_parts(geom[cd])
        p = shapely.point_on_surface(parts[np.argmax(shapely.area(parts))])
        c = tons[cd]
        feats.append({"type": "Feature", "id": cd, "properties": {"cd": cd, "pop": pop[cd], "at": [round(p.x, 5), round(p.y, 5)], **{k: round(v) for k, v in c.items()},
            "to": {k: alias[r[f"{q}_curb_pri"]] for k, q in (("refuse", "ref"), ("paper", "pap"), ("mgp", "mgp"), ("food", "org"))}, **({"back": alias[r["ref_curb_sec"]]} if r["ref_curb_sec"] else {})}, "geometry": geo(geom[cd])})
    E = [e | {"tons": round(e["tons"])} for e in (ends[k] for k in order)]
    write("trash.json", {"districts": {"type": "FeatureCollection", "features": feats}, "stops": stops, "ends": E})
    total, sent = sum((Counter(c) for c in tons.values()), Counter()), sum(s.get("tons", 0) for s in stops)
    trips = [(s["tons"] * o[1], o[2], o[3], ends[order[o[0]]]) for s in stops for o in s.get("out", [])]
    all_ = sum(total.values())
    return {"from": TRASH_FROM, "to": TRASH_TO, "year": TRASH_YEAR, "tons": {k: round(v) for k, v in total.items()}, "sent": sent,
            "burn_pct": round(100 * sum(t for t, _, _, e in trips if e["burn"]) / sent, 1), "miles": round(sum(t * m for t, m, _, _ in trips) / sent),
            "rail_pct": round(100 * sum(t for t, _, h, _ in trips if h == "rail") / sent, 1), "states": dict(Counter({s: round(100 * sum(t for t, _, _, e in trips if e["state"] == s) / sent, 1) for s in STATES.values()}).most_common()),
            "sorted_pct": round(100 * (1 - total["refuse"] / all_), 1), "pounds": round(2000 * total["refuse"] / sum(pop[c] for c in tons))}


# ---------- dogs ----------
DOG_BREEDS = [(r"pit bull|staffordshire", "Pit bull"), (r"^(french )?poodle", "Poodle"), (r"^dachshund", "Dachshund"), (r"pembroke|cardigan|^corgi", "Corgi"), (r"^jindo", "Jindo"), (r"french bulldog|bull dog, french", "French bulldog"),
              (r"^bulldog$|bull dog, english", "English bulldog"), (r"cattle ?dog", "Australian cattle dog"), (r"miniature schnauzer|schnauzer, miniature", "Miniature schnauzer"), (r"^shepard", "Shepherd mix, unspecified"),
              (r"^terrier( mix)?$", "Terrier mix, unspecified"), (r"^hound", "Hound mix, unspecified"), (r"australian shepherd|american shepherd", "Australian shepherd"), (r"^goldendoodle", "Goldendoodle"), (r"wheat[eo]n", "Wheaten terrier"),
              (r"^west high", "West Highland terrier"), (r"^cot[to]+n de", "Coton de Tulear"), (r"^collie, border", "Border collie"), (r"^bass?ett? hound", "Basset hound"), (r"jack russell|parson russell|^russell", "Jack Russell terrier"),
              (r"^labrador", "Labrador retriever"), (r"^yorkshire", "Yorkshire terrier"), (r"^german shepherd", "German shepherd"), (r"^cavalier", "Cavalier King Charles spaniel"), (r"^siberian", "Siberian husky"), (r"^shih tzu", "Shih tzu"), (r"^shiba", "Shiba inu")]
NO_NAME = re.compile(r"^(unknown|name|name not provided|none|no name|not provided|n/?a|na|unnamed|dog|puppy|tbd|test|x+|\W*|\.)$", re.I)


def dog_breed(raw):
    """One plain name for a breed and its mixes, or None if the license does not say."""
    if not raw or raw.lower() == "unknown":
        return None
    plain = re.sub(r"\s*(crossbreed|\bmix)\s*$", "", raw, flags=re.I).strip()
    for pattern, name in DOG_BREEDS:
        if re.search(pattern, plain, re.I):
            return name
    first, *rest = plain.split()
    return " ".join([first] + [w if w in ("Russell", "King", "Charles", "Highland") else w.lower() for w in rest])


def dogs():
    """Licensed dogs by ZIP code: how many, which breeds, and what they are called."""
    R, seen, twice = rows("dogs.csv"), set(), 0
    F = load("zips.geojson")["features"]
    home = {z.strip(): f["properties"]["modzcta"] for f in F for k in ("label", "zcta", "modzcta") for z in f["properties"][k].split(",")}
    n, breeds, names, lost = Counter(), defaultdict(Counter), defaultdict(Counter), 0
    allb, alln, known = Counter(), Counter(), 0
    for r in R:
        name = " ".join(r["animalname"].split()).upper()
        real = not NO_NAME.match(name)
        key = (name, r["breedname"], r["animalgender"], r["animalbirth"], r["zipcode"])
        if real and key in seen:                                                   # a license renewed during the year is listed twice
            twice += 1
            continue
        seen.add(key)
        z = home.get(r["zipcode"][:5])
        if not z or z == "99999":
            lost += 1
            continue
        n[z] += 1
        b = dog_breed(r["breedname"])
        if b:
            breeds[z][b] += 1; allb[b] += 1; known += 1
        if real:
            names[z][name.title()] += 1; alln[name.title()] += 1
    B, N = [b for b, _ in allb.most_common(40)], [x for x, _ in alln.most_common(100)]
    G = coverage(shapely.make_valid(np.array([shape(f["geometry"]) for f in F])), 12)
    feats = []
    for f, g in zip(F, G):
        z, people = f["properties"]["modzcta"], int(num(f["properties"]["pop_est"]) or 0)
        if z == "99999":
            continue
        parts = shapely.get_parts(g)
        p = shapely.point_on_surface(parts[np.argmax(shapely.area(parts))])
        d = {"zip": z, "pop": people, "n": n[z], "at": [round(p.x, 5), round(p.y, 5)]}
        if people >= MIN_POP:
            d["rate"] = round(1000 * n[z] / people, 1)
        if n[z] >= 100:
            d["known"] = sum(breeds[z].values())
            d["breeds"] = [breeds[z][b] for b in B]
            d["names"] = [names[z][x] for x in N]
            d["top"] = sorted(((c, x) for x, c in names[z].items()), key=lambda t: (-t[0], -alln[t[1]]))[:5]
            d["top"] = [[x, c] for c, x in d["top"]]
        feats.append({"type": "Feature", "id": int(z), "properties": d, "geometry": geo(g)})
    runs = [f for f in load("dog_runs.geojson")["features"] if f["geometry"] and f["properties"].get("featurestatus", "Active") == "Active"]
    rg = shapely.make_valid(np.array([shape(f["geometry"]) for f in runs]))
    pts = shapely.get_coordinates(shapely.point_on_surface(rg)).tolist()
    write("dogs.json", {"zips": {"type": "FeatureCollection", "features": feats}, "breeds": [[b, allb[b]] for b in B], "names": [[x, alln[x]] for x in N],
        "runs": sorted([(f["properties"]["name"] or "Dog run").strip(), round(x, 5), round(y, 5), int("off" in (f["properties"].get("dog_area_type") or "").lower())] for f, (x, y) in zip(runs, pts))})
    people = sum(f["properties"]["pop"] for f in feats)
    return {"year": DOGS_YEAR, "n": sum(n.values()), "known": known, "twice": twice, "lost": lost, "runs": len(runs), "rate": round(1000 * sum(n.values()) / people, 1), "kinds": len(allb)}


# ---------- streets named for people ----------
HONOR_TAGS = [      # words to look for in each biography, in the order the site lists them
    ("September 11", r"9/11|September 11|Sept\. 11|World Trade Center|Ground Zero|Twin Towers"),
    ("Police, fire, and rescue", r"(?i)\b(police officer|NYPD|police department|detective|firefighters?|fire ?fighters?|FDNY|fire department|paramedics?|EMTs?)\b"),
    ("Military service", r"\b([Vv]eterans?|U\.?S\.? Army|Army|Navy|Marines?|Marine Corps|Air Force|Coast Guard|World War|WWII|WWI|WW II|Vietnam War|Korean War|[Aa]rmed [Ff]orces|killed in action)\b"),
    ("Religious life", r"(?i)\b(pastor|reverend|rev\.|rabbi|church|parish|monsignor|priest|synagogue|bishop|deacon|imam|mosque|temple|congregation|nun)\b"),
    ("Music, art, and writing", r"(?i)\b(musicians?|singers?|actors?|actress|artists?|poets?|authors?|jazz|composers?|rappers?|hip[- ]hop|punk|rock band|vocalists?|dancers?|playwrights?|painters?|novelists?|songwriters?|salsa|orchestra|filmmakers?)\b"),
    ("Sports", r"(?i)\b(baseball|basketball|athletes?|athletics|boxers?|boxing|football|little league|soccer|softball|coach|coached|olympics?|tennis)\b"),
    ("Teaching and schools", r"(?i)\b(teachers?|taught|principal|educators?|professors?|school board)\b"),
    ("Business", r"(?i)\b(businessman|businesswoman|entrepreneurs?|restaurants?|small business|store owner|shop owner|founded .{0,40}(store|bakery|company))\b"),
]


def honors():
    """Places the City Council named after someone or something: where, when, and why."""
    out, seen = [], set()
    tidy = lambda s: " ".join((s or "").replace("\u00a0", " ").replace('""', '"').split())
    curly = lambda s: re.sub(r'"', "\u201d", re.sub(r'(^|[\s(])"', "\\1\u201c", s)).replace("'", "\u2019")
    def mend(s):                                        # some entries were saved with the wrong alphabet: "\u201a\u00c4\u00f4" for an apostrophe
        def fix(m):
            try:
                return m[0].encode("mac_roman").decode("utf-8")
            except UnicodeError:
                return m[0]
        return re.sub(r"[^\x00-\x7f]{2,}", fix, s or "")
    for name in ("corners", "streets"):
        got = [f for i in range(4) if (CACHE / f"honors_{name}_{i}.geojson").exists() for f in load(f"honors_{name}_{i}.geojson")["features"]]
        for f in got:
            r = {k: mend(v) if isinstance(v, str) else v for k, v in f["properties"].items()}
            g = shape(f["geometry"])
            key = (tidy(r["new_name"]), tidy(r["limits"]))
            if key in seen:
                continue
            seen.add(key)
            why = tidy(r["biographical_information"])
            if re.match(r"(?i)awaiting", why):
                why = ""
            she, he = len(re.findall(r"(?i)\b(she|her|hers)\b", why)), len(re.findall(r"(?i)\b(he|his|him)\b", why))
            tags = sum(1 << i for i, (_, rx) in enumerate(HONOR_TAGS) if re.search(rx, why[:340]) or len(re.findall(rx, why)) > 1)     # in the opening, or more than once
            if len(why) > 340:                              # keep whole sentences, and never cut after an initial or a title
                cut = max((m.end() for m in re.finditer(r"(?<![A-Z])(?<!\b(?:Dr|Mr|St|Jr|Sr|Lt))(?<!\bMrs)(?<!\bRev)(?<!\bSgt)[.!?][\u201d\"]?(?= [A-Z0-9])", why[:340])), default=0)
                why = why[:cut] if cut > 90 else why[:320].rsplit(" ", 1)[0] + "\u2026"
            p = shapely.get_coordinates(shapely.line_interpolate_point(max(shapely.get_parts(g), key=shapely.length), .5, normalized=True) if g.geom_type != "Point" else g)[0]
            row = {"n": curly(key[0]), "b": curly(why), "x": round(p[0], 5), "y": round(p[1], 5), "t": dt.datetime.fromtimestamp(r["enactment_date"] / 1000, dt.timezone.utc).year, "w": 0 if she > he else 1 if he > she else 2, "k": tags,
                   "a": curly(tidy(r["present_name"])), "l": curly(key[1])}
            if g.geom_type != "Point":
                row["g"] = [np.round(shapely.get_coordinates(q), 5).tolist() for q in shapely.get_parts(shapely.simplify(g, 1.5 / KX))]
            out.append(row)
    out.sort(key=lambda r: r["n"].lower())
    write("honors.json", {"tags": [t for t, _ in HONOR_TAGS], **{k: [r[k] for r in out] for k in "nbxytwkal"}, "g": {i: r["g"] for i, r in enumerate(out) if "g" in r}})
    who = Counter(r["w"] for r in out)
    dec = Counter(r["t"] // 10 * 10 for r in out)
    return {"n": len(out), "she": who[0], "he": who[1], "neither": who[2], "she_pct": round(100 * who[0] / (who[0] + who[1]), 1), "since2000_pct": round(100 * sum(n for y, n in dec.items() if y >= 2000) / len(out)),
            "no_bio": sum(not r["b"] for r in out), "decades": dict(sorted(dec.items())), "tags": {t: sum(r["k"] >> i & 1 for r in out) for i, (t, _) in enumerate(HONOR_TAGS)},
            "she_by": {"before": [sum(r["w"] == k and r["t"] < 2000 for r in out) for k in (0, 1)], "since": [sum(r["w"] == k and r["t"] >= 2020 for r in out) for k in (0, 1)]}, "to": max(r["t"] for r in out)}


# ---------- landmarks ----------
STYLES = [("Renaissance and Beaux-Arts", "renaissance|beaux"), ("Italianate and Second Empire", "italianate|second empire"), ("Neo-Grec", "neo-grec"), ("Romanesque and Queen Anne", "romanesque|queen anne"),
          ("Federal and Greek Revival", r"^federal|greek revival|^transitional.*greek"), ("Colonial Revival", "colonial|neo-georgian|neo-federal|georgian"), ("Tudor and Gothic", "tudor|gothic|medieval"), ("Art Deco and modern", "deco|modern|international|art nouveau")]


LATE_DISTRICTS = {"Beverley Square West Historic District": 2025, "Ditmas Park West Historic District": 2025}      # designated in November 2025, and not yet in the file of outlines


def landmarks():
    """Every building the Landmarks Preservation Commission protects, and the historic districts, landmark sites, and parks they belong to."""
    csv.field_size_limit(1 << 28)
    key = lambda s: re.sub(r"[^a-z0-9]|(?<=extension)s|(?<=distric)t", "", s.lower().replace("beverley", "beverly"))
    blank = lambda s: "" if s.strip() in ("0", "", "None", "Not determined", "Undetermined") else " ".join(s.split()).replace("'", "\u2019")
    to = pyproj.Transformer.from_crs(2263, 4326, always_xy=True)
    ll = lambda g: g if shapely.bounds(g)[0] < 0 else shapely.transform(g, lambda c: np.column_stack(to.transform(c[:, 0], c[:, 1])))
    feats, D, year_of = [], [], {}
    for f in load("landmark_districts.geojson")["features"]:
        p = f["properties"]
        n = re.sub(r"Distric\b", "District", p["area_name"]).replace("'", "\u2019")
        year_of[key(p["area_name"])] = (n, int(p["desdate"][:4]))
        feats.append((0, n, int(p["desdate"][:4]), p["lp_number"], ll(shape(f["geometry"]))))
    for n, y in LATE_DISTRICTS.items():
        if key(n) not in year_of:
            year_of[key(n)] = (n, y); D.append(n)
    seen = set()
    for f in load("landmark_sites.geojson")["features"]:
        p = f["properties"]
        if p["lpc_sitest"] not in ("Designated", "Amended", "Moved"):
            continue
        feats.append((1, blank(p["lpc_name"]), int(p["desdate"][:4]), p["lpc_lpnumb"], ll(shape(f["geometry"])))); seen.add(p["lpc_lpnumb"])
    for f in load("landmark_scenic.geojson")["features"]:
        p = f["properties"]
        feats.append((2, blank(p["scen_lm_na"]), int(p["desdate"][:4]), p["lp_number"], ll(shape(f["geometry"]))))
    inside = {}
    for r in rows("landmark_records.csv"):
        if r["last_actio"].startswith("DESIGNATED") and num(r["latitude"]):
            inside.setdefault(r["lp_number"], [blank(r["lm_name"]), round(num(r["longitude"]), 5), round(num(r["latitude"]), 5), int(r["desdate"][:4])])
    site_year = {}
    for k, n, y, lp, g in feats:
        if k:
            site_year.setdefault(key(n), y)

    B, lost = {}, Counter()
    for r in rows("landmark_buildings.csv"):
        d = r["hist_dist"]; own = blank(r["lm_new"]) or blank(r["lm_orig"])
        inn = year_of.get(key(d))
        if not inn and d not in ("Individual Landmark", "Scenic Landmark"):
            lost[d] += 1
        style = blank(r["style_prim"]).lower()
        s = next((i for i, (_, rx) in enumerate(STYLES) if re.search(rx, style)), len(STYLES))
        kind = 2 if d == "Scenic Landmark" else 1 if own else 0
        y = inn[1] if inn and kind == 0 else site_year.get(key(r["lm_orig"].replace("'", "\u2019"))) or site_year.get(key(own)) or (inn[1] if inn else 0)
        b = {"k": kind, "s": s, "a": blank(r["des_addres"]).split(" (")[0][:70], "d": blank(r["date_combo"]), "r": re.sub(r" \(or\) ", " or ", blank(r["arch_build"]))[:80], "z": blank(r["style_prim"])[:60], "n": own or ("" if ":" in r["build_nme"] else blank(r["build_nme"]))[:80], "h": inn[0] if inn else "", "y": y}
        if r["build_type"] != "Garage" or r["bin"] not in B:
            B[r["bin"]] = b
    tiles, lon, lat, st, bins, main, boro = TileWriter(OUT / "landmarks", "landmarks", TILE_ZOOM), [], [], [], set(), 0, Counter()
    src = rows("buildings.csv")
    while batch := [r for r in islice(src, 50_000)]:
        for r in batch:
            if r["feature_code"] == "2100":
                main += 1; boro[r["bin"][:1]] += 1
        batch = [r for r in batch if r["bin"] in B and r["feature_code"] == "2100"]
        if not batch:
            continue
        g = shapely.from_wkt(np.array([r["the_geom"] for r in batch], dtype=object))
        xy = shapely.get_coordinates(shapely.centroid(g))
        lon += np.round(xy[:, 0], 5).tolist(); lat += np.round(xy[:, 1], 5).tolist(); st += [B[r["bin"]]["s"] for r in batch]; bins |= {r["bin"] for r in batch}
        tiles.add(shapely.simplify(g, .4 / KX), [{k: v for k, v in B[r["bin"]].items() if v != "" and (v or k in "ks")} for r in batch])
    have, size = tiles.finish()
    print(f"landmarks/       {size / 1e6:6.2f} MB in {len(have)} tiles; districts not matched: {dict(lost)}")
    G = shapely.make_valid(shapely.simplify(np.array([f[4] for f in feats]), 1.5 / KX))
    order = sorted(range(len(feats)), key=lambda i: (feats[i][0] == 1, -shapely.area(G[i])))       # small ones last, on top
    write("landmarks.json", {"styles": [n for n, _ in STYLES] + ["Other, or not recorded"], "zoom": TILE_ZOOM, "tiles": have, "all": json.loads((OUT / "age.json").read_text())["tiles"], "x": lon, "y": lat, "s": st, "inside": sorted(inside.values()),
        "areas": {"type": "FeatureCollection", "features": [{"type": "Feature", "id": j, "properties": {"k": feats[i][0], "n": feats[i][1], "y": feats[i][2], "lp": feats[i][3][3:]}, "geometry": geo(G[i])} for j, i in enumerate(order)]}})
    base = {re.sub(r" Extensions?.*$", "", f[1]) for f in feats if f[0] == 0} | set(D)
    per = Counter(b[:1] for b in bins)
    decades = Counter((k, y // 10 * 10) for k, _, y, _ in {(f[0], f[3], f[2], 0) for f in feats})
    return {"buildings": len(bins), "all": main, "pct": round(100 * len(bins) / main, 1), "districts": len(base), "areas": sum(f[0] == 0 for f in feats), "sites": len(seen), "scenic": sum(f[0] == 2 for f in feats), "inside": len(inside), "no_outline": D,
            "own": sum(B[b]["k"] == 1 for b in bins), "boro_pct": [round(100 * per[c] / boro[c], 1) for c in "12345"], "styles": [sum(s == i for s in st) for i in range(len(STYLES) + 1)],
            "decades": {str(d): [decades[k, d] for k in (0, 1, 2)] for d in range(1960, 2030, 10)}}


# ---------- parking tickets ----------
TICKET_KINDS = [("clean", "Street cleaning", "21"), ("meter", "Meters and time limits", "32 34 37 38 39 42 44 69 28 65 86"), ("sign", "No parking, standing, or stopping", "10 11 13 14 16 17 20 22 23 24 25 26 27 30 31 54 58 63 64 68 81 89"),
                ("hydrant", "Fire hydrants", "40"), ("double", "Double parking", "46 47 15"), ("bus", "Bus stops and lanes", "18 19 43 12"), ("walk", "Crosswalks, sidewalks, and bike lanes", "48 50 51 52 53 67 98"), ("paper", "Stickers and plates", "70 71 72 73 74 75 76 83 87")]
TICKET_BORO = {"NY": 1, "MN": 1, "BX": 2, "Bronx": 2, "K": 3, "Kings": 3, "BK": 3, "Q": 4, "Qns": 4, "QN": 4, "R": 5, "Rich": 5, "ST": 5}


def tickets():
    """Parking tickets on each block. A ticket names its street and both cross streets by code, and the City's street network says where those meet."""
    kind = {c: k for k, _, v in TICKET_KINDS for c in v.split()}
    at, segs, line, called = defaultdict(set), defaultdict(dict), {}, {}
    for street, code, also, _, sid, a, b, _, _, paths in load("lion.json"):
        for c in (code, (also or "").strip()):
            if c and len(c.strip()) == 6:
                at[a].add(c); at[b].add(c)
                if paths:
                    segs[c][sid] = (a, b)
        called.setdefault(code, street)
        if paths:
            line.setdefault(sid, shapely.multilinestrings([p for p in paths if len(p) > 1]))
    where = lambda r: (b, b + r["s1"].zfill(5), *sorted((b + r["s2"].zfill(5), b + r["s3"].zfill(5)))) if (b := str(TICKET_BORO.get(r["b"], ""))) else None
    K, H = defaultdict(Counter), defaultdict(Counter)
    for r in rows("tickets_kinds.csv"):
        if w := where(r):
            K[w][kind.get(r["v"].lstrip("0"), "else")] += int(r["n"])
    hour = lambda r: int(r["h"]) % 12 + (12 if r["p"] == "P" else 0) if r["h"].isdigit() and int(r["h"]) <= 12 and r["p"] in ("A", "P") else None
    for r in rows("tickets_hours.csv"):
        if (w := where(r)) and (h := hour(r)) is not None:
            H[w][h] += int(r["n"])

    def path(s1, s2, s3):
        S = segs.get(s1, {})
        nodes = {x for ab in S.values() for x in ab}
        A, Z = ({x for x in nodes if c in at[x]} for c in (s2, s3))
        if not A or not Z:
            return None
        next_to = defaultdict(list)
        for sid, (p, q) in S.items():
            next_to[p].append((q, sid)); next_to[q].append((p, sid))
        for start, end in ((A - Z, Z), (A, Z - A)):
            queue, been = [(x, ()) for x in sorted(start)], set(start)
            for x, way in queue:                               # fewest pieces of street from one corner to the other
                if way and x in end:
                    return way
                for y, sid in sorted(next_to[x]) if len(way) < 8 else ():
                    if y not in been or y in end:
                        been.add(y); queue.append((y, (*way, sid)))
        return None

    owner, blocks, found, total = {}, [], 0, 0
    for w, c in sorted(K.items(), key=lambda t: (-sum(t[1].values()), t[0])):
        n = sum(c.values()); total += n
        way = path(*w[1:])
        if not way or sum(shapely.length(line[s]) for s in way) * 95_000 > 900:
            continue
        found += n
        free = [s for s in way if s not in owner]
        if free:
            i = len(blocks); blocks.append({"segs": free, "at": w, "c": Counter(), "h": Counter()})
            for s in free:
                owner[s] = i
        share = Counter()                                     # blocks can overlap where a street ends partway along, so split those tickets by length
        for s in way:
            share[owner[s]] += shapely.length(line[s])
        whole = sum(share.values())
        for i, m in share.items():
            for k, v in c.items():
                blocks[i]["c"][k] += v * m / whole
            for k, v in H[w].items():
                blocks[i]["h"][k] += v * m / whole
    say = lambda c: street_name(called.get(c, "").strip())
    geoms, props, cells = [], [], defaultdict(Counter)
    for b in blocks:
        c = {k: round(v) for k, v in b["c"].items() if round(v)}
        if not c:
            continue
        g = shapely.line_merge(shapely.unary_union([line[s] for s in b["segs"]]))
        n, busy = sum(c.values()), b["h"].most_common(1)
        p = {"n": n, "s": say(b["at"][1])} | c
        x, y = say(b["at"][2]), say(b["at"][3])
        if x and y and x != y:
            p |= {"a": x, "b": y}
        if busy and n >= 30:
            p |= {"h": busy[0][0], "hp": round(100 * busy[0][1] / sum(b["h"].values()))}
        geoms.append(g); props.append(p)
        lo, la = shapely.get_coordinates(shapely.line_interpolate_point(max(shapely.get_parts(g), key=shapely.length), .5, normalized=True))[0].tolist()
        cells[h3.latlng_to_cell(la, lo, 9)].update(c | {"n": n, "blocks": 1})
    out = TileWriter(OUT / "tickets", "tickets", TILE_ZOOM)
    out.add_lines([shapely.multilinestrings(list(shapely.get_parts(g))) for g in geoms], props)
    have, size = out.finish()
    print(f"tickets/         {size / 1e6:6.2f} MB in {len(have)} tiles, {len(geoms)} blocks, {found / total:.1%} placed")
    hexes = []
    for h, c in sorted(cells.items()):
        ring = [[round(b, 5), round(a, 5)] for a, b in h3.cell_to_boundary(h)]
        hexes.append({"type": "Feature", "id": len(hexes), "geometry": {"type": "Polygon", "coordinates": [ring + ring[:1]]}, "properties": dict(c)})
    codes = Counter()
    by, cam, hours, days = Counter(), Counter(), defaultdict(lambda: [0] * 24), defaultdict(lambda: [0] * 7)
    for r in rows("tickets_times.csv"):
        k, n = kind.get(r["v"].lstrip("0"), "else"), int(r["n"])
        if r["a"] == "V" or r["v"].lstrip("0") in ("36", "7", "5", "90", "57", "95"):      # speed, red light, and other driving tickets
            cam["driving"] += n; continue
        if r["a"] == "M":
            cam["bus"] += n; continue
        by[k] += n; codes[r["v"].lstrip("0")] += n
        if (h := hour(r)) is not None:
            hours[k][h] += n
        if r["d"]:
            days[k][int(r["d"])] += n
    ids = [k for k, _, _ in TICKET_KINDS] + ["else"]
    pct = lambda k: [round(float(q)) for q in np.percentile([p["n"] if k == "n" else p[k] for p in props if k in p], [40, 65, 82, 94])]
    hpct = lambda k: [round(float(q)) for q in np.percentile([f["properties"][k] for f in hexes if f["properties"].get(k)], [30, 55, 75, 90])]
    write("tickets.json", {"kinds": {k: n for k, n, _ in TICKET_KINDS} | {"else": "Everything else"}, "zoom": TILE_ZOOM, "tiles": have, "hours": {k: hours[k] for k in ids}, "days": {k: days[k] for k in ids},
                           "block_q": {k: pct(k) for k in ("n", *ids)}, "hex_q": {k: hpct(k) for k in ("n", *ids)}, "hex": {"type": "FeatureCollection", "features": hexes}})
    top = sorted(zip(props, geoms), key=lambda t: -t[0]["n"])[:12]
    n = sum(by.values())
    per_block = sorted((p["n"] for p in props), reverse=True)
    nta = json.loads((OUT / "nta.json").read_text())["features"]
    tree, busiest = shapely.STRtree([shape(f["geometry"]) for f in nta]), sorted(zip(props, geoms), key=lambda t: -t[0]["n"])[:len(props) // 100]
    boros = Counter(nta[i[0]]["properties"]["boro"] for _, g in busiest if len(i := tree.query(shapely.centroid(g), predicate="within")))
    return {"n": n, "year": TICKETS_YEAR, "top1_manhattan_pct": round(100 * boros["Manhattan"] / len(busiest)), "kinds": {k: by[k] for k in ids}, "codes": codes.most_common(8), "placed": round(found), "placed_pct": round(100 * found / n), "blocks": len(props), "bus_cameras": cam["bus"], "driving_cameras": cam["driving"], "a_day": round(n / 365),
            "top1_pct": round(100 * sum(per_block[:len(per_block) // 100]) / sum(per_block), 1), "median": int(np.median(per_block)),
            "top": [[p["s"], p.get("a", ""), p.get("b", ""), p["n"], max((k for k in ids if k in p), key=lambda k: p[k]), *np.round(shapely.get_coordinates(shapely.centroid(g))[0], 4).tolist()] for p, g in top]}


# ---------- lead in tap water ----------

def tap():
    """Lead in tap water by ZIP code, from tests residents asked for. Each home counts once per test, by the higher of its first two samples."""
    F = load("zips.geojson")["features"]
    home = {z.strip(): f["properties"]["modzcta"] for f in F for k in ("label", "zcta", "modzcta") for z in f["properties"][k].split(",")}
    by, years, drop = defaultdict(Counter), defaultdict(Counter), 0
    first = after = 0
    for r in rows("tap.csv"):
        v = [num(r[k]) for k in ("lead_first_draw_mg_l", "lead_1_2_minute_flush_mg_l") if r[k] != ""]
        if not v:
            drop += 1; continue
        top = max(v)
        c = {"n": 1, "any": top > 0, "five": top > .005, "over": top > .015}
        years[r["date_collected"][:4]].update(c)
        if len(v) == 2 and top > .015:
            first += v[0] > .015; after += v[1] > .015
        z = home.get(r["zipcode"][:5])
        if z and z != "99999":
            by[z].update(c)
    G = coverage(shapely.make_valid(np.array([shape(f["geometry"]) for f in F])), 12)
    feats = [{"type": "Feature", "id": int(z), "properties": {"zip": z, **{k: int(by[z][k]) for k in ("n", "any", "five", "over")}}, "geometry": geo(g)} for f, g in zip(F, G) if (z := f["properties"]["modzcta"]) != "99999"]
    write("tap.json", {"zips": {"type": "FeatureCollection", "features": feats}, "years": {y: [int(c[k]) for k in ("n", "any", "five", "over")] for y, c in sorted(years.items())}})
    t = sum(years.values(), Counter())
    return {"n": t["n"], "from": min(years), "to": max(years), "any_pct": round(100 * t["any"] / t["n"], 1), "five_pct": round(100 * t["five"] / t["n"], 1), "over_pct": round(100 * t["over"] / t["n"], 1), "over": t["over"], "over_first": first, "over_after": after, "dropped": drop}


def outdoor(places):
    """Which restaurants may put tables outside: 1 on the sidewalk, 2 in the roadway, 3 both. Matched by building, then by name."""
    from difflib import SequenceMatcher
    plain = lambda s: " ".join(sorted(re.sub(r"\b(the|inc|llc|corp|restaurant|cafe|bar|nyc|ltd|co)\b", " ", re.sub(r"[^a-z0-9 ]", "", unicodedata.normalize("NFD", s.lower()))).split()))
    here, out, lost = defaultdict(list), Counter(), []
    for i, r in places:
        here[r["bin"]].append((i, plain(r["dba"]), plain(r["dba"]).replace(" ", "")))
    for r in rows("outdoor.csv"):
        if r["license_status"] != "Issued":
            continue
        names = [n for n in (plain(r["assumed_name_s"]), plain(r["business_legal_name"])) if n]
        best = max(((max(max(SequenceMatcher(None, a, n).ratio(), SequenceMatcher(None, b, n.replace(" ", "")).ratio()) for n in names), i) for i, a, b in here[r["bin"]]), default=(0, 0)) if names else (0, 0)
        if best[0] >= .6:
            out[best[1]] |= 1 if r["license_type"] == "Sidewalk" else 2
        else:
            lost.append(r["assumed_name_s"] or r["business_legal_name"])
    return out, lost


# ---------- home sales ----------
def sales():
    """What homes sold for: typical prices by neighborhood and year since 2016, and the last three years of sales on each building's outline."""
    kind_of = {c: k for k, v in SALES_KINDS.items() for c in v}
    kinds = list(SALES_KINDS)
    lots = {str(int(float(r["bbl"]))): (float(r["longitude"]), float(r["latitude"])) for r in rows("sales_lots.csv") if r["latitude"] and r["bbl"]}
    condo = {r["condo_key"]: (r["condo_billing_bbl"], r["condo_base_bbl"]) for r in rows("sales_condos.csv")}
    unit = {r["unit_bbl"]: r["condo_key"] for r in rows("sales_units.csv")}
    base = lambda a: " ".join(a.split(",")[0].split())
    known, R, dropped, seen = {}, [], Counter(), set()
    for name in [f"sales_{y}.csv" for y in range(2016, 2026)] + ["sales_new.csv"]:
        for r in rows(name):
            k, price = kind_of[r["c"][:2]], int(float(r["sale_price"]))
            if price < (100_000 if k in ("one", "two") else 50_000):                      # too low to be a price between strangers
                dropped["low"] += 1; continue
            own = f"{r['borough']}{int(r['block']):05}{int(r['lot']):04}"
            key = (own, r["address"], price, r["sale_date"])
            if key in seen:
                dropped["twice"] += 1; continue
            seen.add(key)
            bill = next((b for b in condo.get(unit.get(own), ()) if b in lots), own)
            at = (float(r["longitude"]), float(r["latitude"])) if r.get("latitude") and float(r["latitude"]) > 40 else lots.get(bill) or known.get(own) or known.get((r["borough"], r["block"], base(r["address"])))
            if at:
                known.setdefault(own, at); known.setdefault((r["borough"], r["block"], base(r["address"])), at)
            R.append({"k": k, "p": price, "d": r["sale_date"][:10], "at": at, "lot": bill, "own": own, "a": base(r["address"]), "f": int(num((r["sqft"] or "").replace(",", ""))), "y": int(num(r["year_built"])), "group": (r["borough"], r["block"], price, r["sale_date"])})
    # Several homes sold together are each listed at the price of the whole group, so none of them says what one home costs.
    size = Counter(r["group"] for r in R)
    dropped["together"] = sum(size[r["group"]] > 1 for r in R)
    R = [r for r in R if size[r["group"]] == 1]
    dropped["nowhere"] = sum(r["at"] is None for r in R)
    R = [r for r in R if r["at"]]
    nta = json.loads((OUT / "nta.json").read_text())["features"]
    hood = locate(shapely.make_valid(np.array([shape(f["geometry"]) for f in nta])), [r["at"][0] for r in R], [r["at"][1] for r in R]).tolist()
    cpi = {}
    for a in (2016, 2021):
        for x in json.loads((CACHE / f"prices_{a}.json").read_text())["Results"]["series"][0]["data"]:
            if x["value"] != "-" and x["period"] != "M13":
                cpi.setdefault(x["year"], []).append(float(x["value"]))
    late = [v for y, v in cpi.items() if y == "2026"][0]
    rise = float(np.mean(late)) / float(np.mean(cpi["2016"]))
    years, recent = [str(y) for y in range(2016, 2026)], lambda r: r["d"] >= SALES_FROM
    by, city, boro = defaultdict(lambda: defaultdict(list)), defaultdict(list), defaultdict(list)
    for r, h in zip(R, hood):
        if h < 0:
            continue
        for k in ("all", r["k"]):
            for t in [r["d"][:4]] * (r["d"] < "2026") + ["now"] * recent(r):
                by[nta[h]["properties"]["nta"]][k, t].append(r["p"]); city[k, t].append(r["p"])
                if t == "now":
                    boro[k, nta[h]["properties"]["boro"]].append(r["p"])
    med = lambda v: int(round(float(np.median(v)), -3))
    hoods = {}
    for n, v in sorted(by.items()):
        hoods[n] = {k: {"n": len(v[k, "now"]), **({"m": med(v[k, "now"]), "q": [med([np.percentile(v[k, "now"], q)]) for q in (25, 75)]} if len(v[k, "now"]) >= 10 else {}),
                        "h": [med(v[k, y]) if len(v[k, y]) >= 10 else None for y in years]} for k in ("all", *kinds) if v[k, "now"] or any(v[k, y] for y in years)}

    # the last three years, building by building
    lot = defaultdict(list)
    for r in R:
        if r["d"] >= f"{int(SALES_FROM[:4]) - 2}{SALES_FROM[4:]}":
            lot[r["lot"]].append(r)
    on, at_lot = defaultdict(list), {}
    for r in rows("building_lots.csv"):
        if r["mappluto_bbl"] in lot:
            on[r["mappluto_bbl"]].append(r["bin"])
    where = {b: k for k, v in on.items() for b in v}
    out, painted = TileWriter(OUT / "sales", "sales", TILE_ZOOM), set()
    src = rows("buildings.csv")
    while batch := [r for r in islice(src, 50_000)]:
        batch = [r for r in batch if r["feature_code"] == "2100" and r["bin"] in where]
        if not batch:
            continue
        props = []
        for r in batch:
            v = sorted(lot[where[r["bin"]]], key=lambda q: q["d"]); last = v[-1]; painted.add(where[r["bin"]])
            props.append({"k": kinds.index(Counter(q["k"] for q in v).most_common(1)[0][0]), "n": len(v), "m": med([q["p"] for q in v]), "p": last["p"], "t": last["d"][:7], "a": address(last["a"])}
                         | ({"y": last["y"]} if last["y"] > 1700 else {}) | ({"f": last["f"]} if last["k"] == "one" and last["f"] > 300 else {}) | ({"lo": min(q["p"] for q in v), "hi": max(q["p"] for q in v)} if len(v) > 1 else {}))
        out.add(shapely.simplify(shapely.from_wkt(np.array([r["the_geom"] for r in batch], dtype=object)), .4 / KX), props)
    have, size_ = out.finish()
    print(f"sales/           {size_ / 1e6:6.2f} MB in {len(have)} tiles; dropped {dict(dropped)}; {len(painted)} of {len(lot)} lots painted")
    write("sales.json", {"kinds": kinds, "years": years, "rise": round(rise, 3), "worth": [round(float(np.mean(late)) / float(np.mean(cpi[y])), 3) for y in years], "zoom": TILE_ZOOM, "tiles": have, "all": json.loads((OUT / "age.json").read_text())["tiles"], "hoods": hoods})
    stat = lambda k: {"n": len(city[k, "now"]), "m": med(city[k, "now"]), "h": [med(city[k, y]) for y in years], "boro": {b: med(boro[k, b]) for b in ("Manhattan", "Bronx", "Brooklyn", "Queens", "Staten Island") if len(boro[k, b]) >= 10}}
    return {"from": SALES_FROM, "to": SALES_TO, "rise": round(rise, 3), "records": len(R), "recent": sum(len(v) for v in lot.values()), "lots": len(lot), "painted_pct": round(100 * sum(len(lot[x]) for x in painted) / sum(len(v) for v in lot.values()), 1),
            "dropped": dict(dropped), "million_pct": round(100 * float(np.mean(np.array(city["all", "now"]) >= 1e6)), 1), **{k: stat(k) for k in ("all", *kinds)}}


# ---------- nightlife ----------
NIGHT_KINDS = [("Bars, lounges, and clubs", "0370 0417"), ("Restaurants with a full bar", "0340"), ("Places with beer and wine only", "0240 0267 0138"), ("Hotels", "0343 0243"), ("Theaters, breweries, and distilleries", "0373 0270 0416 0014 0015 0025 0031 0052 0056 0111")]


def night():
    """Where the city goes out: places licensed to pour drinks, late subway rides on weekend nights, and noise complaints about bars."""
    kind = {c: i for i, (_, v) in enumerate(NIGHT_KINDS) for c in v.split()}
    boros = {"New York": "Manhattan", "Kings": "Brooklyn", "Queens": "Queens", "Bronx": "Bronx", "Richmond": "Staten Island"}
    P, seen, lost = [], set(), 0
    for r in rows("night_places.csv"):
        if (k := kind.get(r["class"].zfill(4))) is None:
            continue
        m = re.match(r"POINT \((\S+) (\S+)\)", r["georeference"] or "")
        if not m or not (-74.27 < float(m[1]) < -73.69 and 40.49 < float(m[2]) < 40.92):
            lost += 1; continue
        dba = re.sub(r"(?i)^(as manager\W*)?(dba:?\s*)?", "", " ".join(r["dba"].split()))
        name, a = shop_name(dba) or shop_name(company_name(r["legalname"])) or "Name not listed", address(r["address"], r["county"] == "Queens")
        if (name, a, k) in seen:
            continue
        seen.add((name, a, k)); P.append((name[:60], a, round(float(m[1]), 5), round(float(m[2]), 5), k, int(r["since"][:4] or 0), boros[r["county"]]))
    P.sort(key=lambda p: (p[4], p[0].lower()))
    nta = json.loads((OUT / "nta.json").read_text())["features"]
    G = shapely.make_valid(np.array([shape(f["geometry"]) for f in nta]))
    hood, count = locate(G, [p[2] for p in P], [p[3] for p in P]).tolist(), defaultdict(lambda: [0] * len(NIGHT_KINDS))
    for p, h in zip(P, hood):
        if h >= 0:
            count[nta[h]["properties"]["nta"]][p[4]] += 1
    # riders entering each station, for each hour from 6 p.m. to 4 a.m., on an ordinary Friday or Saturday night
    S, ride = json.loads((OUT / "subway.json").read_text())["stations"], defaultdict(lambda: [0.0] * 11)
    for d in NIGHTS:
        for r in rows(f"night_rides_{d}.csv"):
            t = dt.datetime.fromisoformat(r["t"][:19]); i = t.hour - 18 if t.hour >= 18 else t.hour + 6
            if i <= 10:
                ride[r["station_complex_id"]][i] += num(r["n"]) / (2 * len(NIGHTS))
    stations = [{"n": s["name"], "x": s["lon"], "y": s["lat"], "r": s["routes"], "h": [round(v) for v in ride[s["id"]]]} for s in S if sum(ride[s["id"]])]
    # noise complaints, by address
    spots, hours, lost_noise = defaultdict(lambda: [0] * 24), [0] * 24, 0
    for r in rows("night_noise.csv"):
        h = int(r["created_date"][11:13]); hours[h] += 1
        if r["latitude"]:
            spots[round(float(r["longitude"]), 4), round(float(r["latitude"]), 4)][h] += 1
        else:
            lost_noise += 1
    noise = sorted(((x, y, sum(v), max(range(24), key=v.__getitem__)) for (x, y), v in spots.items()), key=lambda t: t[2])
    nh = locate(G, [p[0] for p in noise], [p[1] for p in noise]).tolist()
    loud = Counter()
    for p, h in zip(noise, nh):
        if h >= 0:
            loud[nta[h]["properties"]["nta"]] += p[2]
    write("night.json", {"kinds": [k for k, _ in NIGHT_KINDS], "n": [p[0] for p in P], "a": [p[1] for p in P], "x": [p[2] for p in P], "y": [p[3] for p in P], "k": [p[4] for p in P], "t": [p[5] for p in P],
                         "stations": stations, "noise": noise, "noise_hours": hours, "hoods": {h: [*count[h], loud[h]] for h in sorted({*count, *loud})}})
    total = [sum(s["h"][i] for s in stations) for i in range(11)]
    late = lambda s: sum(s["h"][6:10])
    name = {f["properties"]["nta"]: f["properties"]["name"] for f in nta}
    each = sorted((n for *_, n, _ in noise), reverse=True)
    return {"places": len(P), "lost": lost, "kinds": [sum(p[4] == i for p in P) for i in range(len(NIGHT_KINDS))], "boro_bars": Counter(p[6] for p in P if p[4] == 0), "top_bars": [[name[h], v[0]] for h, v in sorted(count.items(), key=lambda t: -t[1][0])[:8]],
            "rides": total, "top_late": [[s["n"], ",".join(s["r"]), late(s)] for s in sorted(stations, key=late, reverse=True)[:10]], "late": sum(map(late, stations)), "nights": 2 * len(NIGHTS), "noise": sum(hours), "noise_spots": len(noise), "noise_lost": lost_noise,
            "noise_top1_pct": round(100 * sum(each[:len(each) // 100]) / sum(each), 1), "noise_once_pct": round(100 * sum(v == 1 for v in each) / len(each)), "top_noise": [[name[h], n] for h, n in loud.most_common(8)]}


EXTRAS = [birds, crossings, affordable, enclaves, restaurants, inspections, venues, votes, safety, pollution, utilities, art, museums, parks_federal, lead, housing, buses, restrooms, fountains, bikes, schools, groceries, libraries, streets, districts, waterfront, watersheds, land, growth, flooding, jobs, rats, heat, sheds, energy, sun, upkeep, trash, dogs, honors, landmarks, tickets, tap, sales, night]


def tracts():
    """Census tracts: their shapes and their numbers."""
    tr = load("tracts.geojson")["features"]
    return shapely.make_valid(np.array([shape(f["geometry"]) for f in tr])), [f["properties"]["geoid"] for f in tr]


def dots():
    geoms, ids = tracts()
    return people_dots(geoms, ids, acs()[0])


def neighborhoods(summary):
    """Every measure for every neighborhood, into nta.json, with the citywide values in summary. Needs groceries.json."""
    nta = sorted(load("nta.geojson")["features"], key=lambda f: f["properties"]["nta2020"])
    geoms = shapely.make_valid(np.array([shape(f["geometry"]) for f in nta]))
    index = {f["properties"]["nta2020"]: i for i, f in enumerate(nta)}
    area = metric_area(geoms)

    tr = load("tracts.geojson")["features"]
    tract_nta = {f["properties"]["geoid"]: index[f["properties"]["nta2020"]] for f in tr}

    data, release = acs()
    summary["acs"] = release["name"]
    est = [defaultdict(float) for _ in nta]
    moe2 = [defaultdict(float) for _ in nta]
    missing = [g for g in data if g not in tract_nta]
    for gid, (e, m) in data.items():
        i = tract_nta.get(gid)
        if i is None:
            continue
        for k, v in e.items():
            est[i][k] += v
            moe2[i][k] += m[k] ** 2
    assert len(missing) < 5, missing
    values = [survey(e, {k: math.sqrt(v) for k, v in m.items()}) for e, m in zip(est, moe2)]
    pop = np.array([e["B01003001"] for e in est])

    ce, cm = {}, {}
    for name in ("acs_city.json", "acsmore_city.json"):
        for t in load(name)["data"]["16000US3651000"].values():
            ce |= {k: v or 0 for k, v in t["estimate"].items()}; cm |= {k: v or 0 for k, v in t["error"].items()}
    city_vals = survey(ce, cm)
    city_vals["income_published"] = ce["B19013001"]
    city_vals["race"] = [round(100 * v / ce["B03002001"], 1) for v in race(ce)]
    cpop = ce["B01003001"]

    # trees and 311, counted by location
    lon, lat = [], []
    for r in rows("trees.csv"):
        m = re.match(r"POINT \(?(-?[\d.]+) ([\d.]+)", r["geometry"].replace("POINT(", "POINT ("))
        if m:
            lon.append(float(m[1])); lat.append(float(m[2]))
    where = locate(geoms, np.array(lon), np.array(lat))
    trees = np.bincount(where[where >= 0], minlength=len(nta))
    summary["trees_total"] = len(lon)

    kinds = sorted(set(C311.values()))
    rr = [(C311[r["complaint_type"]], num(r["lon"]), num(r["lat"]), int(num(r["n"]))) for r in rows("c311.csv")]
    k311 = np.array([kinds.index(r[0]) for r in rr]); n311 = np.array([r[3] for r in rr])
    where = locate(geoms, np.array([r[1] for r in rr]), np.array([r[2] for r in rr]))
    calls = np.zeros((len(nta), len(kinds)))
    ok = where >= 0
    np.add.at(calls, (where[ok], k311[ok]), n311[ok])
    summary["c311_unlocated_pct"] = round(100 * n311[~ok].sum() / n311.sum(), 1)

    for j, k in enumerate(kinds):
        city_vals["c_" + k] = round(1000 * calls[:, j].sum() / cpop, 1)
    city_vals["density"] = round(cpop / (area.sum() / SQM_PER_SQMI))
    city_vals["trees"] = round(trees.sum() / (area.sum() / SQM_PER_SQMI))

    # homes within a quarter mile, in a straight line, of a full-size grocery store, as on the grocery map
    big = np.array([s["ll"] for s in json.loads((OUT / "groceries.json").read_text()) if s["big"]]) * [KX, KY]
    H = np.array([(num(r["longitude"]), num(r["latitude"]), num(r["unitsres"])) for r in rows("lot_homes.csv") if r["latitude"]])
    _, dist = shapely.STRtree(shapely.points(big)).query_nearest(shapely.points(H[:, :2] * [KX, KY]), return_distance=True, all_matches=False)
    where, close = locate(geoms, H[:, 0], H[:, 1]), dist <= WALKS["quarter"]
    homes_in = np.bincount(where[where >= 0], weights=H[where >= 0, 2], minlength=len(nta))
    homes_near = np.bincount(where[where >= 0], weights=(H[:, 2] * close)[where >= 0], minlength=len(nta))
    city_vals["grocery"] = round(100 * float(H[close, 2].sum() / H[:, 2].sum()), 1)
    summary["city"] = city_vals | {"pop": cpop}

    cent = np.array([[p.x, p.y] for p in shapely.point_on_surface(geoms)])
    res = np.array([f["properties"]["ntatype"] == "0" for f in nta]) & (pop >= MIN_POP)

    feats = []
    for i, (f, g) in enumerate(zip(nta, coverage(geoms, 18))):
        p = f["properties"]
        props = dict(nta=p["nta2020"], name=p["ntaname"], boro=p["boroname"], pop=round(pop[i]),
                     sqmi=round(area[i] / SQM_PER_SQMI, 2), ok=int(res[i]),
                     x=round(cent[i, 0], 5), y=round(cent[i, 1], 5))
        if res[i]:
            props |= {k: v for k, v in values[i].items() if v is not None}
            props["density"] = round(pop[i] / (area[i] / SQM_PER_SQMI))
            props["trees"] = round(trees[i] / (area[i] / SQM_PER_SQMI))
            if homes_in[i]:
                props["grocery"] = round(100 * homes_near[i] / homes_in[i], 1)
            props |= {"c_" + k: round(1000 * calls[i, j] / pop[i], 1) for j, k in enumerate(kinds)}
            props["race"] = [round(100 * v / max(1, est[i]["B03002001"]), 1) for v in race(est[i])]
        feats.append({"type": "Feature", "id": i, "properties": props, "geometry": geo(g)})
    write("nta.json", {"type": "FeatureCollection", "features": feats})


def subway():
    """Riders by hour, trips between stations, line shapes, and which stations can be used without stairs."""
    periods = load("periods.json")
    st = load("stations.json")
    # 0: stairs, 1: step-free on every line and both ways, 2: only for some lines or one way
    access = defaultdict(set)
    for s in st:
        access[s["complex_id"]].add(int(s["ada"]))
    access = {c: v.pop() if len(v) == 1 else 2 for c, v in access.items()}
    comp = {}
    for s in st:
        c = comp.setdefault(s["complex_id"], {"id": s["complex_id"], "name": s["stop_name"], "boro": s["borough"], "lon": [], "lat": [], "routes": []})
        c["lon"].append(float(s["gtfs_longitude"])); c["lat"].append(float(s["gtfs_latitude"]))
        c["routes"] += [q for q in s["daytime_routes"].split() if q not in c["routes"]]
    start, end = (dt.date.fromisoformat(d) for d in periods["ride"])
    days = [start + dt.timedelta(k) for k in range((end - start).days)]
    nwk = sum(d.weekday() < 5 for d in days); nwe = len(days) - nwk
    ride = defaultdict(lambda: [[0.0] * 24, [0.0] * 24])
    for d in days:
        wk = d.weekday() < 5
        for r in rows(f"hourly_{d}.csv"):
            ride[r["station_complex_id"]][0 if wk else 1][int(r["hour"])] += num(r["rides"]) / (nwk if wk else nwe)
    stations = []
    for cid, c in comp.items():
        stations.append({"id": cid, "name": c["name"], "lon": round(float(np.mean(c["lon"])), 5), "lat": round(float(np.mean(c["lat"])), 5),
            "routes": c["routes"], "free": access[cid], "wk": [round(v) for v in ride[cid][0]], "we": [round(v) for v in ride[cid][1]]})
    sidx = {s["id"]: i for i, s in enumerate(stations)}
    flows, totals, free, both = defaultdict(list), Counter(), Counter(), 0
    for r in rows("od.csv"):
        if r["o"] in sidx and r["d"] in sidx and r["o"] != r["d"]:
            flows[sidx[r["o"]]].append((sidx[r["d"]], num(r["n"]))); totals[sidx[r["o"]]] += num(r["n"])
            if access[r["d"]] == 1:
                free[sidx[r["o"]]] += num(r["n"])
                both += num(r["n"]) * (access[r["o"]] == 1)
    def half(v):                          # how many destinations, busiest first, take half of a station's riders
        run = np.cumsum(sorted((n for _, n in v), reverse=True))
        return int(np.searchsorted(run, run[-1] / 2)) + 1
    od = {o: {"total": round(totals[o]), "free": round(free[o]), "half": half(v), "top": [[d, round(n)] for d, n in sorted(v, key=lambda t: -t[1])[:40] if n >= 1]} for o, v in flows.items()}

    lines = []
    with zipfile.ZipFile(CACHE / "gtfs_subway.zip") as zf:
        rd = lambda n: csv.DictReader(io.TextIOWrapper(zf.open(n), "utf-8-sig"))
        routes = {r["route_id"]: r for r in rd("routes.txt")}
        used = Counter((t["route_id"], t["shape_id"]) for t in rd("trips.txt") if t["shape_id"])
        pts = defaultdict(list)
        for p in rd("shapes.txt"):
            pts[p["shape_id"]].append((int(p["shape_pt_sequence"]), float(p["shape_pt_lon"]), float(p["shape_pt_lat"])))
    by_color = defaultdict(list)
    for (rid, sid), _ in used.items():
        if sid in pts and len(pts[sid]) > 1:
            by_color["#" + (routes[rid]["route_color"] or "808183").upper()].append((rid, shapely.LineString([q[1:] for q in sorted(pts[sid])])))
    for color, ls in by_color.items():
        # dissolve repeated and opposite-direction shapes that run on the same track
        merged = shapely.line_merge(shapely.unary_union(shapely.set_precision([l for _, l in ls], 1e-5)))
        lines.append({"type": "Feature", "properties": {"color": color, "routes": " ".join(sorted({r for r, _ in ls}))},
                      "geometry": geo(shapely.simplify(merged, 4 / KX))})
    ada = [{"id": s["complex_id"], "routes": s["daytime_routes"].split(),
            "ada": int(s["ada"]), "note": "" if s.get("ada_notes") in (None, "NaN") else s["ada_notes"]} for s in st]
    write("subway.json", {"stations": stations, "ada": ada, "lines": {"type": "FeatureCollection", "features": lines}})
    write("od.json", od)
    tot = np.array([s["wk"] for s in stations]).sum(0)
    return {"weekday_total": int(tot.sum()), "peak_hour": int(tot.argmax()), "weekdays": nwk,
            "weekend_total": int(np.array([s["we"] for s in stations]).sum()),
            "ada": Counter(str(a["ada"]) for a in ada), "n": len(ada),
            "stations": len(stations), "free_stations": sum(s["free"] == 1 for s in stations), "part_stations": sum(s["free"] == 2 for s in stations),
            "od_total": round(sum(totals.values())), "od_free_pct": round(100 * both / sum(totals.values()), 1)}


def main():
    OUT.mkdir(exist_ok=True)
    only = {"subway": ("subway", subway), "plan": ("plan", streets_plan), "buildings": ("age", buildings), "trees": ("street_trees", every_tree), "parks": ("parks", parks), "zoning": ("zoning", zoning)} | {f.__name__: (f.__name__, f) for f in [dots, *EXTRAS]}
    if sys.argv[1:] == ["neighborhoods"]:
        summary = json.loads((OUT / "summary.json").read_text())
        neighborhoods(summary)
        return write("summary.json", summary)
    only = only.get("".join(sys.argv[1:]))
    if only:
        summary = json.loads((OUT / "summary.json").read_text())
        summary[only[0]] = only[1]()
        print(json.dumps(summary[only[0]], indent=1))
        return write("summary.json", summary)
    periods = load("periods.json")
    summary = {"built": dt.date.today().isoformat(), "periods": periods}

    data, release = acs()
    tract_geom, tract_ids = tracts()

    # ---------- lots: dot density ----------
    L = np.array([[num(r["longitude"]), num(r["latitude"]), num(r["yearbuilt"]), num(r["numbldgs"]), num(r["unitsres"])]
                  for r in rows("pluto.csv")])
    L = L[L[:, 1] > 40]
    homes = L[L[:, 4] > 0]
    summary["dots"] = people_dots(tract_geom, tract_ids, data)

    summary["age"] = buildings()
    summary["street_trees"] = every_tree()
    summary["parks"] = parks()
    summary["zoning"] = zoning()
    for f in EXTRAS:
        summary[f.__name__] = f()
    neighborhoods(summary)                 # after groceries, which it reads

    # ---------- evacuation zones ----------
    ev = sorted(load("evac.geojson")["features"], key=lambda f: f["properties"]["hurricane_"])
    ev = [f for f in ev if f["properties"]["hurricane_"] in list("123456")]
    eg = shapely.make_valid(np.array([shape(f["geometry"]) for f in ev]))
    write("evac.json", {"type": "FeatureCollection", "features": [
        {"type": "Feature", "id": i, "properties": {"zone": int(f["properties"]["hurricane_"])}, "geometry": geo(g)}
        for i, (f, g) in enumerate(zip(ev, shapely.make_valid(shapely.simplify(eg, 8 / KX))))]})
    z = locate(eg, homes[:, 0], homes[:, 1])
    units = [float(homes[z == i, 4].sum()) for i in range(len(ev))]
    summary["evac_home_pct"] = [round(100 * u / homes[:, 4].sum(), 1) for u in units]

    summary["subway"] = subway()

    # ---------- crashes ----------
    C = {k: [] for k in ("lon", "lat", "mode", "killed", "hour")}
    tally, lost = Counter(), 0
    for r in rows("crashes.csv"):
        mode = 1 if num(r["ped_i"]) + num(r["ped_k"]) else 2 if num(r["cyc_i"]) + num(r["cyc_k"]) else 0
        killed = int(num(r["killed"]))
        tally.update(crashes=1, injured=int(num(r["inj"])), killed=killed, ped_killed=int(num(r["ped_k"])), cyc_killed=int(num(r["cyc_k"])))
        lo, la = num(r["longitude"]), num(r["latitude"])
        if not (-74.3 < lo < -73.6 and 40.4 < la < 41):
            lost += 1
            continue
        for k, v in zip(C, (round(lo * 1e5), round(la * 1e5), mode, killed, int(r["crash_time"].split(":")[0]))):
            C[k].append(v)
    summary["crash"] = dict(tally) | {"unlocated": lost, "mapped": len(C["lon"])}
    write("crashes.json", C)
    summary["plan"] = streets_plan()
    write("summary.json", summary)
    print(json.dumps(summary, indent=1))


if __name__ == "__main__":
    main()

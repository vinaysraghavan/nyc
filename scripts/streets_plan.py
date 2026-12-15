"""Read the maps in the 2027-2031 NYC Streets Plan (a PDF) into data files.

    .venv/bin/python -I scripts/streets_plan.py path/to/nyc-streets-plan.pdf

The plan prints its maps as pictures, and the City has not published the layers
behind them. So this script:
  1. pins each picture to the ground by matching its drawn coastline to the City's,
  2. reads colors: a class for each neighborhood, a mask for each kind of line,
  3. snaps lines to the City's street centerlines and dots to street corners,
  4. draws the result back over the picture and reports how well they agree.
Where the City does publish a layer (truck routes, park walksheds), that is used instead.
Run scripts/fetch.py first. Results land in .cache/plan/, which build.py picks up.
"""
import json, pathlib, sys
from collections import Counter, defaultdict

import numpy as np
import pymupdf
import shapely
from pyproj import Transformer
from scipy import ndimage as ndi
from scipy.optimize import minimize
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import dijkstra
from shapely.geometry import LineString, MultiLineString, Point, Polygon, shape
from skimage import draw, measure, morphology

ROOT = pathlib.Path(__file__).resolve().parent.parent
CACHE, OUT = ROOT / ".cache", ROOT / ".cache" / "plan"
TO_FT = Transformer.from_crs(4326, 2263, always_xy=True)     # the plan is drawn in the State Plane grid, in feet
TO_LL = Transformer.from_crs(2263, 4326, always_xy=True)
# PDF page: image names. Each page holds one map except 85 and 86, which hold two.
PAGES = {33: ["vz"], 41: ["bus"], 49: ["bike"], 65: ["school"], 76: ["freight"], 82: ["tier"], 84: ["gain"],
         85: ["inhouse", "capital"], 86: ["density", "lowincome"], 87: ["nonwhite"], 94: ["overlap"]}
RED5 = [(245, 224, 222), (238, 189, 189), (217, 140, 154), (203, 91, 112), (189, 42, 70)]
CLASSES = {   # color of each class, lowest first
    "tier": [(252, 196, 203), (217, 119, 138), (189, 42, 70)], "school": [(252, 252, 252), (182, 210, 238), (91, 140, 203), (0, 70, 168)],
    "gain": [(245, 245, 245)] + RED5, "inhouse": RED5, "capital": RED5, "density": RED5, "lowincome": RED5, "nonwhite": RED5,
    "overlap": [(231, 217, 234), (210, 168, 210), (189, 126, 189), (166, 84, 168), (140, 35, 140)]}


def geojson(name):
    return json.loads((CACHE / name).read_text())["features"]


def project(g, t=TO_FT):
    return shapely.transform(g, lambda c: np.column_stack(t.transform(c[:, 0], c[:, 1])))


# ---------- 1. pin the picture to the ground ----------

def images(pdf):
    doc, out = pymupdf.open(pdf), {}
    for page, names in PAGES.items():
        found = []
        for x in doc[page - 1].get_images(full=True):
            if x[2] == x[3] + 36 or x[2] == x[3] + 23:      # the two map sizes: 2045x2009 and 1338x1315
                found.append((doc[page - 1].get_image_rects(x[0])[0].y0, x[0]))
        assert len(found) == len(names), (page, found)
        for name, (_, xref) in zip(names, sorted(found)):
            p = pymupdf.Pixmap(doc, xref)
            out[name] = np.frombuffer(p.samples, np.uint8).reshape(p.h, p.w, p.n)[:, :, :3].astype(int)
    return out


def pin(im, land):
    """Scale and offset (feet to pixels) that best lay the City's shoreline on the drawn one."""
    r, g, b = im[..., 0], im[..., 1], im[..., 2]
    dist = ndi.distance_transform_edt(~((b - r > 35) & (b - g > 25) & (r < 150) & (g < 150)))
    pts = np.array([p.exterior.interpolate(d).coords[0] for p in shapely.get_parts(land) if p.area > 2e6 for d in np.arange(0, p.exterior.length, 150)])
    k, mid = im.shape[1] / 162_700, pts.mean(0)            # every map shows the same 162,700 ft of width
    start = np.array([k, k * (mid[0] - 911_300), k * (276_800 - mid[1])])

    def cost(v, cap):
        q = start + v * [k * .01, 5, 5]
        x, y = q[0] * (pts[:, 0] - mid[0]) + q[1], -q[0] * (pts[:, 1] - mid[1]) + q[2]
        xi, yi = (np.clip(a.round().astype(int), 0, n - 1) for a, n in ((x, im.shape[1]), (y, im.shape[0])))
        return np.minimum(dist[yi, xi], cap)
    v = np.zeros(3)
    for cap in (40, 25, 12, 6):
        v = minimize(lambda v: cost(v, cap).mean(), v, method="Nelder-Mead",
                     options=dict(maxiter=3000, xatol=1e-4, fatol=1e-5, initial_simplex=np.vstack([v, v + np.eye(3) * (1 if cap > 20 else .2)]))).x
    s, ox, oy = start + v * [k * .01, 5, 5]
    miss = cost(v, 1e9)
    return (s, ox - s * mid[0], oy + s * mid[1]), float(np.median(miss) / s)


def px(q, xy):
    xy = np.asarray(xy)
    return np.column_stack([q[0] * xy[:, 0] + q[1], -q[0] * xy[:, 1] + q[2]])


def ft(q, xy):
    xy = np.asarray(xy, float)
    return np.column_stack([(xy[:, 0] - q[1]) / q[0], (q[2] - xy[:, 1]) / q[0]])


def at(a, p):
    i = np.clip(np.round(p).astype(int), 0, [a.shape[1] - 1, a.shape[0] - 1])
    return a[i[:, 1], i[:, 0]]


# ---------- 2. neighborhoods ----------

def classes(im, q, polys, palette):
    """Most common color inside each neighborhood, matched to the legend."""
    out, worst = {}, 1.0
    pal = np.array(palette)
    for key, g in polys.items():
        inner = g.buffer(-2.2 / q[0])
        if inner.area * q[0] ** 2 < 25:
            inner = g.buffer(-1 / q[0])
        seen = Counter()
        for p in shapely.get_parts(inner):
            if p.is_empty:
                continue
            c = px(q, p.exterior.coords)
            rr, cc = draw.polygon(c[:, 1], c[:, 0], im.shape[:2])
            d = np.abs(im[rr, cc][:, None] - pal).sum(2)
            seen.update(d.argmin(1)[d.min(1) < 30].tolist())
        n = sum(seen.values())
        if not n:
            continue
        out[key], k = seen.most_common(1)[0]
        worst = min(worst, k / n)
    return out, worst


# ---------- 3. lines snapped to streets ----------

class Streets:
    def __init__(self):
        keep = [f for f in geojson("centerline.geojson") if f["geometry"] and f["properties"].get("rw_type") in ("1", "2", "3", "4", "9", "13")]
        self.geom = project(np.array([shapely.line_merge(shape(f["geometry"])) for f in keep]))
        ok = np.array([g.geom_type == "LineString" for g in self.geom])
        self.geom, keep = self.geom[ok], [f for f, o in zip(keep, ok) if o]
        self.name = np.array([" ".join((f["properties"].get("full_street_name") or "").upper().split()) for f in keep])
        self.boro = np.array([f["properties"]["boroughcode"] for f in keep])
        self.len = shapely.length(self.geom)
        ends = np.array([[g.coords[0], g.coords[-1]] for g in self.geom])[:, :, :2]
        _, ids = np.unique((ends / 3).round().reshape(-1, 2), axis=0, return_inverse=True)
        self.ends = ids.reshape(-1, 2)
        self.nodes = np.zeros((ids.max() + 1, 2))
        self.nodes[ids.ravel()] = ends.reshape(-1, 2)

    def along(self, mask, skip, q, need=.8, run=900):
        """Segments that lie on a drawn line. Pixels under dots and labels (skip) do not count either way."""
        steps = np.maximum(3, (self.len / 25).astype(int))
        idx = np.repeat(np.arange(len(steps)), steps)
        frac = np.concatenate([(np.arange(n) + .5) / n for n in steps])
        p = px(q, shapely.get_coordinates(shapely.line_interpolate_point(self.geom[idx], frac, normalized=True)))
        hid = at(skip, p)
        hit = np.bincount(idx, at(mask, p) & ~hid, len(steps))
        seen = np.bincount(idx, ~hid, len(steps))
        good = (seen > 0) & (hit >= need * np.maximum(seen, 1))
        maybe = seen <= .25 * steps
        # A real corridor continues along one street. Short matches are cross streets clipping a line.
        out = np.zeros(len(steps), bool)
        for group in self.runs(good | maybe):
            g = group[good[group]]
            if self.len[g].sum() >= run:
                out[group] = True
        return self.trim(out, good)

    def nudge(self, mask, q, reach=7):
        """Thematic lines can be drawn off their own base map. Find the shift that puts most street length on a line."""
        c = shapely.get_coordinates(shapely.centroid(self.geom))
        seg = np.flatnonzero(at(ndi.binary_dilation(mask, iterations=reach), px(q, c)))
        n = np.maximum(3, (self.len[seg] / 25).astype(int)); idx = np.repeat(np.arange(len(n)), n)
        p = px(q, shapely.get_coordinates(shapely.line_interpolate_point(self.geom[seg][idx], np.concatenate([(np.arange(k) + .5) / k for k in n]), normalized=True)))
        score = lambda x, y: self.len[seg][np.bincount(idx, at(mask, p + [x, y]), len(n)) > .95 * n].sum()
        grid = np.arange(-reach, reach + 1)
        _, x0, y0 = max((score(x, y), x, y) for x in grid for y in grid)
        fine = np.arange(-.75, .76, .25)
        _, x0, y0 = max((score(x0 + x, y0 + y), x0 + x, y0 + y) for x in fine for y in fine)
        return (q[0], q[1] + x0, q[2] + y0), [float(x0), float(y0)]

    def runs(self, sel):
        at_node = defaultdict(list)
        for i in np.flatnonzero(sel):
            for e in self.ends[i]:
                at_node[self.name[i], e].append(i)
        seen, out = set(), []
        for i in np.flatnonzero(sel):
            if i in seen:
                continue
            stack, group = [i], []
            seen.add(i)
            while stack:
                j = stack.pop(); group.append(j)
                for e in self.ends[j]:
                    for k in at_node[self.name[j], e]:
                        if k not in seen:
                            seen.add(k); stack.append(k)
            out.append(np.array(group))
        return out

    def trim(self, sel, good):
        while True:
            deg = Counter(self.ends[sel].ravel().tolist())
            loose = np.array([i for i in np.flatnonzero(sel & ~good) if deg[self.ends[i][0]] < 2 or deg[self.ends[i][1]] < 2], int)
            if not len(loose):
                return sel
            sel[loose] = False

    def route(self, path, names, reach=1500):
        """Follow the named streets nearest to a traced arrow."""
        guide = LineString(path)
        near = np.flatnonzero(shapely.intersects(self.geom, guide.buffer(reach)))
        named = np.isin(self.name[near], names)
        d = shapely.distance(shapely.centroid(self.geom[near]), guide)
        w = self.len[near] * np.where(named, 1, 8) * (1 + d / 600)
        e, n = self.ends[near], len(self.nodes)
        g = coo_matrix((np.r_[w, w] + .01, (np.r_[e[:, 0], e[:, 1]], np.r_[e[:, 1], e[:, 0]])), (n, n)).tocsr()
        on = np.unique(e[named])
        a, b = (on[np.argmin(np.hypot(*(self.nodes[on] - path[i]).T))] for i in (0, -1))
        _, prev = dijkstra(g, indices=a, return_predecessors=True)
        pair = {}
        for k, i in enumerate(near):
            for u, v in (e[k], e[k][::-1]):
                if (u, v) not in pair or w[k] < pair[u, v][0]:
                    pair[u, v] = w[k], i
        used, j = [], b
        while j != a:
            assert prev[j] >= 0, names
            used.append(pair[prev[j], j][1]); j = prev[j]
        return np.array(used)

    def merge(self, idx, tol=12):
        g = shapely.line_merge(shapely.union_all(self.geom[idx]))
        return shapely.simplify(g, tol)


def trace(mask, shortest):
    """Center lines of a mask, as pixel polylines."""
    sk = morphology.skeletonize(mask)
    pts = {tuple(p) for p in np.argwhere(sk)}
    nb = lambda p: [(p[0] + a, p[1] + b) for a in (-1, 0, 1) for b in (-1, 0, 1) if (a or b) and (p[0] + a, p[1] + b) in pts]
    deg = {p: len(nb(p)) for p in pts}
    used, lines = set(), []

    def walk(p, q):
        line = [p, q]
        used.add(frozenset((p, q)))
        while deg[line[-1]] == 2:
            nxt = [x for x in nb(line[-1]) if x != line[-2] and frozenset((line[-1], x)) not in used]
            if not nxt:
                break
            used.add(frozenset((line[-1], nxt[0]))); line.append(nxt[0])
        return line
    for p in [p for p in pts if deg[p] != 2] + list(pts):
        for n in nb(p):
            if frozenset((p, n)) not in used:
                lines.append(walk(p, n))
    out = []
    for l in lines:
        a = np.array(l, float)[:, ::-1]
        stub = deg[l[0]] == 1 or deg[l[-1]] == 1
        if len(a) >= (shortest if stub else 2):
            if len(a) > 8:
                s = ndi.gaussian_filter1d(a, 2.5, axis=0, mode="nearest"); s[0], s[-1] = a[0], a[-1]; a = s
            out.append(a)
    return out


def outline(mask, q, smallest, tol):
    """Polygons around a mask, in feet."""
    out = []
    for c in measure.find_contours(np.pad(mask, 1).astype(float), .5):
        if len(c) > 3:
            out.append(Polygon(ft(q, c[:, ::-1] - 1)))
    solid = [p for p in out if p.is_valid and p.area > smallest]
    g = shapely.union_all([p for p in solid if p.exterior.is_ccw == solid[0].exterior.is_ccw]) if solid else Polygon()
    return shapely.simplify(g, tol)


def dots(fill, dark, radius=6.6):
    """Centers of same-size outlined dots. Outlines part touching dots; hidden ones show as slivers, so fit a circle to each piece."""
    lab, n = ndi.label(fill)
    yy, xx = np.mgrid[-9:10, -9:10]
    other, out = fill | dark, []
    for k, box in enumerate(ndi.find_objects(lab), 1):
        ys, xs = np.nonzero(lab[box] == k)
        if len(ys) < 6:
            continue
        ys, xs = ys + box[0].start, xs + box[1].start
        best = None
        for cy in np.arange(ys.max() - radius + .5, ys.min() + radius, .5) if np.ptp(ys) < 2 * radius else [ys.mean()]:
            for cx in np.arange(xs.max() - radius + .5, xs.min() + radius, .5) if np.ptp(xs) < 2 * radius else [xs.mean()]:
                outside = (np.hypot(ys - cy, xs - cx) > radius).sum()
                a, b = np.round(cy).astype(int) + yy, np.round(cx).astype(int) + xx
                blank = (~other[a, b] & (np.hypot(a - cy, b - cx) < radius)).sum()
                # among equal fits prefer the one whose own color fills most of it
                rank = (outside * 2 + blank, np.hypot(ys.mean() - cy, xs.mean() - cx))
                if best is None or rank < best[0]:
                    best = rank, (cx, cy)
        out.append(best[1])
    return np.array(out)


def spine(mask, spread=1):
    """The middle of a drawn line. Cross streets touch a line's edge but do not run along its middle."""
    sk = morphology.skeletonize(ndi.binary_closing(mask))
    return ndi.binary_dilation(sk, morphology.disk(spread))


def agree(drawn, geom, q, name):
    """Share of the printed line we kept, and share of our line that is on the printed one."""
    ours = np.zeros_like(drawn)
    for l in shapely.get_parts(geom):
        c = px(q, l.coords)
        for a, b in zip(c[:-1], c[1:]):
            rr, cc = draw.line(*np.round([a[1], a[0], b[1], b[0]]).astype(int))
            ok = (rr >= 0) & (cc >= 0) & (rr < drawn.shape[0]) & (cc < drawn.shape[1])
            ours[rr[ok], cc[ok]] = True
    core = morphology.skeletonize(drawn)
    kept = (ndi.distance_transform_edt(~ours)[core] <= 3).mean()
    right = (ndi.distance_transform_edt(~drawn)[ours] <= 2.5).mean()
    print(f"  {name:22} printed lines kept {kept:5.1%}   ours on a printed line {right:5.1%}")
    return round(float(kept), 3), round(float(right), 3)


def measured(mask, hidden, q):
    """Miles of a drawn line, bridging what dots and labels cover."""
    m = ndi.binary_closing(mask | hidden & ndi.binary_dilation(mask, iterations=3), iterations=2)
    return sum(LineString(l).length for l in trace(m, 6)) / q[0] / 5280


def check_facts(pdf):
    """Every figure in data/plan_facts.json must appear on the page it cites."""
    doc = pymupdf.open(pdf)
    text = lambda n: " ".join(doc[n - 1].get_text().replace("- ", "-").split()).replace("- ", "-")
    facts, n = json.loads((ROOT / "data" / "plan_facts.json").read_text()), 0
    for x in facts["goals"] + facts["built"] + facts["today"] + [i for g in facts["promises"] for i in g["items"]]:
        for s in x["find"]:
            n += 1
            assert s.lower() in text(x["page"]).lower(), (s, x["page"])
    for name, inj, ksi in facts["treatments"]["rows"]:
        for v in (inj, ksi):
            n += 1
            assert f"{v:+.1f}%" in text(facts["treatments"]["page"]), (name, v)
    for row in facts["tiers"]["rows"]:
        for v in row[1:]:
            n += 1
            assert v in text(facts["tiers"]["page"]).replace(" M", "M").replace(" K", "K"), row
    print(f"{n} figures found on the pages they cite")


# The 50 bus corridors on page 41: number, name, status (o ongoing, f future, r rapid), streets to follow, arrow.
# Arrows were traced by eye on the page at a width of 1,938 pixels. An empty street list keeps the arrow as drawn.
BUS = [
    (1, "East Gun Hill Road", "f", ["E GUN HILL RD"], [(1298, 190), (1463, 272)]),
    (2, "East Kingsbridge Road", "f", ["E KINGSBRIDGE RD", "W KINGSBRIDGE RD"], [(1200, 213), (1240, 268)]),
    (3, "East Fordham Road", "o", ["E FORDHAM RD", "W FORDHAM RD"], [(1180, 268), (1325, 304)]),
    (4, "White Plains Road", "f", ["WHITE PLAINS RD"], [(1335, 277), (1340, 340), (1375, 497)]),
    (5, "East Tremont Avenue", "o", ["E TREMONT AVE", "W TREMONT AVE"], [(1205, 322), (1250, 335), (1305, 366)]),
    (6, "Grand Concourse", "f", ["GRAND CONC"], [(1280, 207), (1225, 290), (1175, 385), (1127, 468)]),
    (7, "Third Avenue", "f", ["3 AVE"], [(1257, 303), (1200, 435), (1126, 505)]),
    (8, "Southern Boulevard", "f", ["SOUTHERN BLVD"], [(1293, 322), (1262, 400), (1246, 470)]),
    (9, "Tremont and Cross Bronx", "r", [], [(1116, 325), (1170, 341), (1210, 330), (1260, 345), (1305, 372), (1385, 388), (1430, 392), (1453, 418)]),
    (10, "South Bronx Crosstown", "of", [], [(1050, 428), (1105, 452), (1135, 448), (1190, 478), (1235, 488), (1373, 465)]),
    (11, "Upper Manhattan North–South", "f", [], [(1190, 215), (1135, 262), (1117, 300), (1100, 372), (1060, 440), (1015, 525)]),
    (12, "125th Street", "f", ["E 125 ST", "W 125 ST"], [(1040, 482), (1127, 535)]),
    (13, "Lexington Avenue, 95th to 125th Streets", "f", ["LEXINGTON AVE"], [(1110, 520), (1062, 600)]),
    (14, "116th Street", "o", ["E 116 ST", "W 116 ST"], [(1045, 520), (1127, 567)]),
    (15, "79th Street", "o", ["E 79 ST", "W 79 ST"], [(952, 607), (1065, 667)]),
    (16, "Midtown Crosstown", "f", [], [(903, 693), (1008, 750)]),
    (17, "34th Street Busway", "o", ["E 34 ST", "W 34 ST"], [(883, 731), (990, 785)]),
    (18, "Ninth Avenue", "o", ["9 AVE"], [(940, 695), (910, 750)]),
    (19, "Lexington Avenue, 52nd to 60th Streets", "o", ["LEXINGTON AVE"], [(1015, 690), (995, 727)]),
    (20, "Sixth Avenue", "o", ["6 AVE", "AVE OF THE AMERICAS"], [(975, 690), (905, 825), (880, 885)]),
    (21, "Madison Avenue", "o", ["MADISON AVE"], [(972, 742), (942, 795)]),
    (22, "Broadway", "o", ["BROADWAY"], [(935, 818), (915, 863)]),
    (23, "Northern Boulevard", "r", ["NORTHERN BLVD"], [(1077, 772), (1200, 742), (1410, 722), (1480, 712)]),
    (24, "Jackson Heights Hub", "of", [], [[(1208, 747), (1255, 772), (1295, 795)], [(1255, 772), (1337, 762)]]),
    (25, "Grand Avenue and Grand Street", "o", ["GRAND AVE", "GRAND ST"], [(1133, 912), (1245, 870), (1270, 840), (1305, 815)]),
    (26, "108th Street", "o", ["108 ST"], [(1357, 725), (1412, 873)]),
    (27, "Main Street and Linden Place", "f", ["MAIN ST", "LINDEN PL"], [(1443, 635), (1470, 740), (1490, 865)]),
    (28, "Kissena, Union, and Parsons", "f", ["KISSENA BLVD", "UNION ST", "PARSONS BLVD"], [(1484, 655), (1463, 700), (1510, 770), (1545, 940), (1562, 975)]),
    (29, "Ridgewood Busway", "o", [], [(1200, 965), (1248, 943)]),
    (30, "Woodhaven and Metropolitan", "o", ["WOODHAVEN BLVD"], [(1367, 892), (1367, 935)]),
    (31, "Woodhaven, Union Turnpike to 107th Avenue", "o", ["WOODHAVEN BLVD"], [(1372, 953), (1418, 1090)]),
    (32, "Jamaica Avenue", "o", ["JAMAICA AVE"], [(1532, 965), (1597, 940)]),
    (33, "Merrick Boulevard", "o", ["MERRICK BLVD"], [(1587, 965), (1630, 1010)]),
    (34, "Sutphin and Guy R. Brewer Boulevards", "of", [["SUTPHIN BLVD"], ["GUY R BREWER BLVD"]], [[(1545, 960), (1590, 1060)], [(1570, 955), (1620, 1050), (1657, 1145)]]),
    (35, "Bedford Avenue", "f", ["BEDFORD AVE"], [(1060, 870), (1015, 925)]),
    (36, "Marcy Avenue", "o", ["MARCY AVE"], [(1062, 917), (1032, 953)]),
    (37, "Livingston Street", "o", ["LIVINGSTON ST"], [(908, 1012), (960, 1017)]),
    (38, "DeKalb and Lafayette Avenues", "o", [["DEKALB AVE"], ["LAFAYETTE AVE"]], [[(980, 1025), (1130, 995)], [(980, 1030), (1130, 1003)]]),
    (39, "Flatbush Avenue", "rof", ["FLATBUSH AVE"], [(973, 1035), (1022, 1130), (1040, 1205), (1160, 1365), (1300, 1555)]),
    (40, "Utica Avenue", "rf", ["UTICA AVE", "MALCOLM X BLVD", "BROADWAY"], [(1043, 935), (1128, 1000), (1135, 1100), (1145, 1310)]),
    (41, "Church Avenue", "f", ["CHURCH AVE"], [(985, 1215), (1030, 1190), (1188, 1168)]),
    (42, "Kensington to JFK", "r", [], [(965, 1222), (1030, 1192), (1120, 1180), (1215, 1172), (1262, 1150), (1315, 1120), (1410, 1108), (1528, 1135)]),
    (43, "Linden Boulevard", "o", ["LINDEN BLVD", "S CONDUIT AVE"], [(1305, 1115), (1355, 1103), (1413, 1102)]),
    (44, "South Brooklyn Crosstown", "o", [], [(1005, 1385), (1080, 1345), (1155, 1278), (1255, 1187), (1275, 1185), (1303, 1215)]),
    (45, "Avenue J", "f", ["AVE J", "AVENUE J"], [(985, 1302), (1057, 1293)]),
    (46, "Bay Parkway", "o", ["BAY PKWY"], [(915, 1438), (910, 1415), (990, 1303)]),
    (47, "86th Street", "f", ["86 ST"], [(807, 1307), (985, 1448)]),
    (48, "Bay Street", "f", ["BAY ST"], [(658, 1218), (663, 1315)]),
    (49, "Victory Boulevard", "o", ["VICTORY BLVD"], [(522, 1345), (575, 1328), (605, 1280), (650, 1248)]),
    (50, "Richmond Avenue", "f", ["RICHMOND AVE"], [(418, 1285), (366, 1385), (343, 1480), (343, 1605)]),
]


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    check_facts(sys.argv[1])
    maps = images(sys.argv[1])
    nta = [f for f in geojson("nta.geojson")]
    polys = dict(zip([f["properties"]["nta2020"] for f in nta], project(np.array([shape(f["geometry"]) for f in nta]))))
    lived = {f["properties"]["nta2020"]: polys[f["properties"]["nta2020"]] for f in nta if f["properties"]["ntatype"] == "0"}
    land = shapely.union_all(shapely.buffer(list(polys.values()), 20)).buffer(-20)
    q, report = {}, {"miss_ft": {}, "lines": {}}
    for k, im in maps.items():
        q[k], miss = pin(im, land)
        report["miss_ft"][k] = round(miss)
    # The small maps draw a thinner coast; their frame is the same, so reuse the large maps' fit.
    big = np.mean([np.array(q[k]) / maps[k].shape[1] for k in maps if maps[k].shape[1] > 2000 and k not in ("bus",)], 0)
    print("pinned; median shoreline miss, feet:", report["miss_ft"])
    print("  small-map check, pixels apart:", {k: np.abs(np.array(q[k]) - big * maps[k].shape[1])[1:].round(1).tolist() for k in maps if maps[k].shape[1] < 2000})

    area = {}
    for k, pal in CLASSES.items():
        area[k], worst = classes(maps[k], q[k], lived, pal)
        print(f"  {k:10} {len(area[k])} neighborhoods, by class {[c for _, c in sorted(Counter(area[k].values()).items())]}, least certain {worst:.0%}")
    st = Streets()
    layers = {}

    # ---- Vision Zero
    im, Q = maps["vz"], q["vz"]; r, g, b = im[..., 0], im[..., 1], im[..., 2]
    teal = (r < 70) & (g > 75) & (g < 160) & (b > 110) & (b < 190) & (b - r > 70)
    orange = (r > 215) & (g > 85) & (g < 150) & (b < 110)
    text = (r < 75) & (g < 75) & (b > 70) & (b - g > 25)
    Q, report["vz_shift_px"] = st.nudge(teal, Q)
    print("  Vision Zero layer is drawn off its base map by, pixels:", report["vz_shift_px"])
    skip = ndi.binary_dilation(orange, iterations=2) | ndi.binary_dilation(text & ndi.binary_dilation(ndi.binary_opening(text, np.ones((2, 2))), iterations=2), iterations=2)
    sel = st.along(spine(teal, 2) & ndi.binary_dilation(teal), skip, Q)
    vz = st.merge(np.flatnonzero(sel))
    report["lines"]["Vision Zero corridors"] = agree(teal, vz, Q, "Vision Zero corridors")
    layers["vz_corridors"] = [dict(name=n, geometry=st.merge(np.flatnonzero(sel & (st.name == n) & (st.boro == bo)))) for n, bo in sorted({(a, c) for a, c in zip(st.name[sel], st.boro[sel])})]
    # Divided roads have two or more roadbeds; measure the printed line so each street counts once.
    report["vz_miles"] = round(measured(teal, ndi.binary_dilation(orange, iterations=2), Q))
    print("  miles of corridor:", report["vz_miles"])
    c = dots(orange, im.sum(2) < 330)
    streets_at = defaultdict(set)
    for (a, e), n in zip(st.ends, st.name):
        if n:
            streets_at[a].add(n); streets_at[e].add(n)
    corners = np.array([n for n, s in streets_at.items() if len(s) > 1])
    spots, far = [], []
    for p in ft(Q, c):
        d = np.hypot(*(st.nodes[corners] - p).T); j = d.argmin(); far.append(d[j])
        spots.append(dict(name=" and ".join(sorted(streets_at[corners[j]])[:2]), geometry=Point(st.nodes[corners[j]])))
    print(f"  {len(spots)} priority intersections, median {np.median(far):.0f} ft from a corner, 90% within {np.percentile(far, 90):.0f} ft")
    spots = list({(x["geometry"].x, x["geometry"].y): x for x in spots}.values())
    print(f"  {len(spots)} after merging dots on the same corner")
    layers["vz_spots"], report["vz_spots"] = spots, [len(spots), round(float(np.median(far)))]
    pale = (np.abs(im - [193, 228, 233]).sum(2) < 30)
    # Lines, dots, and labels sit on top of the shading: grow the shading under them, then clip to land.
    ink = ndi.binary_dilation(teal | orange, iterations=2)
    label = ndi.binary_dilation(ndi.binary_closing(text & ndi.binary_dilation(ndi.binary_opening(text, np.ones((2, 2)))), morphology.disk(8)), iterations=3)
    fill = ndi.binary_closing(pale | ink & ndi.binary_dilation(pale, iterations=3) | label & ndi.binary_dilation(pale, iterations=14), morphology.disk(4))
    fill = ndi.binary_opening(fill, morphology.disk(7))
    lab, n = ndi.label(fill)
    share = ndi.mean(pale, lab, range(1, n + 1))
    fill = np.isin(lab, [i + 1 for i in range(n) if share[i] > .45])
    layers["vz_areas"] = [dict(geometry=shapely.intersection(outline(fill, Q, 4e6, 150), land))]
    full = np.pi * 6.0 ** 2
    print(f"  orange ink alone would cover {orange.sum() / full:.0f} whole dots; many overlap")

    # ---- Buses
    Q = q["bus"]; k = 2045 / 1938
    layers["bus"] = []
    off = []
    for n, name, status, streets, arrow in BUS:
        arrows = arrow if isinstance(arrow[0], list) else [arrow]
        lists = streets if streets and isinstance(streets[0], list) else [streets] * len(arrows)
        parts = []
        for a, names in zip(arrows, lists):
            path = ft(Q, np.array(a) * k)
            if names:
                assert set(names) & set(st.name), names
                idx = st.route(path, names)
                parts.append(st.merge(idx)); on = np.isin(st.name[idx], names)
                off.append((round(float(st.len[idx][on].sum() / st.len[idx].sum()), 2), n))
            else:
                parts.append(LineString(path))
        g = shapely.union_all(parts)
        layers["bus"].append(dict(n=n, name=name, status=status, traced=int(not streets), geometry=shapely.line_merge(g) if g.geom_type != "LineString" else g))
    assert [b["n"] for b in layers["bus"]] == list(range(1, 51))
    print("  bus routes least on their named street:", sorted(off)[:8])

    # ---- Cycling: the plan draws a smoothed diagram, so trace it as drawn
    im, Q = maps["bike"], q["bike"]
    kinds = {"existing": (52, 152, 12), "priority": (26, 98, 28), "gap": (186, 148, 196)}
    cols = np.array(list(kinds.values())); d = np.abs(im[:, :, None] - cols).sum(3)
    near = d.argmin(2); hit = d.min(2) < 60
    layers["bike"], traced = [], {}
    for i, kind in enumerate(kinds):
        m = ndi.binary_closing(hit & (near == i), iterations=1)
        m = morphology.remove_small_objects(ndi.binary_opening(m, np.ones((2, 2))), max_size=45)
        # hatching in parks is thin green; real lines are at least 3 pixels wide
        core = ndi.binary_opening(m, morphology.disk(1)); m = morphology.reconstruction(core & m, m).astype(bool)
        m = ndi.binary_closing(m, morphology.disk(4)) if kind != "priority" else m
        traced[kind] = m, trace(m, 14)
    everything = np.concatenate([l for _, ls in traced.values() for l in ls])
    for kind, (m, ls) in traced.items():
        for i, l in enumerate(ls):      # lines break where another is drawn over them; rejoin loose ends
            for end in (0, -1):
                away = np.hypot(*(everything - l[end]).T)
                if (away < 3.5).sum() <= 5:
                    back = l[end] - l[min(8, len(l) - 1) if end == 0 else max(-9, -len(l))]
                    ahead = ((everything - l[end]) @ back) / (np.hypot(*back) + 1e-9) / np.maximum(away, 1e-9) > .7
                    if (ahead & (away < 16)).any():
                        j = np.where(ahead, away, 1e9).argmin()
                        l = np.vstack([everything[j], l] if end == 0 else [l, everything[j]])
            ls[i] = l
        lines = [LineString(ft(Q, l)) for l in ls]
        g = shapely.simplify(shapely.line_merge(MultiLineString(lines)), 60)
        report["lines"][f"Cycling, {kind}"] = agree(m, g, Q, f"Cycling, {kind}")
        layers["bike"].append(dict(kind=kind, miles=round(g.length / 5280), geometry=g))

    # ---- Freight
    im, Q = maps["freight"], q["freight"]
    thick = ndi.binary_opening(np.abs(im - [196, 70, 12]).sum(2) < 75, morphology.disk(1))
    thick = ndi.binary_dilation(thick)
    sel = st.along(spine(thick, 2), np.zeros_like(thick), Q, need=.88, run=100)
    layers["truck_added"] = [dict(geometry=st.merge(np.flatnonzero(sel)))]
    report["lines"]["Truck route additions"] = agree(thick, layers["truck_added"][0]["geometry"], Q, "Truck route additions")
    line = ndi.binary_dilation((im[..., 0] > 180) & (im[..., 0] - im[..., 2] > 95), iterations=1)
    for key, col in (("offhour", (251, 190, 161)), ("industrial", (248, 229, 253))):
        m = np.abs(im - col).sum(2) < (34 if key == "offhour" else 16)
        if key == "offhour":      # big solid blocks: close over the thin routes, drop slivers, then close over labels
            m = ndi.binary_opening(ndi.binary_closing(m, morphology.disk(2)), morphology.disk(5))
            m = ndi.binary_closing(m, morphology.disk(9))
        else:
            m = ndi.binary_closing(m | (line | (im.sum(2) < 620)) & ndi.binary_dilation(m, iterations=3), morphology.disk(2))
            m = ndi.binary_opening(m, morphology.disk(1))
        layers[key] = [dict(geometry=shapely.intersection(outline(m, Q, 4e6 if key == "offhour" else 6e5, 90), land))]
    blue = (im[..., 2] > 180) & (im[..., 0] < 70) & (im[..., 1] < 130)
    lab, n = ndi.label(ndi.binary_dilation(blue, iterations=3))
    size = ndi.sum(blue, lab, range(1, n + 1))
    where = np.array(ndi.center_of_mass(blue, lab, [i + 1 for i in range(n) if size[i] > 60]))[:, ::-1]
    layers["landings"] = [dict(geometry=Point(p)) for p in ft(Q, where)]
    print(f"  {len(where)} proposed landings")

    # ---- Where priorities meet
    im, Q = maps["overlap"], q["overlap"]; r, g, b = im[..., 0], im[..., 1], im[..., 2]
    gold = (r > g + 8) & (g > b + 12) & (r > 190)
    text = (r < 75) & (g < 75) & (b > 70)
    sel = st.along(ndi.binary_dilation(gold) & spine(gold, 2), ndi.binary_dilation(text, iterations=1), Q, need=.85, run=1200)
    # Lines get wider and deeper in color together; use the deepest color at each spot.
    mid = shapely.get_coordinates(shapely.line_interpolate_point(st.geom[sel], .5, normalized=True))
    p = px(Q, mid)
    blueness = ndi.minimum_filter(np.where(gold, b, 255), 3)
    level = np.digitize(-at(blueness, p), [-150, -105])
    print("  overlap line colors (blue channel)", np.histogram(at(blueness, p), bins=range(40, 260, 15)))
    ids = np.flatnonzero(sel)
    # one level per continuous piece of street keeps crossings from flickering
    lev = dict(zip(ids, level))
    for group in st.runs(sel):
        for i in group:
            near_i = group[np.hypot(*(shapely.get_coordinates(shapely.centroid(st.geom[group])) - st.geom[i].centroid.coords[0]).T) < 1500]
            lev[i] = np.average([level[np.searchsorted(ids, j)] for j in near_i], weights=st.len[near_i])
    lv = np.array([int(round(lev[i])) for i in ids])
    layers["overlap_lines"] = [dict(level=v, geometry=st.merge(ids[lv == v])) for v in range(3)]
    report["lines"]["Overlap corridors"] = agree(gold, shapely.union_all([x["geometry"] for x in layers["overlap_lines"]]), Q, "Overlap corridors")

    out = {k: {"type": "FeatureCollection", "features": [dict(type="Feature", properties={a: v for a, v in f.items() if a != "geometry"},
           geometry=shapely.geometry.mapping(project(f["geometry"], TO_LL))) for f in fs]} for k, fs in layers.items()}
    (OUT / "layers.json").write_text(json.dumps(out))
    (OUT / "areas.json").write_text(json.dumps(area))
    (OUT / "report.json").write_text(json.dumps(report, indent=1))


if __name__ == "__main__":
    main()

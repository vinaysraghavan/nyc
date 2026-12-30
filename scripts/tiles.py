"""Write gzipped Mapbox Vector Tiles at one zoom level: polygons, lines, or colored dots. The browser enlarges them from there."""
import gzip, math, shutil
from collections import defaultdict

import numpy as np
import shapely

EXTENT = 8192     # steps across one tile; at zoom 13 in New York one step is about half a metre


def varint(n):
    out = bytearray()
    while n > 127:
        out.append(n & 127 | 128)
        n >>= 7
    out.append(n)
    return bytes(out)


def field(num, payload):            # length-delimited
    return varint(num << 3 | 2) + varint(len(payload)) + payload


def project(c, z):
    """Longitude and latitude to fractional tile numbers."""
    n = 2 ** z
    return np.column_stack([(c[:, 0] + 180) / 360 * n, (1 - np.arcsinh(np.tan(np.radians(c[:, 1]))) / math.pi) / 2 * n])


def commands(rings, close=True):
    """Integer rings (open, already in tile steps) to MVT drawing commands. With close=False, lines instead of rings."""
    out, x, y = [], 0, 0
    zig = lambda v: v << 1 if v >= 0 else (-v << 1) - 1
    for ring in rings:
        pts = ring.tolist()
        out += [9, zig(pts[0][0] - x), zig(pts[0][1] - y), (len(pts) - 1) << 3 | 2]
        x, y = pts[0]
        for a, b in pts[1:]:
            out += [zig(a - x), zig(b - y)]
            x, y = a, b
        if close:
            out.append(15)
    return b"".join(map(varint, out))


class TileWriter:
    """Add shapes in batches, then finish(). Only the packed drawing commands stay in memory."""

    def __init__(self, folder, name, zoom):
        self.folder, self.name, self.z, self.n, self.tiles = folder, name, zoom, 0, defaultdict(list)

    def add(self, geoms, props):
        """props: one dict per shape, values int or str."""
        z = self.z
        for g, p in zip(shapely.orient_polygons(geoms, exterior_cw=True), props):      # clockwise on screen, as the format asks
            self.n += 1
            parts = [(k, project(shapely.get_coordinates(r), z)) for q in shapely.get_parts(g) for k, r in enumerate([q.exterior, *q.interiors])]
            if not parts:
                continue
            allc = np.vstack([c for _, c in parts])
            (x0, y0), (x1, y1) = np.floor(allc.min(0)).astype(int).tolist(), np.floor(allc.max(0)).astype(int).tolist()
            for tx in range(x0, x1 + 1):
                for ty in range(y0, y1 + 1):
                    rings, keep = [], True
                    for k, c in parts:
                        if k and not keep:
                            continue
                        q = np.round((c - (tx, ty)) * EXTENT).astype(int)
                        q = q[np.r_[True, np.any(np.diff(q, axis=0), axis=1)]][:-1]
                        ok = len(q) >= 3
                        if not k:
                            keep = ok
                        if ok:
                            rings.append(q)
                    if rings:
                        self.tiles[tx, ty].append((self.n, tuple(p.items()), commands(rings), 3))

    def add_lines(self, geoms, props):
        """Lines or multilines, with props as in add(). A line crossing a tile edge goes whole into each tile it touches."""
        z = self.z
        for g, p in zip(geoms, props):
            self.n += 1
            parts = [project(shapely.get_coordinates(q), z) for q in shapely.get_parts(g)]
            parts = [c for c in parts if len(c) >= 2]
            if not parts:
                continue
            allc = np.vstack(parts)
            (x0, y0), (x1, y1) = np.floor(allc.min(0)).astype(int).tolist(), np.floor(allc.max(0)).astype(int).tolist()
            for tx in range(x0, x1 + 1):
                for ty in range(y0, y1 + 1):
                    runs = []
                    for c in parts:
                        q = np.round((c - (tx, ty)) * EXTENT).astype(int)
                        q = q[np.r_[True, np.any(np.diff(q, axis=0), axis=1)]]
                        if len(q) >= 2:
                            runs.append(q)
                    if runs:
                        self.tiles[tx, ty].append((self.n, tuple(p.items()), commands(runs, close=False), 2))

    def finish(self):
        """Write the files, replacing any earlier tiles at this zoom. Returns the tiles written, as 'x/y', and their total size."""
        shutil.rmtree(self.folder / str(self.z), ignore_errors=True)
        total = 0
        for (tx, ty), feats in sorted(self.tiles.items()):
            keys, vals, body = {}, {}, bytearray()
            for fid, props, geom, kind in feats:
                tags = b"".join(varint(keys.setdefault(k, len(keys))) + varint(vals.setdefault(v, len(vals))) for k, v in props)
                body += field(2, varint(1 << 3) + varint(fid) + (field(2, tags) if tags else b"") + varint(3 << 3) + varint(kind) + field(4, geom))
            layer = field(1, self.name.encode()) + bytes(body) + b"".join(field(3, k.encode()) for k in keys)
            layer += b"".join(field(4, field(1, v.encode()) if isinstance(v, str) else varint(5 << 3) + varint(v)) for v in vals)
            layer += varint(5 << 3) + varint(EXTENT) + varint(15 << 3) + varint(2)
            p = self.folder / str(self.z) / str(tx) / f"{ty}.pbf.gz"
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_bytes(gzip.compress(field(3, layer), 9, mtime=0))
            total += p.stat().st_size
        return [f"{x}/{y}" for x, y in sorted(self.tiles)], total


def by_tile(folder, lon, lat, zoom):
    """Clear the folder for this zoom, then yield each tile with its points: tile x, y, which points, and their steps."""
    xy = project(np.column_stack([lon, lat]), zoom)
    tile = np.floor(xy).astype(int)
    step = np.clip(np.floor((xy - tile) * EXTENT), 0, EXTENT - 1).astype(int)
    shutil.rmtree(folder / str(zoom), ignore_errors=True)
    tiles, which = np.unique(tile, axis=0, return_inverse=True)
    order = np.argsort(which.ravel(), kind="stable")
    for (tx, ty), here in zip(tiles.tolist(), np.split(order, np.cumsum(np.bincount(which.ravel()))[:-1])):
        yield tx, ty, here, step


def save_points(folder, name, zoom, tx, ty, body, keys, top):
    """Finish a tile of points whose properties are whole numbers from 0 to `top`. Returns its size."""
    vals = b"".join(field(4, varint(5 << 3) + varint(v)) for v in range(top + 1))
    layer = field(1, name.encode()) + bytes(body) + b"".join(field(3, k.encode()) for k in keys) + vals
    layer += varint(5 << 3) + varint(EXTENT) + varint(15 << 3) + varint(2)
    path = folder / str(zoom) / str(tx) / f"{ty}.pbf.gz"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(gzip.compress(field(3, layer), 9, mtime=0))
    return path.stat().st_size


def write_dots(folder, name, lon, lat, group, zoom, rng, chunk=40):
    """Points in groups. `group` is an array of whole numbers, or a dict of several, and then each dot has them all. Dots are packed in small same-group bundles, and the bundles are shuffled,
    so no group is always drawn on top. Returns the tiles written, as 'x/y', and their total size."""
    have, total, kinds = [], 0, group if isinstance(group, dict) else {"g": group}
    sizes = [int(v.max()) + 1 for v in kinds.values()]
    group = np.ravel_multi_index(tuple(kinds.values()), sizes)
    for tx, ty, here, step in by_tile(folder, lon, lat, zoom):
        bundles = []
        for g in np.unique(group[here]).tolist():
            mine = rng.permutation(here[group[here] == g])
            bundles += [(g, mine[i:i + chunk]) for i in range(0, len(mine), chunk)]
        body = bytearray()
        for k in rng.permutation(len(bundles)).tolist():
            g, pts = bundles[k]
            p = step[pts]
            p = p[np.lexsort((p[:, 1], p[:, 0]))]                    # in order, so the differences stay small
            d = np.diff(p, axis=0, prepend=[[0, 0]]).ravel()
            nums = [len(p) << 3 | 1] + np.where(d >= 0, d << 1, (-d << 1) - 1).tolist()
            body += field(2, field(2, b"".join(varint(i) + varint(int(v)) for i, v in enumerate(np.unravel_index(g, sizes)))) + varint(3 << 3) + varint(1) + field(4, b"".join(map(varint, nums))))
        total += save_points(folder, name, zoom, tx, ty, body, list(kinds), max(sizes) - 1)
        have.append(f"{tx}/{ty}")
    return have, total


def write_points(folder, name, lon, lat, props, zoom, rng):
    """One feature per point, in random order, each with its own properties (arrays of whole numbers from 0)."""
    have, total, top = [], 0, max(int(v.max()) for v in props.values())
    for tx, ty, here, step in by_tile(folder, lon, lat, zoom):
        here, body = rng.permutation(here), bytearray()
        for (x, y), *vals in zip(step[here].tolist(), *(v[here].tolist() for v in props.values())):
            tags = b"".join(varint(k) + varint(v) for k, v in enumerate(vals))
            body += field(2, field(2, tags) + varint(3 << 3) + varint(1) + field(4, varint(9) + varint(x << 1) + varint(y << 1)))
        total += save_points(folder, name, zoom, tx, ty, body, list(props), top)
        have.append(f"{tx}/{ty}")
    return have, total

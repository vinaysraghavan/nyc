"""Write polygons as gzipped Mapbox Vector Tiles at one zoom level. The browser enlarges them from there."""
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


def commands(rings):
    """Integer rings (open, already in tile steps) to MVT drawing commands."""
    out, x, y = [], 0, 0
    zig = lambda v: v << 1 if v >= 0 else (-v << 1) - 1
    for ring in rings:
        pts = ring.tolist()
        out += [9, zig(pts[0][0] - x), zig(pts[0][1] - y), (len(pts) - 1) << 3 | 2]
        x, y = pts[0]
        for a, b in pts[1:]:
            out += [zig(a - x), zig(b - y)]
            x, y = a, b
        out.append(15)
    return b"".join(map(varint, out))


def write_tiles(folder, name, geoms, props, z):
    """props: one dict per shape, values int or str. Returns the tiles written as 'x/y', and their total size."""
    geoms = shapely.orient_polygons(geoms, exterior_cw=True)     # clockwise on screen, as the format asks
    tiles = defaultdict(list)
    for i, g in enumerate(geoms):
        parts = []
        for p in shapely.get_parts(g):
            for k, r in enumerate([p.exterior, *p.interiors]):
                parts.append((k, project(shapely.get_coordinates(r), z)))
        if not parts:
            continue
        allc = np.vstack([c for _, c in parts])
        (x0, y0), (x1, y1) = np.floor(allc.min(0)).astype(int), np.floor(allc.max(0)).astype(int)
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
                    tiles[tx, ty].append((i, commands(rings)))
    shutil.rmtree(folder, ignore_errors=True)
    total = 0
    for (tx, ty), feats in sorted(tiles.items()):
        keys, vals, body = {}, {}, bytearray()
        for i, geom in feats:
            tags = b"".join(varint(keys.setdefault(k, len(keys))) + varint(vals.setdefault(v, len(vals))) for k, v in props[i].items())
            body += field(2, varint(1 << 3) + varint(i + 1) + (field(2, tags) if tags else b"") + varint(3 << 3) + varint(3) + field(4, geom))
        layer = field(1, name.encode()) + bytes(body) + b"".join(field(3, k.encode()) for k in keys)
        layer += b"".join(field(4, field(1, v.encode()) if isinstance(v, str) else varint(5 << 3) + varint(v)) for v in vals)
        layer += varint(5 << 3) + varint(EXTENT) + varint(15 << 3) + varint(2)
        p = folder / str(z) / str(tx) / f"{ty}.pbf.gz"
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(gzip.compress(field(3, layer), 9, mtime=0))
        total += p.stat().st_size
    return [f"{x}/{y}" for x, y in sorted(tiles)], total

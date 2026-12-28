"""Cut single stones, bricks, tiles and boards out of CC0 photographs (ambientCG) and lay them out as the kit's atlases.

Every laid stone wears the photograph of one real stone, with the normals, occlusion and roughness that were
measured with it. Stones are found through the photograph's displacement map: joints lie lower than faces.

  python3 -I tools/atlas.py .kit/photographs .kit/bake [north,south,brick,works]     needs numpy, Pillow and ktx
"""
import hashlib, io, json, subprocess, sys, urllib.request, zipfile
from pathlib import Path
import numpy as np
from PIL import Image

PHOTOS, OUT = Path(sys.argv[1]), Path(sys.argv[2])
ONLY = set(sys.argv[3].split(",")) if len(sys.argv) > 3 else {"north", "south", "brick", "works"}
F = np.float32
S = 2048


# ---------------------------------------------------------------- photographs
class Photo:
    """One photographed surface, `metres` wide. `dx` tone shifts are linear."""
    loaded = {}
    def __new__(cls, name):
        if name not in cls.loaded:
            self = cls.loaded[name] = super().__new__(cls)
            PHOTOS.mkdir(parents=True, exist_ok=True)
            path = PHOTOS / f"{name}.zip"
            if not path.exists():
                request = urllib.request.Request(f"https://ambientcg.com/get?file={name}_2K-JPG.zip", headers={"User-Agent": "asset-kit"})
                path.write_bytes(urllib.request.urlopen(request, timeout=180).read())
            data = path.read_bytes()
            archive = zipfile.ZipFile(io.BytesIO(data))
            def read(kind, mode):
                hit = [n for n in archive.namelist() if n.endswith(f"_{kind}.jpg")]
                if not hit:
                    return None
                image = Image.open(io.BytesIO(archive.read(hit[0])))
                if image.mode.startswith("I"):
                    return np.asarray(image, F) / 65535
                return np.asarray(image.convert(mode).resize((S, S), Image.LANCZOS), F) / 255
            self.name, self.sha = name, hashlib.sha256(data).hexdigest()
            self.colour = linear(read("Color", "RGB"))
            self.normal = read("NormalGL", "RGB") * 2 - 1
            one = np.ones((S, S), F)
            pick = lambda kind, other: other if (got := read(kind, "L")) is None else got
            self.ao, self.rough, self.metal, self.disp = pick("AmbientOcclusion", one), pick("Roughness", one * 0.8), pick("Metalness", one * 0), pick("Displacement", one * 0.5)
        return cls.loaded[name]

def linear(c):
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4).astype(F)
def srgb(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055)
def colour(text):
    return linear(np.array([int(text[i:i + 2], 16) / 255 for i in (1, 3, 5)], F))
def grey(c):
    return c @ np.array([0.2126, 0.7152, 0.0722], F)

def blur(a, r):
    """A box blur, three times, that wraps around the edges."""
    for _ in range(3):
        for axis in (0, 1):
            c = np.cumsum(np.concatenate([np.take(a, range(-r - 1, 0), axis), a, np.take(a, range(0, r), axis)], axis), axis, dtype=np.float64)
            n = a.shape[axis]
            a = ((np.take(c, range(2 * r + 1, 2 * r + 1 + n), axis) - np.take(c, range(0, n), axis)) / (2 * r + 1)).astype(F)
    return a

def stones(photo, low, least=40, full=0.8):
    """Boxes of single stones, as (x0, y0, x1, y1) in pixels of the photograph."""
    by = {"Bricks085": "red", "Bricks097": "red", "Bricks094": "red", "Bricks022": "red", "Bricks089": "dark"}.get(photo.name)
    n = 1024 if by == "red" else 512
    k = S // n
    if by:  # bricks differ from their mortar in colour rather than in height
        r, g, b = (blur(photo.colour[..., i].reshape(n, k, n, k).mean((1, 3)), 1) for i in range(3))
        d = (r - b) / (r + g + b + 0.02) if by == "red" else -(r + g + b)
        full = min(full, 0.8 if by == "red" else 0.74)
    else:
        d = photo.disp.reshape(n, k, n, k).mean((1, 3))
        d = d - blur(d, 40) * 0.55
    face = d > np.quantile(d, low)
    # Shave a pixel, so that two stones that touch at a corner come apart.
    core = face.copy()
    core[1:] &= face[:-1]; core[:-1] &= face[1:]; core[:, 1:] &= face[:, :-1]; core[:, :-1] &= face[:, 1:]
    parent, runs, before = [], [], []
    def root(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i
    for y in range(n):
        edge = np.flatnonzero(np.diff(np.concatenate([[0], core[y].astype(np.int8), [0]])))
        now = []
        for a, b in zip(edge[::2], edge[1::2]):
            i = len(parent)
            parent.append(i)
            runs.append((y, a, b))
            for j, c, e in before:
                if a < e and c < b:
                    parent[root(i)] = root(j)
            now.append((i, a, b))
        before = now
    groups = {}
    for i, (y, a, b) in enumerate(runs):
        g = groups.setdefault(root(i), [n, n, 0, 0, 0])
        g[0], g[1], g[2], g[3], g[4] = min(g[0], a), min(g[1], y), max(g[2], b), max(g[3], y + 1), g[4] + b - a
    found = []
    for x0, y0, x1, y1, area in groups.values():
        if x0 < 2 or y0 < 2 or x1 > n - 2 or y1 > n - 2 or min(x1 - x0, y1 - y0) * k < least or area < full * (x1 - x0) * (y1 - y0):
            continue
        found.append((x0 * k, y0 * k, x1 * k, y1 * k))
    return sorted(found, key=lambda b: (b[0] - b[2]) * (b[3] - b[1]))


# ---------------------------------------------------------------- one object's face
class Face:
    def __init__(self, rgb, normal, ao, rough, metal, height, sy, sx):
        self.rgb, self.normal, self.ao, self.rough, self.metal, self.height, self.sy, self.sx = rgb, normal, ao, rough, metal, height, sy, sx
        self.h, self.w = ao.shape

def scaled(a, h, w):
    if a.ndim == 3:
        return np.stack([scaled(a[..., i], h, w) for i in range(a.shape[2])], -1)
    return np.asarray(Image.fromarray(a).resize((w, h), Image.LANCZOS), F)

def cut(photo, box, h, w, sy, sx, inset=0.035, tone=None, share=0.5, gain=1.0, saturation=1.0, mirror=False, deep=0.03, bump=1.0):
    """The face of one object, laid with its long side along the cell. `tone` pulls its mean colour towards another."""
    x0, y0, x1, y1 = box
    i = inset * min(x1 - x0, y1 - y0)
    s = np.s_[int(y0 + i):int(y1 - i), int(x0 + i):int(x1 - i)]
    c, n, a, r, m, d = (np.asarray(k[s]) for k in (photo.colour, photo.normal, photo.ao, photo.rough, photo.metal, photo.disp))
    if (c.shape[0] > c.shape[1] * 1.15) != (h > w * 1.15) and h != w:  # turn a tall stone on its side
        c, n, a, r, m, d = (np.rot90(k) for k in (c, n, a, r, m, d))
        n = np.stack([-n[..., 1], n[..., 0], n[..., 2]], -1)
    if mirror:
        c, n, a, r, m, d = (k[:, ::-1] for k in (c, n, a, r, m, d))
        n = n * np.array([-1, 1, 1], F)
    c, n, a, r, m, d = (scaled(np.ascontiguousarray(k), h, w) for k in (c, n, a, r, m, d))
    n = n * np.array([bump, bump, 1], F)
    n /= np.linalg.norm(n, axis=-1, keepdims=True) + 1e-6
    g = grey(c)[..., None]
    c = g + (c - g) * saturation
    if tone is not None:
        want = colour(tone) if isinstance(tone, str) else np.array(tone, F)
        c = c * ((want / (c.mean((0, 1)) + 1e-4)) ** share)
    # Joints that slipped into the crop would draw a dark frame round the face.
    return Face(np.clip(c * gain, 0, 1), n, np.clip(a, 0.25, 1), np.clip(r, 0.05, 1), m, (d - np.median(d)) * deep, sy, sx)

def patch(rng, photo, h, w, sy, sx, metres, **options):
    """Any place of a photograph that shows one even surface, at its true scale."""
    ph, pw = min(S - 4, int(sy / metres * S)), min(S - 4, int(sx / metres * S))
    x, y = rng.integers(0, S - pw), rng.integers(0, S - ph)
    return cut(photo, (x, y, x + pw, y + ph), h, w, sy, sx, inset=0, **options)

def worn(f, radius, dark=0.25, light=0.0):
    """Edges of a single object: a little rounder and a little rubbed."""
    y, x = np.meshgrid((np.arange(f.h) + 0.5) / f.h * f.sy, (np.arange(f.w) + 0.5) / f.w * f.sx, indexing="ij")
    e = np.minimum(np.minimum(x, f.sx - x), np.minimum(y, f.sy - y)) / radius
    t = np.clip(1 - e, 0, 1).astype(F)
    side = np.stack([np.where(np.minimum(x, f.sx - x) < np.minimum(y, f.sy - y), np.sign(x - f.sx / 2), 0), np.where(np.minimum(x, f.sx - x) < np.minimum(y, f.sy - y), 0, np.sign(f.sy / 2 - y))], -1)
    f.normal[..., :2] += side * (t ** 1.5)[..., None] * 0.55
    f.normal /= np.linalg.norm(f.normal, axis=-1, keepdims=True)
    f.rgb = np.clip(f.rgb * (1 - dark * t[..., None] ** 2 + light * t[..., None]), 0, 1)
    return f

def drawn(h, w, sy, sx, rgb, height, rough, metal=0.0):
    """For the few things that are not photographed: lead cames, linen, end grain. Normals follow from their height."""
    gy, gx = np.gradient(height.astype(F), sy / h, sx / w)
    n = np.stack([-gx, gy, np.ones((h, w), F)], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    full = lambda v: np.broadcast_to(np.asarray(v, F), (h, w)).copy()
    return Face(np.clip(rgb, 0, 1).astype(F), n, np.ones((h, w), F), full(rough), full(metal), height.astype(F), sy, sx)


# ---------------------------------------------------------------- atlases
class Atlas:
    def __init__(self, w, h):
        self.colour, self.orm = np.zeros((h, w, 3), F), np.zeros((h, w, 3), F)
        self.normal = np.zeros((h, w, 3), F)
        self.normal[..., 2] = 1
        self.cells, self.size = {}, (w, h)

    def put(self, group, x, y, f, inset=4):
        s = np.s_[y:y + f.h, x:x + f.w]
        self.colour[s], self.normal[s] = f.rgb, f.normal
        self.orm[s] = np.stack([f.ao, f.rough, f.metal], -1)
        w, h = self.size
        # Heights on a coarse grid let the mesher put the same relief into a close stone's geometry.
        gy, gx = 4, 8
        grid = None if group in ("cut", "cutAged", "core", "mortar") else f.height[: f.h // gy * gy, : f.w // gx * gx].reshape(gy, f.h // gy, gx, f.w // gx).mean((1, 3))
        self.cells.setdefault(group, []).append({
            "uv": [round(v, 6) for v in ((x + inset) / w, (y + inset) / h, (x + f.w - inset) / w, (y + f.h - inset) / h)],
            "size": [f.sx, f.sy], **({"relief": [[round(float(np.clip(v, -0.012, 0.012)) * 1000, 1) for v in row] for row in grid]} if grid is not None else {}),
        })

    def save(self, name):
        encode(name, self.colour, self.normal, self.orm)
        return {"size": self.size, "cells": self.cells}

def encode(name, rgb, normal, orm):
    OUT.mkdir(parents=True, exist_ok=True)
    for kind, image in (("color", srgb(rgb)), ("normal", normal * 0.5 + 0.5), ("orm", orm)):
        png, ktx = OUT / f"{name}-{kind}.png", OUT / f"{name}-{kind}.ktx2"
        Image.fromarray((np.clip(image, 0, 1) * 255 + 0.5).astype(np.uint8)).save(png, compress_level=1)
        if "--png" in sys.argv:
            continue
        how = ["--format", "R8G8B8_SRGB", "--assign-tf", "srgb"] if kind == "color" else ["--format", "R8G8B8_UNORM", "--assign-tf", "linear"]
        pack = ["--encode", "uastc", "--uastc-quality", "2", "--uastc-rdo", "--uastc-rdo-l", "1.2", "--zstd", "19"] if kind == "normal" else ["--encode", "basis-lz", "--clevel", "2", "--qlevel", "200"]
        subprocess.run(["ktx", "create", *how, "--assign-primaries", "bt709", "--generate-mipmap", *(["--levels", "6"] if name == "works" else []), *pack, str(png), str(ktx)], check=True)
        print(ktx.name, ktx.stat().st_size // 1024, "KiB", flush=True)


# For each style: photographs of its stones, new and weathered, with the share of the picture that is joint.
STYLES = {
    "north": dict(
        size=(0.35, 0.70), face=[("Bricks113A", 0.22), ("Bricks076A", 0.2)], aged=[("Bricks113B", 0.22), ("Bricks076B", 0.2)],
        tone=dict(tone="#87857e", share=0.45, saturation=0.75), aging=dict(tone="#6f7066", share=0.4, saturation=0.9),
        trim=("Bricks113A", dict(tone="#a39f94", share=0.75, saturation=0.6)), square=("Bricks113A", dict(tone="#a09c92", share=0.6, saturation=0.6)),
        flag=("Bricks076A", dict(tone="#77746c", share=0.6, saturation=0.6)), core=("Bricks078", dict(tone="#8a8375", share=0.7, saturation=0.7)),
        cut=("Rock042S", dict(tone="#85847d", share=0.8, saturation=0.35)), mortar="#8b8472"),
    "south": dict(
        size=(0.40, 0.80), face=[("Bricks112A", 0.2), ("Bricks107A", 0.2), ("Bricks109A", 0.22)], aged=[("Bricks112B", 0.2), ("Bricks109B", 0.22), ("Bricks110B", 0.2)],
        tone=dict(tone="#c6a577", share=0.6, saturation=0.8), aging=dict(tone="#a88e67", share=0.5, saturation=0.85),
        trim=("Bricks110A", dict(tone="#d3bd95", share=0.85, saturation=0.6)), square=("Bricks110A", dict(tone="#97553d", share=0.75, saturation=0.75)),
        flag=("Bricks112A", dict(tone="#b89a70", share=0.6, saturation=0.7)), core=("Bricks078", dict(tone="#b39b74", share=0.7, saturation=0.8)),
        cut=("Rock042S", dict(tone="#c9ae82", share=0.7, saturation=0.7)), mortar="#bfa980"),
    "brick": dict(
        size=(0.09, 0.28), face=[("Bricks022", 0.33), ("Bricks085", 0.34), ("Bricks097", 0.4)], aged=[("Bricks097", 0.4), ("Bricks085", 0.34)],
        tone=dict(tone="#92513d", share=0.5, saturation=0.85), aging=dict(tone="#7a4638", share=0.45, saturation=0.85),
        trim=("Bricks107A", dict(tone="#c0b7a4", share=0.85, saturation=0.4)), square=("Bricks089", dict(tone="#87817a", share=0.75, saturation=0.5)),
        flag=("Bricks113A", dict(tone="#8c867c", share=0.6, saturation=0.6)), core=("Bricks078", dict(tone="#98765f", share=0.7, saturation=0.8)),
        cut=("Bricks085", dict(tone="#a0644e", share=0.8, saturation=0.8)), mortar="#b3a893"),
}

def print_of(photo, box):
    """A small picture of a stone, to tell it from others, and how uneven it is."""
    x0, y0, x1, y1 = box
    c = grey(photo.colour[y0:y1:4, x0:x1:4])
    if c.shape[0] > c.shape[1]:
        c = np.rot90(c)
    c = scaled(np.ascontiguousarray(c), 12, 24)
    spread = float(c.std() / (c.mean() + 1e-4))
    c = c - blur(c, 5)
    return c / (np.linalg.norm(c) + 1e-6), spread

def alike(a, b):
    return max(float((a * k).sum()) for k in (b, b[:, ::-1], b[::-1], b[::-1, ::-1]))

FIGURED = [("Bricks112A", 466, 1752), ("Bricks112A", 1486, 828), ("Bricks107A", 1382, 1920), ("Bricks107A", 178, 130), ("Bricks107A", 862, 1152), ("Bricks113A", 580, 1176), ("Bricks110A", 924, 1538), ("Bricks109A", 402, 224)]
KNOWN = []

def figured(look):
    """Stones with rings and dark blots catch the eye when they come back, and the same few are in many photographs."""
    if not KNOWN:
        for name, x, y in FIGURED:
            photo = Photo(name)
            KNOWN.extend(print_of(photo, b)[0] for b in stones(photo, 0.2, 40) if b[0] < x < b[2] and b[1] < y < b[3])
    return any(alike(look, k) > 0.45 for k in KNOWN)

def pool(rng, sources, count, long, calm=1.0):
    """Different stones from several photographs in turn, the largest first. `calm` leaves out the more uneven share."""
    lists, bricks = [], ("Bricks022", "Bricks085", "Bricks097")
    for name, low in sources:
        photo, found = Photo(name), []
        for b in stones(photo, low, 40 if long else 90):
            aspect = max(b[2] - b[0], b[3] - b[1]) / min(b[2] - b[0], b[3] - b[1])
            if not long and aspect < 2.4:  # the middle of a longer stone serves as a square one
                x0, y0, x1, y1 = b
                across, down = min(x1 - x0, (y1 - y0) * 1.2), min(y1 - y0, (x1 - x0) * 1.2)
                b = (int((x0 + x1 - across) / 2), int((y0 + y1 - down) / 2), int((x0 + x1 + across) / 2), int((y0 + y1 + down) / 2))
                found.append((b, *print_of(photo, b)))
            elif long and aspect > (1.5 if name in bricks else 1.25):
                found.append((b, *print_of(photo, b)))
        found = [f for f in found if name in bricks or not figured(f[1])]
        limit = np.quantile([f[2] for f in found], calm) if found else 0
        lists.append([(photo, b, look) for b, look, spread in found if spread <= limit])
        print(name, len(found), "stones", len(lists[-1]), "calm", flush=True)
    result, same = [], 0.55
    while len(result) < count and same < 1.2:
        for source in lists:
            for i, (photo, b, look) in enumerate(source):
                if all(alike(look, r[3]) < same for r in result):
                    result.append((photo, b, bool(rng.random() < 0.5), look))
                    del source[i]
                    break
            if len(result) >= count:
                break
        else:
            if not any(all(alike(look, r[3]) < same for r in result) for source in lists for _, _, look in source):
                same += 0.1
    while len(result) < count:  # fewer stones than cells: show one again in the mirror
        photo, b, mirror, look = result[len(result) % max(1, len(result) // 2)]
        result.append((photo, b, not mirror, look))
    return [r[:3] for r in result]

def stone_atlas(name, style):
    rng = np.random.default_rng([11, *name.encode()])
    atlas, W, H = Atlas(2048, 4096), 512, 256
    keep = []
    for group, sources, options, row in (("face", style["face"], style["tone"], 0), ("aged", style["aged"], style["aging"], 4)):
        for i, (photo, box, mirror) in enumerate(pool(rng, sources, 16, True, 0.85)):
            f = cut(photo, box, H, W, *style["size"], mirror=mirror, gain=rng.uniform(0.9, 1.1), **options)
            atlas.put(group, i % 4 * W, (row + i // 4) * H, f)
            keep.append(f)
    photo, options = style["trim"]
    for i, (p, box, mirror) in enumerate(pool(rng, [(photo, 0.2)] + ([("Bricks109A", 0.22)] if name != "north" else []), 8, True, 0.5)):
        old = i >= 4
        f = cut(p, box, H, W, 0.35, 0.70, inset=0.08, mirror=mirror, **{**options, **({"gain": 0.72} if old else {})})
        atlas.put("trimAged" if old else "trim", i % 4 * W, (8 + i // 4) * H, f)
    for group, row, metres in (("square", 10, 0.40), ("flag", 11, 0.55)):
        photo, options = style[group]
        for i, (p, box, mirror) in enumerate(pool(rng, [(photo, 0.3 if photo == "Bricks089" else 0.22)] + ([] if photo == "Bricks089" else [f for f in style["face"] if f[0] != photo and f[0] != "Bricks076A" and name != "brick"]), 8, False, 0.55)):
            old = group == "square" and i >= 4
            f = cut(p, box, H, H, metres, metres, inset=0.05 if group == "square" else 0.02, mirror=mirror, **{**options, **({"gain": 0.72} if old else {})})
            atlas.put("squareAged" if old else group, i * H, row * H, f)
    core, options = style["core"]
    atlas.put("core", 0, 12 * H, patch(rng, Photo(core), 512, 1024, 1.1, 2.2, 2.4, **options))
    broken, options = style["cut"]
    metres = 1.7 if broken.startswith("Rock") else 4
    even = dict(options) if broken.startswith("Rock") else None
    side = lambda gain: patch(rng, Photo(broken), 512, 1024, 0.7, 1.4, metres, gain=gain, **even) if even else patch(rng, Photo("Concrete037"), 512, 1024, 0.7, 1.4, 2.0, gain=gain, tone=options["tone"], share=0.95, saturation=0.6)
    atlas.put("cut", 1024, 12 * H, side(1.0))
    atlas.put("cutAged", 1024, 14 * H, side(0.7))
    for row in (14, 15):
        atlas.put("mortar", 0, row * H, patch(rng, Photo("Concrete037"), 256, 1024, 0.5, 2.0, 2.2, tone=style["mortar"], share=0.95, saturation=0.5))
    return atlas.save(f"stone-{name}"), keep, rng

def wall_tile(name, style, faces, rng):
    """A tiling wall of the same photographed faces, for distant levels and for brickwork, which has too many bricks to model."""
    brick = name == "brick"
    sx, sy = (2.7, 2.4) if brick else (4.8, 4.8)
    bed = cut(Photo("Concrete037"), (0, 0, S, S), S, S, sy, sx, inset=0, tone=style["mortar"], share=0.95, saturation=0.5, gain=0.75)
    f, height = bed, np.full((S, S), -0.012 if brick else -0.02, F)
    courses = 24 if brick else 12
    heights = np.full(courses, 1.0) if brick else rng.uniform(0.8, 1.2, courses)
    lines = np.concatenate([[0], np.cumsum(heights) / heights.sum()]) * S
    joint = 0.011 if brick else 0.013
    for c in range(courses):
        if brick:
            widths, start = np.tile([0.30, 0.15], 6), 0.0 if c % 2 else 0.225
        else:
            widths = rng.uniform(0.45, 1.0, 7)
            widths, start = widths * sx / widths.sum(), rng.uniform(0, sx)
        ys = np.arange(int(round(lines[c] + joint / 2 / sy * S)), int(round(lines[c + 1] - joint / 2 / sy * S)))
        at = start
        for width in widths:
            face = faces[rng.integers(16 if rng.random() < 0.6 else len(faces))]
            x0, x1 = (at + joint / 2) / sx * S, (at + width - joint / 2) / sx * S
            at += width
            xs = np.arange(int(round(x0)), int(round(x1)))
            # A header shows half a stretcher, so that its grain keeps its size.
            part = min(1.0, width / ((lines[c + 1] - lines[c]) / S * sy) / 2) if brick else 1.0
            u0 = rng.uniform(0, 1 - part) if part < 1 else 0
            size = (face.h, face.w)
            crop = np.s_[:, int(u0 * face.w):int((u0 + part) * face.w)]
            fit = lambda a: scaled(np.ascontiguousarray(a[crop]), len(ys), len(xs))
            flip = rng.random() < 0.5
            burnt = brick and width < 0.2 and rng.random() < 0.32
            tone = rng.uniform(0.88, 1.12) * (0.4 if burnt else 1)
            n = fit(face.normal)
            rgb, ao, rough = fit(face.rgb) * tone, fit(face.ao), fit(face.rough)
            if flip:
                n, rgb, ao, rough = n[:, ::-1] * np.array([-1, 1, 1], F), rgb[:, ::-1], ao[:, ::-1], rough[:, ::-1]
            # The arris: light catches it above, and the joint lies in its shadow.
            yy, xx = np.meshgrid((np.arange(len(ys)) + 0.5) / S * sy, (np.arange(len(xs)) + 0.5) / S * sx, indexing="ij")
            wide, high = len(xs) / S * sx, len(ys) / S * sy
            ex, ey, soft = np.minimum(xx, wide - xx), np.minimum(yy, high - yy), 0.007 if brick else 0.022
            tx, ty = np.clip(1 - ex / soft, 0, 1), np.clip(1 - ey / soft, 0, 1)
            n[..., 0] += tx * np.sign(xx - wide / 2) * 0.7
            n[..., 1] += ty * np.sign(high / 2 - yy) * 0.7
            target = np.ix_(ys % S, xs % S)
            f.rgb[target], f.normal[target] = rgb, n
            f.ao[target] = ao * (1 - 0.35 * np.maximum(tx, ty) ** 2)
            f.rough[target] = np.clip(rough * (0.5 if burnt else 1), 0.1, 1)
            height[target] = 0
    # Mortar in its groove is shaded.
    groove = np.clip((blur(height, 7) - height) / (0.012 if brick else 0.02), 0, 1)
    f.ao = np.clip(f.ao * (1 - 0.55 * groove), 0.15, 1)
    f.normal /= np.linalg.norm(f.normal, axis=-1, keepdims=True)
    encode(f"wall-{name}", f.rgb, f.normal, np.stack([f.ao, f.rough, f.metal], -1))
    return {"metres": [sx, sy]}

def works_atlas():
    rng = np.random.default_rng(23)
    atlas = Atlas(2048, 2048)
    woods = [("Planks012", 2.2, "#66503a"), ("Wood062", 1.3, "#5f4d3e"), ("Wood073", 1.4, "#6b553c"), ("Wood060", 1.3, "#5c4230"), ("Planks023A", 2.0, "#6e6253"), ("Wood059", 1.3, "#7b6f62")]
    for i in range(12):
        name, metres, tone = woods[i % 6]
        f = patch(rng, Photo(name), 128, 1024, min(0.25, metres / 9 if name.startswith("Planks012") else 0.25), min(2.0, metres * 0.95), metres, tone=tone, share=0.7, saturation=0.8, bump=1.3)
        f.sy, f.sx = 0.25, 2.0
        atlas.put("plank", i % 2 * 1024, i // 2 * 128, worn(f, 0.012, 0.5))
    for i in range(4):
        name, metres, tone = [("Wood062", 1.6, "#54412f"), ("Wood060", 1.6, "#4f3a29"), ("Wood059", 1.6, "#665747"), ("Wood073", 1.7, "#57442f")][i]
        f = patch(rng, Photo(name), 128, 1024, 0.28, 1.5, metres, tone=tone, share=0.8, saturation=0.75, bump=1.6)
        f.sx = 2.2
        atlas.put("beam", i % 2 * 1024, (6 + i // 2) * 128, worn(f, 0.018, 0.4, 0.15))
    for i in range(4):
        y, x = np.meshgrid(np.arange(128) / 128 * 0.25, np.arange(128) / 128 * 0.25, indexing="ij")
        base = patch(rng, Photo("Wood062"), 128, 128, 0.2, 0.2, 1.6)
        wobble = grey(base.rgb) / grey(base.rgb).mean()
        r = np.hypot(x - rng.uniform(0.08, 0.17), y - rng.uniform(0.08, 0.17)) + (wobble - 1) * 0.0035
        ring = np.abs((r / 0.0085) % 1 - 0.5) * 2
        split = np.abs(np.arctan2(y - 0.125, x - 0.125) - rng.uniform(-2, 2) + (wobble - 1) * 0.15)
        height = ring * 0.0008 - np.clip(1 - split / 0.05, 0, 1) * 0.006
        atlas.put("endgrain", i * 128, 8 * 128, worn(drawn(128, 128, 0.25, 0.25, colour("#6a523a") * (0.65 + 0.45 * ring * wobble)[..., None], height, 0.9), 0.015, 0.4))
    # Wrought iron: hammered black, worn bright on its edges, rusting where the wet stays.
    iron = lambda name, h, w, sy, sx, tone, share, gain=1.0: worn(patch(rng, Photo(name), h, w, sy, sx, 1.1, tone=tone, share=share, gain=gain, bump=1.4), 0.007, 0, 0.8)
    strap = iron("Metal046B", 128, 512, 0.09, 0.8, "#35343a", 0.8)
    y, x = np.meshgrid((np.arange(128) + 0.5) / 128 * 0.09, (np.arange(512) + 0.5) / 512 * 0.8, indexing="ij")
    for cx in np.arange(0.1, 0.8, 0.2):  # clenched nail heads
        dx, dy = (x - cx) / 0.016, (y - 0.045) / 0.016
        inside = np.hypot(dx, dy) < 1
        strap.normal[inside] = np.stack([dx, -dy, np.sqrt(np.clip(1.15 - dx ** 2 - dy ** 2, 0.1, None))], -1)[inside]
        strap.rgb[inside] *= 1.35
        strap.ao[(np.hypot(dx, dy) < 1.35) & ~inside] *= 0.5
    strap.normal /= np.linalg.norm(strap.normal, axis=-1, keepdims=True)
    atlas.put("strap", 512, 8 * 128, strap)
    atlas.put("iron", 1024, 8 * 128, iron("Metal046B", 128, 512, 0.2, 0.8, "#3b3a3d", 0.8))
    atlas.put("rust", 1536, 8 * 128, iron("Metal055C", 128, 512, 0.2, 0.8, "#6b3a22", 0.5, 0.8))
    lichen = Photo("Rock043S")
    clay = Photo("RoofingTiles006")
    slates, clays = ["#48535d", "#525c66", "#3f4953", "#565c68"], ["#a5583b", "#92492f", "#b06a48", "#824030"]
    for group, row in (("slate", 9), ("tile", 11)):
        for i in range(16):
            old = i >= 8
            if group == "slate":
                f = patch(rng, Photo("Rock030" if i % 2 else "Rock041"), 256, 128, 0.36, 0.30, 1.5, tone=slates[rng.integers(4)], share=0.94, saturation=0.3, bump=0.8)
            else:
                k, (cx, cy) = S // 8, rng.integers(0, 8, 2)
                f = cut(clay, (cx * k + 8, cy * k + 8, cx * k + k - 8, cy * k + k - 30), 256, 128, 0.36, 0.22, inset=0, tone=clays[rng.integers(4)], share=0.7, gain=rng.uniform(0.85, 1.1))
                grain = patch(rng, Photo("Concrete037"), 256, 128, 0.36, 0.22, 1.4)
                f.rgb = np.clip(f.rgb * (grey(grain.rgb) / grey(grain.rgb).mean())[..., None] ** 0.7, 0, 1)
                f.normal[..., :2] = f.normal[..., :2] * 0.25 + grain.normal[..., :2] * 0.7
                f.normal /= np.linalg.norm(f.normal, axis=-1, keepdims=True)
            if old:
                spots = patch(rng, lichen, 256, 128, 0.36, 0.3, 1.3, saturation=0.9)
                g = grey(spots.rgb)
                where = np.clip((g - np.quantile(g, 0.55)) / (np.quantile(g, 0.9) - np.quantile(g, 0.55)), 0, 1)[..., None] * 0.6
                f.rgb = f.rgb * (1 - where) * 0.85 + spots.rgb * where
            f.rough = np.clip(f.rough * 0 + (0.68 if group == "slate" else 0.86), 0, 1)
            atlas.put(f"{group}Aged" if old else group, i * 128, row * 128, worn(f, 0.008, 0.45, 0.1), inset=3)
    atlas.put("plaster", 0, 13 * 128, patch(rng, Photo("Plaster007"), 256, 512, 0.6, 1.2, 2.4, tone="#cfc5ae", share=0.6))
    y, x = np.meshgrid(np.arange(256) / 256 * 0.10, np.arange(512) / 512 * 0.2, indexing="ij")
    t = (x / 0.05 + y / 0.10) % 1
    lay = np.sqrt(np.clip(1 - (2 * t - 1) ** 2, 0, 1)) * 0.004 + np.sin((x * 2.2 - y) / 0.0016) * 0.00025
    atlas.put("rope", 512, 13 * 128, drawn(256, 512, 0.10, 0.2, colour("#8d7449") * (0.55 + lay / 0.004 * 0.5)[..., None], lay, 0.95))
    y, x = np.meshgrid(np.arange(256) / 256 * 0.5, np.arange(256) / 256 * 0.5, indexing="ij")
    a, b = (x + y) / 0.11, (x - y) / 0.11
    lead = np.minimum(np.abs((a % 1) - 0.5), np.abs((b % 1) - 0.5)) < 0.05
    pane = (np.floor(a - 0.5) * 7 + np.floor(b - 0.5) * 13) % 5
    tilt = np.where(lead, 0.004, ((x * (pane - 2) + y * ((pane * 3) % 5 - 2)) * 0.012))
    atlas.put("glass", 1024, 13 * 128, drawn(256, 256, 0.5, 0.5, np.where(lead[..., None], colour("#3a3b38"), colour("#1a2626") * (0.6 + pane[..., None] * 0.2)), tilt, np.where(lead, 0.6, 0.08)))
    atlas.put("lead", 1280, 13 * 128, patch(rng, Photo("Metal061C"), 256, 256, 0.5, 0.5, 1.4, tone="#7b8186", share=0.9))
    weave = np.sin(x / 0.0022) * np.sin(y / 0.0022)
    old = grey(patch(rng, Photo("Plaster005"), 256, 256, 1.0, 1.0, 2.0).rgb)
    atlas.put("cloth", 1536, 13 * 128, drawn(256, 256, 0.5, 0.5, colour("#e4dccb") * (old / old.mean() * (0.95 + 0.05 * weave))[..., None], weave * 0.00025, 0.95))
    atlas.put("wood", 1792, 13 * 128, patch(rng, Photo("Wood073"), 256, 256, 0.5, 0.5, 1.3, tone="#6f573d", share=0.7, saturation=0.8))
    return atlas.save("works")


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    for name, style in STYLES.items():
        if name in ONLY:
            cells, faces, rng = stone_atlas(name, style)
            (OUT / f"{name}.json").write_text(json.dumps({"stone": {name: cells}, "wall": {name: wall_tile(name, style, faces, rng)}}))
    if "works" in ONLY:
        (OUT / "works.json").write_text(json.dumps({"works": works_atlas()}))
    if Photo.loaded:
        (OUT / f"photographs-{'-'.join(sorted(ONLY))}.json").write_text(json.dumps({p.name: p.sha for p in Photo.loaded.values()}, indent=1))
    # Whatever has been made so far, in one file.
    data = {"stone": {}, "wall": {}}
    for name in [*STYLES, "works"]:
        if (OUT / f"{name}.json").exists():
            for key, value in json.loads((OUT / f"{name}.json").read_text()).items():
                data[key] = {**data.get(key, {}), **value}
    # The average colour of every cell, in linear light, so that a test can compare the levels of a piece without a renderer.
    def mean(name, uv=(0, 0, 1, 1)):
        if name not in pictures:
            pictures[name] = linear(np.asarray(Image.open(OUT / f"{name}-color.png").convert("RGB"), F) / 255)
        h, w = pictures[name].shape[:2]
        return [round(float(v), 4) for v in pictures[name][round(uv[1] * h):round(uv[3] * h), round(uv[0] * w):round(uv[2] * w)].mean((0, 1))]
    pictures = {}
    for name, atlas in [*((f"stone-{n}", a) for n, a in data["stone"].items()), *([("works", data["works"])] if "works" in data else [])]:
        for cells in atlas["cells"].values():
            for one in cells:
                one["mean"] = mean(name, one["uv"])
    for name, wall in data["wall"].items():
        wall["mean"] = mean(f"wall-{name}")
    (OUT / "atlas.json").write_text(json.dumps(data, separators=(",", ":")))

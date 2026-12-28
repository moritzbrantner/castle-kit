// Where fallen stone goes. It lands in front of and behind the wall, slides until no slope is steeper than loose
// stone allows, and takes up more room than it did in the wall.
import { random } from "@moritzbrantner/asset-kit-core";
import * as THREE from "three";
import { Batch, type Tint } from "./batch.ts";
import { block, uvIn } from "./dress.ts";
import { atlases, cell, type StoneName } from "./surface.ts";

/** Loose rubble takes about 1.4 times the room of the masonry it came from. */
export const BULK = 1.4;
/** The steepest slope of tumbled stone: about 37 degrees. An old pile has crept flatter. */
export const REPOSE = 0.75;

export type Heap = {
  x0: number; z0: number; step: number; w: number; h: number;
  /** Ground without rubble, and the depth of rubble on it. */
  ground: Float32Array; depth: Float32Array;
  volume(): number;
  /** Height of the surface at a place. */
  top(x: number, z: number): number;
  rubble(x: number, z: number): number;
};
export type Deposit = { x: number; z: number; volume: number };

/**
 * Pile deposits up and let them slide. `wall(x, z)` gives the height up to which something solid stands there,
 * which rubble cannot pass until it is that high.
 */
export function heap(area: { x0: number; z0: number; x1: number; z1: number }, step: number, ground: (x: number, z: number) => number, deposits: Iterable<Deposit>, options: { wall?: (x: number, z: number) => number; slope?: number; bulk?: number } = {}): Heap {
  const w = Math.ceil((area.x1 - area.x0) / step), h = Math.ceil((area.z1 - area.z0) / step), n = w * h;
  const earth = new Float32Array(n), depth = new Float32Array(n), solid = new Float32Array(n).fill(-Infinity);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const x = area.x0 + (i + 0.5) * step, z = area.z0 + (j + 0.5) * step;
    earth[j * w + i] = ground(x, z);
    if (options.wall) solid[j * w + i] = options.wall(x, z);
  }
  const bulk = options.bulk ?? BULK, slope = (options.slope ?? REPOSE) * step;
  for (const d of deposits) {
    const i = Math.min(w - 1, Math.max(0, Math.floor((d.x - area.x0) / step))), j = Math.min(h - 1, Math.max(0, Math.floor((d.z - area.z0) / step)));
    depth[j * w + i] += (d.volume * bulk) / (step * step);
  }
  // Slide: every cell hands its excess over the steepest slope to its lower neighbours. Nothing is created or lost.
  const queue: number[] = [], queued = new Uint8Array(n);
  const push = (c: number) => { if (!queued[c]) { queued[c] = 1; queue.push(c); } };
  for (let c = 0; c < n; c++) if (depth[c] > 0) push(c);
  const ways = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]];
  for (let head = 0, guard = n * 900; head < queue.length && guard > 0; head++, guard--) {
    const c = queue[head];
    queued[c] = 0;
    const i = c % w, j = (c - i) / w, top = earth[c] + depth[c];
    let best = -1, most = 0;
    for (const [di, dj, far] of ways) {
      const x = i + di, y = j + dj;
      if (x < 0 || y < 0 || x >= w || y >= h) continue;
      const o = y * w + x, other = Math.max(earth[o] + depth[o], solid[o]);
      // Rubble inside the wall's own footprint has only the gaps to leave through.
      const excess = top - other - slope * far;
      if (excess > most) { most = excess; best = o; }
    }
    if (best >= 0 && most > 0.004) {
      const move = Math.min(depth[c], most / 2);
      if (move > 1e-4) {
        depth[c] -= move;
        depth[best] += move;
        push(c); push(best);
        for (const [di, dj] of ways) { const x = i + di, y = j + dj; if (x >= 0 && y >= 0 && x < w && y < h && depth[y * w + x] > 0) push(y * w + x); }
      }
    }
    if (head > 200_000) { queue.splice(0, head + 1); head = -1; }
  }
  const sample = (field: (c: number) => number, x: number, z: number) => {
    const fx = Math.min(w - 1.001, Math.max(0, (x - area.x0) / step - 0.5)), fz = Math.min(h - 1.001, Math.max(0, (z - area.z0) / step - 0.5));
    const i = Math.floor(fx), j = Math.floor(fz), a = fx - i, b = fz - j, c = j * w + i;
    return (field(c) * (1 - a) + field(c + 1) * a) * (1 - b) + (field(c + w) * (1 - a) + field(c + w + 1) * a) * b;
  };
  return {
    x0: area.x0, z0: area.z0, step, w, h, ground: earth, depth,
    volume: () => depth.reduce((a, b) => a + b, 0) * step * step,
    top: (x, z) => sample((c) => earth[c] + depth[c], x, z),
    rubble: (x, z) => sample((c) => depth[c], x, z),
  };
}

// ---------------------------------------------------------------- broken stone
/** A lump broken from a block: a box with corners knocked off and faces out of true. */
export function lump(batch: Batch, matrix: THREE.Matrix4, size: [number, number, number], stone: StoneName, seed: number, tint: (p: THREE.Vector3, up: number) => Tint, old = 0) {
  const r = random(`lump/${seed}`), atlas = atlases.stone[stone];
  const nudge = [0, 1, 2].map(() => [r.range(-1, 1), r.range(-1, 1), r.range(-1, 1), r.range(-1, 1)]);
  block(batch, matrix, size, Math.min(...size) * r.range(0.16, 0.34), {
    slot: "stone",
    // One or two faces are still dressed. The rest is broken.
    cell: (f) => (f < 1 + (seed % 2) ? cell(atlas, r() < old ? "aged" : "face", r()) : cell(atlas, r() < old ? "cutAged" : r() < 0.25 ? "core" : "cut", 0)),
  }, tint, (p) => {
    const s = [Math.sign(p.x), Math.sign(p.y), Math.sign(p.z)], k = 0.16;
    p.x *= 1 + k * (nudge[0][0] * s[1] + nudge[0][1] * s[2]) - 0.08;
    p.y *= 1 + k * (nudge[1][0] * s[0] + nudge[1][1] * s[2]) - 0.08;
    p.z *= 1 + k * (nudge[2][0] * s[0] + nudge[2][1] * s[1]) - 0.08;
  });
}

/** The surface of a heap: mortar and small stuff, sunk a little so that the lumps on it stand proud. */
export function heapMesh(batch: Batch, pile: Heap, stone: StoneName, tint: (p: THREE.Vector3, up: number) => Tint, seed: number | string) {
  const { w, h, step, x0, z0, depth, ground } = pile, r = random(`${seed}/heap`), rough = Float32Array.from({ length: (w + 1) * (h + 1) }, () => r());
  const skin = cell(atlases.stone[stone], "core", 0), scale = 1 / 2.2;
  const node = (i: number, j: number) => {
    let deep = 0, low = 0, n = 0;
    for (const [a, b] of [[-1, -1], [0, -1], [-1, 0], [0, 0]]) { const x = i + a, y = j + b; if (x >= 0 && y >= 0 && x < w && y < h) { deep += depth[y * w + x]; low += ground[y * w + x]; n++; } }
    deep /= n; low /= n;
    const lift = Math.min(1, deep / 0.25);
    return new THREE.Vector3(x0 + i * step + (rough[j * (w + 1) + i] - 0.5) * step * 0.5 * lift, low + deep - 0.05 + (rough[(j * (w + 1) + i * 7) % rough.length] - 0.5) * 0.16 * lift, z0 + j * step);
  };
  const grid = new Map<number, THREE.Vector3>(), at = (i: number, j: number) => { const k = j * (w + 1) + i; let p = grid.get(k); if (!p) grid.set(k, p = node(i, j)); return p; };
  const normal = new THREE.Vector3(), dx = new THREE.Vector3(), dz = new THREE.Vector3(), ids = new Map<string, number>();
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    if (depth[j * w + i] < 0.012) continue;
    // Mirror every other tile of the texture, which hides its edge inside the atlas.
    const tileX = Math.floor(i * step * scale), tileZ = Math.floor(j * step * scale * 2);
    const vertex = (a: number, b: number) => {
      const key = `${a}/${b}/${tileX}/${tileZ}`, found = ids.get(key);
      if (found !== undefined) return found;
      dx.subVectors(at(Math.min(w, a + 1), b), at(Math.max(0, a - 1), b));
      dz.subVectors(at(a, Math.min(h, b + 1)), at(a, Math.max(0, b - 1)));
      normal.crossVectors(dz, dx).normalize();
      const s = Math.min(1, Math.max(0, a * step * scale - tileX)), t = Math.min(1, Math.max(0, b * step * scale * 2 - tileZ)), p = at(a, b);
      const id = batch.vertex("stone", p, normal, ...uvIn(skin, tileX % 2 ? 1 - s : s, tileZ % 2 ? 1 - t : t), tint(p, normal.y));
      ids.set(key, id);
      return id;
    };
    const p = vertex(i, j), q = vertex(i + 1, j), s = vertex(i + 1, j + 1), t = vertex(i, j + 1);
    batch.tri("stone", p, t, s);
    batch.tri("stone", p, s, q);
  }
}

/** Broken stone all over a heap, from fist size to as much as a man can lift, thicker where the heap is deep. */
export function debris(batch: Batch, pile: Heap, stone: StoneName, tint: (p: THREE.Vector3, up: number) => Tint, seed: number | string, options: { /** Pieces on a square metre. */ perMetre?: number; most?: number; old?: number } = {}) {
  const { w, step, x0, z0, depth } = pile, { perMetre = 34, most = 5000, old = 0 } = options, r = random(`${seed}/debris`), cells: number[] = [];
  for (let c = 0; c < depth.length; c++) if (depth[c] > 0.015) cells.push(c);
  const want = cells.length * step * step * perMetre, share = Math.min(1, most / Math.max(1, want)) * perMetre * step * step, m = new THREE.Matrix4(), q = new THREE.Euler();
  for (const c of cells) {
    const i = c % w, j = Math.floor(c / w), n = share * Math.min(1, 0.35 + depth[c] * 3);
    for (let k = Math.floor(n + r()); k > 0; k--) {
      const x = x0 + (i + r()) * step, z = z0 + (j + r()) * step, s = 0.07 + 0.27 * r() ** 2.6, size: [number, number, number] = [s * r.range(0.9, 1.7), s * r.range(0.55, 0.95), s * r.range(0.7, 1.2)];
      m.makeRotationFromEuler(q.set(r.range(-0.7, 0.7), r() * 7, r.range(-0.7, 0.7))).setPosition(x, pile.top(x, z) - 0.03 + size[1] * 0.18, z);
      const tone = r.range(0.78, 1);
      lump(batch, m, size, stone, r.int(0, 1e6), (p, up) => { const t = tint(p, up); return [t[0] * tone, t[1] * tone, t[2] * tone]; }, old);
    }
  }
}

// ---------------------------------------------------------------- the fall itself
export const GRAVITY = 9.81;
export type Flight = { from: THREE.Vector3; to: THREE.Vector3; /** When it lets go, and how long it falls. */ start: number; time: number; spin: THREE.Vector3; rest: THREE.Quaternion; lift: number };

/** A path under gravity from where a stone was to where it lies. `push` throws it up a little first. */
export function flight(from: THREE.Vector3, to: THREE.Vector3, start: number, lift: number, spin: THREE.Vector3, rest: THREE.Quaternion): Flight {
  const drop = Math.max(0, from.y - to.y);
  return { from, to, start, lift, time: (lift + Math.sqrt(lift * lift + 2 * GRAVITY * drop)) / GRAVITY, spin, rest };
}
const turn = new THREE.Quaternion(), axis = new THREE.Vector3();
/** Pose at a moment. It can be asked in any order. */
export function pose(f: Flight, time: number, position: THREE.Vector3, rotation: THREE.Quaternion, upright: THREE.Quaternion) {
  const t = Math.min(f.time, Math.max(0, time - f.start)), k = f.time > 0 ? t / f.time : 1;
  position.lerpVectors(f.from, f.to, k);
  position.y = k >= 1 ? f.to.y : f.from.y + f.lift * t - (GRAVITY * t * t) / 2;
  // Tumble on the way, and arrive in the pose it lies in.
  const angle = f.spin.length() * f.time * (1 - k);
  rotation.slerpQuaternions(upright, f.rest, Math.min(1, k * 1.0));
  if (k > 0 && k < 1) rotation.premultiply(turn.setFromAxisAngle(axis.copy(f.spin).normalize(), Math.sin(k * Math.PI) * Math.min(angle, 2.5)));
}

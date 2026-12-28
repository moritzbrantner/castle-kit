// Roofs covered the way a roof is covered: courses of slates or tiles from the eaves up, each lapped over the joint
// of the two below, on boards and rafters that show where the covering is gone.
import { random } from "@moritzbrantner/asset-kit-core";
import * as THREE from "three";
import { type Batch, times, type Tint } from "./batch.ts";
import { block, placed, uvIn, workSkin } from "./dress.ts";
import { atlases, cell } from "./surface.ts";

export type Cover = "slate" | "tile" | "barrel";
export type Slope = {
  /** Length of the slope and its width at a share of the way up, in metres. */
  length: number; width(t: number): number;
  /** A point: x from 0 to 1 along the course, t from 0 to 1 up the slope, raised by h. */
  at(x: number, t: number, h: number): THREE.Vector3;
  closed?: boolean;
};
/** Where the flat foot of a conical roof meets its steep part. */
const KINK = 0.2;
const covers: Record<Cover, { show: number; wide: number; thick: number }> = { slate: { show: 0.24, wide: 0.27, thick: 0.018 }, tile: { show: 0.21, wide: 0.2, thick: 0.026 }, barrel: { show: 0.36, wide: 0.25, thick: 0.03 } };

export function cover(batch: Batch, slope: Slope, kind: Cover, options: { age: number; seed: number | string; weather: (p: THREE.Vector3, up: number, tone: number) => Tint; scale?: number }) {
  const r = random(`${options.seed}/roof`), k = (options.scale ?? 1) * (batch.coarse ? 2.6 : 1), spec = covers[kind], show = spec.show * k, wide = spec.wide * k, thick = spec.thick * k;
  const courses = Math.max(2, Math.round(slope.length / show)), group = kind === "slate" ? "slate" : "tile";
  const p = [0, 0, 0, 0].map(() => new THREE.Vector3());
  // The boards under it.
  const boards = cell(atlases.works, "plank", 0.3), steps = slope.closed ? 24 : 1, rows = slope.closed ? [0, KINK, 1] : [0, 1];
  for (let i = 0; i < steps; i++) for (let j = 0; j + 1 < rows.length; j++) {
    const a = i / steps, b = (i + 1) / steps, quad = [slope.at(a, rows[j], -0.02), slope.at(b, rows[j], -0.02), slope.at(b, rows[j + 1], -0.02), slope.at(a, rows[j + 1], -0.02)];
    batch.face("works", quad, [uvIn(boards, 0, 0), uvIn(boards, 1, 0), uvIn(boards, 1, 1), uvIn(boards, 0, 1)], [0.3, 0.27, 0.24]);
    batch.face("works", [...quad].reverse(), [uvIn(boards, 0, 0), uvIn(boards, 1, 0), uvIn(boards, 1, 1), uvIn(boards, 0, 1)], [0.5, 0.45, 0.4]);
  }
  for (let c = 0; c < courses; c++) {
    const t0 = Math.max(0, (c - 0.12) / courses), t1 = Math.min(1, (c + 1.12) / courses), w = slope.width((t0 + t1) / 2);
    if (w < 0.08) continue;
    const n = Math.max(slope.closed ? 5 : 1, Math.round(w / wide)), shift = slope.closed ? r() : c % 2 ? 0.5 : 0;
    for (let i = shift && !slope.closed ? -1 : 0; i < n; i++) {
      const tone = r(), a = i + shift, b = a + 1, x0 = slope.closed ? a / n : Math.max(0, a / n), x1 = slope.closed ? b / n : Math.min(1, b / n);
      if (x1 - x0 < 0.02 / w) continue;
      if (r() < Math.max(0, options.age - 0.35) * 0.05) continue;
      const slip = r() < options.age * 0.03 ? r() * 0.5 / courses : 0, skew = (r() - 0.5) * 0.10 / courses, gap = 0.006 / w, lift = thick * (0.9 + r() * 0.5) + (kind === "barrel" ? 0.01 : 0);
      const skin = cell(atlases.works, r() < options.age ? `${group}Aged` : group, r()), bottom = Math.max(-0.02, t0 - slip);
      const tint = (v: THREE.Vector3) => times(options.weather(v, kind === "slate" ? 0.2 : 0.6, tone), 0.8 + tone * 0.2);
      if (kind === "barrel") {
        // Covers over pans: an arch of clay with a hollow beside it.
        const segments = 5, ids: number[][] = [[], []];
        for (let s = 0; s <= segments; s++) {
          const q = s / segments, x = x0 + (x1 - x0) * q, hump = Math.sin(Math.min(1, q / 0.62) * Math.PI) * 0.075 * k - (q > 0.62 ? Math.sin(((q - 0.62) / 0.38) * Math.PI) * 0.028 * k : 0);
          const slant = Math.cos(Math.min(1, q / 0.62) * Math.PI) * 0.8;
          for (const [e, t, h] of [[0, bottom, hump + lift + 0.012], [1, t1, hump * 0.85 + 0.006]] as const) {
            p[0].copy(slope.at(x, t, h));
            p[1].copy(slope.at(Math.min(1.001, x + 0.002), t, h)).sub(slope.at(x, t, h));
            p[2].copy(slope.at(x, Math.min(1, t + 0.01), h)).sub(slope.at(x, Math.min(0.99, t), h));
            p[3].crossVectors(p[1], p[2]).normalize().addScaledVector(p[1].normalize(), q < 0.62 ? -slant : 0).normalize();
            ids[e].push(batch.vertex("works", p[0], p[3], ...uvIn(skin, q, e), tint(p[0])));
          }
        }
        for (let s = 0; s < segments; s++) { batch.tri("works", ids[0][s], ids[0][s + 1], ids[1][s + 1]); batch.tri("works", ids[0][s], ids[1][s + 1], ids[1][s]); }
        for (let s = 0; s < segments; s++) {
          const [a0, a1] = [s, s + 1].map((e) => { const q = e / segments, x = x0 + (x1 - x0) * q, hump = Math.sin(Math.min(1, q / 0.62) * Math.PI) * 0.075 * k; return [slope.at(x, bottom, hump + lift + 0.012), slope.at(x, bottom, -0.01)] as const; });
          batch.face("works", [a0[1], a1[1], a1[0], a0[0]], [uvIn(skin, 0, 0), uvIn(skin, 0.2, 0), uvIn(skin, 0.2, 0.1), uvIn(skin, 0, 0.1)], [0.35, 0.3, 0.27]);
        }
        continue;
      }
      p[0].copy(slope.at(x0 + gap, bottom + skew, lift));
      p[1].copy(slope.at(x1 - gap, bottom - skew, lift));
      p[2].copy(slope.at(x1 - gap, t1, 0.002));
      p[3].copy(slope.at(x0 + gap, t1, 0.002));
      batch.face("works", p, [uvIn(skin, 0, 0), uvIn(skin, 1, 0), uvIn(skin, 1, 1), uvIn(skin, 0, 1)], p.map(tint));
      const low0 = slope.at(x0 + gap, bottom + skew, lift - thick), low1 = slope.at(x1 - gap, bottom - skew, lift - thick);
      batch.face("works", [low0, low1, p[1], p[0]], [uvIn(skin, 0, 0), uvIn(skin, 1, 0), uvIn(skin, 1, 0.07), uvIn(skin, 0, 0.07)], [0.5, 0.5, 0.5]);
    }
  }
}

/** A flat slope between an eave and a ridge, seen from outside: eave left, eave right, ridge right, ridge left. */
export function plane(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3): Slope {
  const low = a.distanceTo(b), high = d.distanceTo(c), middle = a.clone().add(b).multiplyScalar(0.5), top = c.clone().add(d).multiplyScalar(0.5);
  const normal = b.clone().sub(a).cross(top.clone().sub(a)).normalize();
  return { length: middle.distanceTo(top), width: (t) => low + (high - low) * t, at: (x, t, h) => a.clone().lerp(b, x).lerp(d.clone().lerp(c, x), t).addScaledVector(normal, h) };
}
export function cone(centre: THREE.Vector3, radius: number, height: number, flare = 0.12): Slope {
  // A slight sprocket at the eaves throws the rain clear of the wall.
  const wide = (t: number) => radius * (1 - t) + radius * flare * Math.max(0, 1 - t / KINK);
  const slant = Math.hypot(radius, height), nx = height / slant, ny = radius / slant;
  return {
    length: slant, closed: true, width: (t) => 2 * Math.PI * wide(t),
    at(x, t, h) { const a = -x * Math.PI * 2, r = wide(t) + h * nx; return new THREE.Vector3(centre.x + Math.cos(a) * r, centre.y + t * height + h * ny, centre.z + Math.sin(a) * r); },
  };
}
type Dressing = { age: number; seed: number | string; weather: (p: THREE.Vector3, up: number, tone: number) => Tint };

/** Hip or ridge: a row of saddle pieces. */
export function ridge(batch: Batch, from: THREE.Vector3, to: THREE.Vector3, kind: Cover, d: Dressing) {
  const n = Math.max(1, Math.round(from.distanceTo(to) / 0.42)), along = to.clone().sub(from), r = random(`${d.seed}/ridge`), upward = new THREE.Vector3(0, 1, 0);
  if (Math.abs(along.clone().normalize().y) > 0.98) return;
  for (let i = 0; i < n; i++) {
    const tone = r(), middle = from.clone().addScaledVector(along, (i + 0.5) / n);
    block(batch, placed(middle, along, upward), [along.length() / n + 0.05, 0.1, 0.26], 0.045, { slot: "works", cell: (f) => cell(atlases.works, kind === "slate" ? "lead" : tone < d.age ? "tileAged" : "tile", (tone * 7 + f * 0.3) % 1) }, (p, up) => times(d.weather(p, up, tone), 0.85));
  }
}
/** A turned finial with a spike. */
export function finial(batch: Batch, at: THREE.Vector3, height: number, group = "lead") {
  const skin = cell(atlases.works, group, 0), profile = [[0.16, 0], [0.13, 0.1], [0.06, 0.2], [0.05, 0.34], [0.12, 0.42], [0.14, 0.5], [0.1, 0.58], [0.035, 0.64], [0.022, 0.85], [0.0, 1]], n = 10;
  const ids = profile.map(([r, y], j) => Array.from({ length: n + 1 }, (_, i) => {
    const a = (-i / n) * Math.PI * 2, before = profile[Math.max(0, j - 1)], after = profile[Math.min(profile.length - 1, j + 1)];
    const normal = new THREE.Vector3(Math.cos(a) * (after[1] - before[1]) * height, before[0] - after[0], Math.sin(a) * (after[1] - before[1]) * height).normalize();
    return batch.vertex("works", new THREE.Vector3(at.x + Math.cos(a) * r, at.y + y * height, at.z + Math.sin(a) * r), normal, ...uvIn(skin, i / n, y), [0.9, 0.9, 0.9]);
  }));
  for (let j = 0; j + 1 < ids.length; j++) for (let i = 0; i < n; i++) { batch.tri("works", ids[j][i], ids[j][i + 1], ids[j + 1][i + 1]); batch.tri("works", ids[j][i], ids[j + 1][i + 1], ids[j + 1][i]); }
}
export function beam(batch: Batch, from: THREE.Vector3, to: THREE.Vector3, size: [number, number], pick = 0.4, group = "beam", tint: Tint = [0.85, 0.85, 0.85], upward = new THREE.Vector3(0, 1, 0)) {
  const along = to.clone().sub(from), length = along.length();
  if (length < 0.01) return;
  const safe = Math.abs(along.y) / length > 0.96 ? new THREE.Vector3(1, 0, 0) : upward;
  block(batch, placed(from.clone().add(to).multiplyScalar(0.5), along, safe), [length, size[0], size[1]], Math.min(0.02, size[0] * 0.18), workSkin(group, pick), () => tint);
}

/** A conical roof with its wall plate, rafter feet and finial. */
export function coneRoof(batch: Batch, centre: THREE.Vector3, radius: number, height: number, kind: Cover, d: Dressing) {
  cover(batch, cone(centre, radius, height), kind, d);
  const n = Math.round(radius * 5);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2, x = Math.cos(a), z = Math.sin(a);
    beam(batch, new THREE.Vector3(centre.x + x * radius * 0.7, centre.y + 0.02, centre.z + z * radius * 0.7), new THREE.Vector3(centre.x + x * (radius * 1.08), centre.y - 0.07, centre.z + z * (radius * 1.08)), [0.12, 0.1], (i * 0.37) % 1);
  }
  finial(batch, new THREE.Vector3(centre.x, centre.y + height - 0.16, centre.z), 1.5);
}
/** Four slopes over a rectangle. `corners` run counterclockwise seen from above, starting at an eave. */
export function hipRoof(batch: Batch, corners: THREE.Vector3[], height: number, kind: Cover, d: Dressing) {
  const [a, b, c, e] = corners, long = a.distanceTo(b), wide = b.distanceTo(c), half = Math.min(long, wide) / 2;
  const middle = a.clone().add(c).multiplyScalar(0.5).add(new THREE.Vector3(0, height, 0)), alongAB = long >= wide;
  const axis = (alongAB ? b.clone().sub(a) : c.clone().sub(b)).normalize(), run = Math.max(0, Math.max(long, wide) / 2 - half);
  const r0 = middle.clone().addScaledVector(axis, -run), r1 = middle.clone().addScaledVector(axis, run);
  const slopes: [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3][] = alongAB ? [[a, b, r1, r0], [b, c, r1, r1], [c, e, r0, r1], [e, a, r0, r0]] : [[a, b, r0, r0], [b, c, r1, r0], [c, e, r1, r1], [e, a, r0, r1]];
  slopes.forEach((s, i) => cover(batch, plane(...s), kind, { ...d, seed: `${d.seed}/${i}` }));
  slopes.forEach(([p, , , t], i) => ridge(batch, p, t, kind, { ...d, seed: `${d.seed}/hip${i}` }));
  if (run > 0.3) ridge(batch, r0, r1, kind, d);
  for (const p of run > 0.3 ? [r0, r1] : [middle]) finial(batch, p.clone().add(new THREE.Vector3(0, -0.05, 0)), 1.1);
}
/** Two slopes between gables that stand on their own. */
export function saddleRoof(batch: Batch, eaves: [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3], height: number, kind: Cover, d: Dressing) {
  const [a, b, c, e] = eaves, up = new THREE.Vector3(0, height, 0);
  const r0 = a.clone().add(e).multiplyScalar(0.5).add(up), r1 = b.clone().add(c).multiplyScalar(0.5).add(up);
  cover(batch, plane(a, b, r1, r0), kind, { ...d, seed: `${d.seed}/a` });
  cover(batch, plane(c, e, r0, r1), kind, { ...d, seed: `${d.seed}/b` });
  ridge(batch, r0, r1, kind, d);
  const n = Math.max(2, Math.round(a.distanceTo(b) / 0.9));
  for (let i = 0; i <= n; i++) for (const [p, q] of [[a, b], [e, c]] as const) {
    const foot = p.clone().lerp(q, i / n), top = r0.clone().lerp(r1, i / n), way = top.clone().sub(foot).normalize();
    beam(batch, foot.clone().addScaledVector(way, -0.12).add(new THREE.Vector3(0, -0.12, 0)), top.clone().add(new THREE.Vector3(0, -0.14, 0)), [0.13, 0.11], (i * 0.31) % 1);
  }
}

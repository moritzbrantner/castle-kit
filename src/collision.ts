// What a character bumps into and stands on, much simpler than what is drawn: floors along every way on foot, and
// solid blocks for walls, with the doors left open.
import * as THREE from "three";
import type { Castle } from "./castle.ts";
import type { Point } from "./frame.ts";
import { along, PARAPET, type Rect, SHELL, spot, STAIR, WALL } from "./plan.ts";

export type CollisionMesh = { vertices: number[][]; triangles: number[][] };
/** The floors lie this far above the blocks that carry them. */
const UNDER = 0.3;

export function collision(castle: Castle): CollisionMesh {
  const { plan: p, walkways } = castle, vertices: number[][] = [], triangles: number[][] = [], round3 = (n: number) => Math.round(n * 1000) / 1000;
  const put = (x: number, y: number, z: number) => vertices.push([x, y, z].map(round3)) - 1;
  /** An upright block over a convex footprint, given in either direction. */
  const prism = (foot: Point[], low: number, high: number) => {
    if (high - low < 0.02) return;
    const turn = foot.reduce((n, a, i) => { const b = foot[(i + 1) % foot.length]; return n + a[0] * b[1] - b[0] * a[1]; }, 0), ring = turn > 0 ? [...foot].reverse() : foot, n = ring.length;
    const a = ring.map(([x, z]) => put(x, low, z)), b = ring.map(([x, z]) => put(x, high, z));
    for (let i = 0; i < n; i++) { const j = (i + 1) % n; triangles.push([a[i], a[j], b[j]], [a[i], b[j], b[i]]); }
    for (let i = 1; i + 1 < n; i++) triangles.push([b[0], b[i], b[i + 1]], [a[0], a[i + 1], a[i]]);
  };
  /** Nobody on foot comes this close to the middle of a block. */
  const passed = (a: Point, b: Point, low: number, high: number) => walkways.some((w) => w.kind !== "court" && w.points.some((q, i) => {
    if (!i) return false;
    const o = w.points[i - 1], n = Math.max(1, Math.ceil(o.distanceTo(q) / 0.15));
    for (let k = 0; k <= n; k++) {
      const x = o.x + ((q.x - o.x) * k) / n, y = o.y + ((q.y - o.y) * k) / n, z = o.z + ((q.z - o.z) * k) / n;
      if (y + 1.8 < low || y > high) continue;
      const l = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2, t = Math.max(0, Math.min(1, ((x - a[0]) * (b[0] - a[0]) + (z - a[1]) * (b[1] - a[1])) / l));
      if (Math.hypot(x - a[0] - (b[0] - a[0]) * t, z - a[1] - (b[1] - a[1]) * t) < 0.5) return true;
    }
    return false;
  }));
  /** A wall between two corners in short lengths, open where a way leads through. */
  const shell = (a: Point, b: Point, thick: number, low: number, high: number) => {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.round(l / 0.6)), m: Point = [-(b[1] - a[1]) / l * thick, (b[0] - a[0]) / l * thick];
    const at = (t: number, d: number): Point => [a[0] + (b[0] - a[0]) * t + m[0] * d, a[1] + (b[1] - a[1]) * t + m[1] * d];
    for (let i = 0; i < n;) {
      const shut = (k: number) => !passed(at(k / n, 0.5), at((k + 1) / n, 0.5), low, high);
      if (!shut(i)) { i++; continue; }
      let j = i + 1;
      while (j < n && shut(j)) j++;
      prism([at(i / n, 0), at(j / n, 0), at(j / n, 1), at(i / n, 1)], low, high);
      i = j;
    }
  };
  const rect = (r: Rect, grow = 0): Point[] => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, z]) => spot(r, x * (r.half[0] + grow), z * (r.half[1] + grow)));

  for (const c of p.curtains) for (const s of c.stretches) {
    const at = (u: number, d: number) => along(c.a, c.b, u, -d);
    prism([at(s.u0, 0), at(s.u1, 0), at(s.u1, WALL), at(s.u0, WALL)], c.base, s.height - UNDER);
    prism([at(s.u0, 0), at(s.u1, 0), at(s.u1, PARAPET), at(s.u0, PARAPET)], s.height - UNDER, s.height + p.spec.style.merlon.sill + p.spec.style.merlon.height);
  }
  const round = p.spec.style.towers === "round";
  for (const t of p.towers) {
    const n = round ? 16 : 4, r = round ? t.radius : t.radius * Math.SQRT2, corner = (k: number): Point => { const a = round ? (k / n) * Math.PI * 2 : t.turn + Math.PI / 4 + (k * Math.PI) / 2; return [t.centre[0] + Math.cos(a) * r, t.centre[1] + Math.sin(a) * r]; };
    prism(Array.from({ length: n }, (_, k) => corner(k)), t.base, t.walk - UNDER);
    for (let k = 0; k < n; k++) shell(corner(k), corner(k + 1), SHELL * 0.8, t.walk - UNDER, t.deck + p.spec.style.merlon.sill);
    const floor = Array.from({ length: n }, (_, k) => { const [x, z] = corner(k); return put(t.centre[0] + (x - t.centre[0]) * 0.96, t.walk, t.centre[1] + (z - t.centre[1]) * 0.96); });
    for (let k = 1; k + 1 < n; k++) triangles.push([floor[0], floor[k + 1], floor[k]]);
  }
  const { gate: g } = p, gx = (s: number, d: number): Point => [g.centre[0] + g.along[0] * s + g.out[0] * d, g.centre[1] + g.along[1] * s + g.out[1] * d];
  for (const s of [-1, 1]) prism([gx(s * g.width / 2, 0), gx(s * g.side, 0), gx(s * g.side, -g.depth), gx(s * g.width / 2, -g.depth)], g.floor - 3, g.walk - UNDER);
  prism([gx(-g.width / 2, 0), gx(g.width / 2, 0), gx(g.width / 2, -g.depth), gx(-g.width / 2, -g.depth)], g.floor + g.height, g.walk - UNDER);
  if (p.keep) { const q = rect(p.keep); for (let i = 0; i < 4; i++) shell(q[i], q[(i + 1) % 4], 1, p.keep.base, p.keep.height); prism(rect(p.keep, -1), p.keep.base, p.keep.floor); }
  for (const h of p.halls) prism(rect(h), h.base, h.height);
  for (const s of p.stairs) {
    const c = p.curtains[s.curtain], way = Math.sign(s.head - s.foot), at = (u: number, d: number) => along(c.a, c.b, u, -WALL - d), n = 5;
    for (let i = 0; i < n; i++) { const a = s.foot + ((s.head - s.foot) * i) / n, b = s.foot + ((s.head - s.foot) * (i + 1)) / n; prism([at(a, 0), at(b, 0), at(b, STAIR), at(a, STAIR)], s.low - 0.8, s.low + ((s.high - s.low) * i) / n - 0.05); }
    prism([at(s.head, 0), at(s.head + way * 1.5, 0), at(s.head + way * 1.5, STAIR), at(s.head, STAIR)], s.low - 0.8, s.high - UNDER);
  }

  // Floors: a strip along every way, a little wider than a person.
  const side = new THREE.Vector3();
  for (const w of walkways) {
    if (w.kind === "court") continue;
    const q = w.points;
    for (let i = 1; i < q.length; i++) {
      // Where a stair joins the walk, steps of the walk may begin right beside it.
      const half = w.kind === "walk" ? (WALL - PARAPET) / 2 : w.kind === "stair" && i === q.length - 1 ? 0.3 : Math.min(1.5, w.width / 2);
      side.set(-(q[i].z - q[i - 1].z), 0, q[i].x - q[i - 1].x);
      if (side.lengthSq() < 1e-8) continue;
      side.normalize();
      // A little longer than the leg, so that nobody falls between two strips.
      const over = 0.06, far = Math.hypot(q[i].x - q[i - 1].x, q[i].z - q[i - 1].z), rise = ((q[i].y - q[i - 1].y) / far) * over;
      const [a, b, c, d] = ([[q[i - 1], -1, -1], [q[i - 1], 1, -1], [q[i], 1, 1], [q[i], -1, 1]] as const).map(([x, k, e]) => put(x.x + side.x * k * half + side.z * e * over, x.y + e * rise, x.z + side.z * k * half - side.x * e * over));
      triangles.push([a, c, b], [a, d, c]);
      // Strips that meet at an angle leave a gap on the outside of the bend.
      const next = q[i + 1];
      if (!next || Math.abs(next.y - q[i].y) > 0.02 || Math.abs(q[i].y - q[i - 1].y) > 0.02) continue;
      const bend = Math.abs(Math.sin(Math.atan2(next.z - q[i].z, next.x - q[i].x) - Math.atan2(q[i].z - q[i - 1].z, q[i].x - q[i - 1].x)));
      if (bend < 0.2) continue;
      const wide = Math.min(half * 0.66, q[i].distanceTo(next) * 0.7);
      const e = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([m, n]) => put(q[i].x + m * wide, q[i].y - 0.004, q[i].z + n * wide));
      triangles.push([e[0], e[2], e[1]], [e[0], e[3], e[2]]);
    }
  }
  return { vertices, triangles };
}

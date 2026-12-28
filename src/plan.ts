// Where everything goes. An outline or a seed over uneven ground becomes towers, curtains with their walks,
// a gatehouse, stairs, a keep and halls, before a single stone is laid.
import { random } from "@moritzbrantner/asset-kit-core";
import type { Point } from "./frame.ts";
import { smooth } from "./noise.ts";
import type { Style } from "./style.ts";

export type Ground = (x: number, z: number) => number;
export type CastleSpec = {
  seed: number;
  style: Style;
  /** Corners in the ground plane, in either direction. Left out, the seed draws one. */
  outline?: Point[];
  /** Rough radius of a drawn outline. */
  size?: number;
  ground?: Ground;
  /** From the ground to the wall walk. */
  wallHeight?: number;
  /** The gate faces this way, as an angle from +X towards +Z. */
  approach?: number;
  keep?: boolean;
};
export type Tower = {
  id: number; kind: "corner" | "mural" | "gate";
  centre: Point; /** Radius, or half a side. */ radius: number; /** Angle of the first side's normal, for a square one. */ turn: number;
  /** Height of the wall walk that passes through, of its foundation and of its upper deck. */
  walk: number; base: number; deck: number; roofed: boolean;
};
export type Stretch = { u0: number; u1: number; height: number };
export type Curtain = {
  id: number; from: number; to: number;
  /** The outer face runs along this line. */
  a: Point; b: Point;
  /** Built between these places on the line. Both ends lie inside a tower. */
  u0: number; u1: number;
  /** Level parts of the walk, and the steps between them. */
  stretches: Stretch[]; base: number;
};
export type Rect = { centre: Point; half: Point; /** Angle of its X axis. */ turn: number };
export type Stair = { curtain: number; /** Foot and head along the curtain, and the side it starts from. */ foot: number; head: number; width: number; low: number; high: number; steps: number };
export type Gate = { towers: [number, number]; centre: Point; /** Unit vectors along the wall and out of it. */ along: Point; out: Point; width: number; height: number; floor: number; walk: number; depth: number; side: number; bridge: number };
export type Plan = {
  spec: Required<Omit<CastleSpec, "outline" | "ground">>; outline: Point[]; ground: Ground; natural: Ground;
  towers: Tower[]; curtains: Curtain[]; gate: Gate; keep?: Rect & { height: number; base: number; floor: number }; halls: (Rect & { height: number; base: number; ridge: number })[]; stairs: Stair[];
  inside(x: number, z: number, margin?: number): boolean;
};
export const WALL = 2.3, PARAPET = 0.45, SHELL = 1.1, STAIR = 1.3;
/** Middle of the wall walk, measured from the outer face. */
export const WALK = -(PARAPET + (WALL - PARAPET) / 2);

export const local = (r: Rect, x: number, z: number): Point => { const dx = x - r.centre[0], dz = z - r.centre[1], c = Math.cos(r.turn), s = Math.sin(r.turn); return [dx * c + dz * s, -dx * s + dz * c]; };
export const spot = (r: Rect, x: number, z: number): Point => { const c = Math.cos(r.turn), s = Math.sin(r.turn); return [r.centre[0] + x * c - z * s, r.centre[1] + x * s + z * c]; };
export const along = (a: Point, b: Point, u: number, d = 0): Point => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]), x = (b[0] - a[0]) / l, z = (b[1] - a[1]) / l; return [a[0] + x * u - z * d, a[1] + z * u + x * d]; };
export function inTower(t: Tower, round: boolean, x: number, z: number, grow = 0) {
  const dx = x - t.centre[0], dz = z - t.centre[1];
  if (round) return Math.hypot(dx, dz) < t.radius + grow;
  const c = Math.cos(t.turn), s = Math.sin(t.turn);
  return Math.max(Math.abs(dx * c + dz * s), Math.abs(-dx * s + dz * c)) < t.radius + grow;
}
const shoelace = (p: Point[]) => p.reduce((n, a, i) => { const b = p[(i + 1) % p.length]; return n + a[0] * b[1] - b[0] * a[1]; }, 0) / 2;
const distance = (p: Point, a: Point, b: Point) => { const l = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2, t = Math.max(0, Math.min(1, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / l)); return Math.hypot(p[0] - a[0] - (b[0] - a[0]) * t, p[1] - a[1] - (b[1] - a[1]) * t); };

/** A ring of corners that a mason could want: no sharp corners, no short sides. */
export function drawOutline(seed: number, size: number): Point[] {
  const r = random(`${seed}/outline`);
  for (let attempt = 0; ; attempt++) {
    const n = r.int(5, 6), shift = r() * Math.PI, stretch = r.range(1, 1.35), way = r() * Math.PI;
    const p = Array.from({ length: n }, (_, i): Point => {
      const a = shift + ((i + r.range(-0.16, 0.16)) / n) * Math.PI * 2, d = size * r.range(0.88, 1.12), x = Math.cos(a) * d * stretch, z = (Math.sin(a) * d) / stretch;
      return [x * Math.cos(way) - z * Math.sin(way), x * Math.sin(way) + z * Math.cos(way)];
    });
    const good = p.every((b, i) => {
      const a = p[(i + n - 1) % n], c = p[(i + 1) % n], u = [a[0] - b[0], a[1] - b[1]], v = [c[0] - b[0], c[1] - b[1]], l = Math.hypot(u[0], u[1]), m = Math.hypot(v[0], v[1]);
      const angle = Math.acos((u[0] * v[0] + u[1] * v[1]) / l / m);
      return l > size * 0.72 && angle > 1.35 && angle < 2.75;
    });
    if (good || attempt > 200) return p;
  }
}

export function plan(given: CastleSpec): Plan {
  const spec = { size: 30, wallHeight: 7, approach: Math.PI / 2, keep: true, ...given, ground: undefined, outline: undefined };
  const natural = given.ground ?? (() => 0), { style, seed } = given, round = style.towers === "round", r = random(`${seed}/plan`);
  let outline = (given.outline ?? drawOutline(seed, spec.size)).map((p): Point => [...p]);
  if (outline.length < 3) throw new Error("An outline needs three corners");
  // Walk it so that the wall's outside lies on the outside.
  if (shoelace(outline) > 0) outline = outline.reverse();
  const n = outline.length;
  const inside = (x: number, z: number, margin = 0) => {
    let hit = false;
    for (let i = 0, j = n - 1; i < n; j = i++) { const [ax, az] = outline[j], [bx, bz] = outline[i]; if (az > z !== bz > z && x < ax + ((z - az) / (bz - az)) * (bx - ax)) hit = !hit; }
    return hit && (!margin || outline.every((a, i) => distance([x, z], a, outline[(i + 1) % n]) > margin));
  };

  // The gate goes into the side that looks towards the approach and has room for it.
  const width = 3, big = round ? 3.7 : 3.5, gateRadius = round ? 3.1 : 2.9;
  const half = width / 2 + 1.36 + (round ? gateRadius * 0.9 : gateRadius + 0.32);
  const sides = outline.map((a, i) => { const b = outline[(i + 1) % n], l = Math.hypot(b[0] - a[0], b[1] - a[1]); return { a, b, l, x: (b[0] - a[0]) / l, z: (b[1] - a[1]) / l }; });
  const need = half * 2 + gateRadius * 2 + big * 2 + 3;
  const facing = sides.map((s, i) => ({ i, score: (-s.z * Math.cos(spec.approach) + s.x * Math.sin(spec.approach)) - (s.l < need ? 3 + need - s.l : 0) })).sort((a, b) => b.score - a.score)[0].i;
  const side = sides[facing], middle = Math.min(side.l - need / 2, Math.max(need / 2, side.l / 2 + (r() - 0.5) * Math.max(0, side.l - need)));
  const gateAt = along(side.a, side.b, middle), out: Point = [-side.z, side.x], way: Point = [side.x, side.z];
  const floor = natural(gateAt[0] - out[0] * 3, gateAt[1] - out[1] * 3);
  const bridge = 4.8;

  // Earthworks: a calmer court, a level gate passage and a ditch before it.
  const court: Ground = (x, z) => {
    let sum = 0;
    for (const [dx, dz] of [[0, 0], [6, 0], [-6, 0], [0, 6], [0, -6]]) sum += natural(x + dx, z + dz);
    return sum / 5;
  };
  const ground: Ground = (x, z) => {
    const dx = x - gateAt[0], dz = z - gateAt[1], s = Math.abs(dx * way[0] + dz * way[1]), d = dx * out[0] + dz * out[1];
    let y = natural(x, z);
    if (inside(x, z)) { let near = Infinity; for (const e of sides) near = Math.min(near, distance([x, z], e.a, e.b)); y += (court(x, z) - y) * smooth(0, 7, near); }
    const level = smooth(half + 7, 2.6, s) * smooth(-16, -7, d) * smooth(17, bridge + 2.5, d);
    y += (floor - y) * level;
    // Steep under the bridge, where masonry holds the bank. Elsewhere the far bank slopes.
    const beside = smooth(2.7, 4.6, s), bank = bridge + 0.15 + beside * 3.4;
    const cut = smooth(beside * 0.45 - 0.3, 0.12 + beside * 3.38, d) * (1 - smooth(bridge + 0.05 - beside * 1.4, bank, d)) * (1 - smooth(half + gateRadius + 2, half + gateRadius + 9, s));
    return y - 3.1 * cut;
  };

  // Towers: one at every real corner, more where a side is long, two at the gate.
  const towers: Tower[] = [], order: { side: number; u: number; tower: number }[] = [];
  const add = (kind: Tower["kind"], centre: Point, radius: number) => towers.push({ id: towers.length, kind, centre, radius, turn: 0, walk: 0, base: 0, deck: 0, roofed: r() < style.roof.share }) - 1;
  sides.forEach((s, i) => {
    const before = sides[(i + n - 1) % n], nx = -s.z - before.z, nz = s.x + before.x, l = Math.hypot(nx, nz) || 1;
    order.push({ side: i, u: 0, tower: add("corner", [s.a[0] - (nx / l) * 0.9, s.a[1] - (nz / l) * 0.9], big) });
    const gaps = i === facing ? [[0, middle - half], [middle + half, s.l]] : [[0, s.l]];
    gaps.forEach(([from, to], k) => {
      if (k) for (const [u] of [[middle - half], [middle + half]]) order.push({ side: i, u, tower: add("gate", along(s.a, s.b, u, -0.6), gateRadius) });
      const extra = Math.max(0, Math.round((to - from) / 27) - 1);
      for (let e = 1; e <= extra; e++) { const u = from + ((to - from) * e) / (extra + 1); order.push({ side: i, u, tower: add("mural", along(s.a, s.b, u, -0.7), big - 0.5) }); }
    });
  });
  const gates = order.filter((o) => towers[o.tower].kind === "gate").map((o) => o.tower) as [number, number];

  // Turn square towers so that both walls meet a side near its middle.
  if (!round) order.forEach((o, i) => {
    const before = sides[order[(i + order.length - 1) % order.length].side], here = sides[o.side], t = towers[o.tower];
    const ways = [Math.atan2(here.z, here.x), Math.atan2(-before.z, -before.x)];
    let best = Infinity;
    for (let a = 0; a < Math.PI / 2; a += Math.PI / 180) {
      const off = Math.max(...ways.map((w) => { const q = (((w - a) % (Math.PI / 2)) + Math.PI / 2) % (Math.PI / 2); return Math.min(q, Math.PI / 2 - q); })) + 1e-3 * a;
      if (off < best) { best = off; t.turn = a; }
    }
  });

  // Walks: high enough over the ground outside, and never steeper between towers than steps allow.
  const peak = (c: Point, far: number) => { let top = -Infinity; for (let a = 0; a < 12; a++) for (const d of [0, far]) top = Math.max(top, natural(c[0] + Math.cos((a / 6) * Math.PI) * d, c[1] + Math.sin((a / 6) * Math.PI) * d)); return top; };
  for (const t of towers) t.walk = peak(t.centre, t.radius) + spec.wallHeight;
  const gateWalk = Math.max(floor + 6.6, floor + spec.wallHeight);
  for (const g of gates) towers[g].walk = gateWalk;
  for (let pass = 0; pass < 60; pass++) order.forEach((o, i) => {
    const next = towers[order[(i + 1) % order.length].tower], t = towers[o.tower], free = Math.hypot(next.centre[0] - t.centre[0], next.centre[1] - t.centre[1]) - t.radius - next.radius, limit = Math.max(0, free - 2) * 0.34;
    if (t.kind === "gate" && next.kind === "gate") return;
    if (t.walk < next.walk - limit) { if (t.kind === "gate") next.walk = t.walk + limit; else t.walk = next.walk - limit; }
    if (next.walk < t.walk - limit) { if (next.kind === "gate") t.walk = next.walk + limit; else next.walk = t.walk - limit; }
  });
  for (const t of towers) {
    t.walk = Math.round(t.walk * 20) / 20;
    let low = Infinity;
    for (let a = 0; a < 24; a++) for (const d of [t.radius + 0.7, t.radius * 0.5]) low = Math.min(low, ground(t.centre[0] + Math.cos((a / 12) * Math.PI) * d, t.centre[1] + Math.sin((a / 12) * Math.PI) * d));
    t.base = low - 0.9;
    t.deck = t.walk + (t.kind === "gate" ? 4.4 : 3.5 + (t.kind === "corner" ? Math.round(r() * 3) * 0.6 : 0));
  }

  const curtains: Curtain[] = [];
  order.forEach((o, i) => {
    const o2 = order[(i + 1) % order.length], from = towers[o.tower], to = towers[o2.tower];
    if (from.kind === "gate" && to.kind === "gate") return;
    const { a, b, l } = sides[o.side], end = o2.side === o.side ? o2.u : l;
    // Where a line at depth d leaves the first tower and enters the second.
    const leave = (t: Tower, u: number, step: number, d: number) => { let x = u; while (inTower(t, round, ...along(a, b, x, d)) || Math.abs(x - u) < 0.6) x += step; return x; };
    const u0 = Math.min(leave(from, o.u, 0.05, 0), leave(from, o.u, 0.05, -WALL)) - 0.45, u1 = Math.max(leave(to, end, -0.05, 0), leave(to, end, -0.05, -WALL)) + 0.45;
    if (u1 - u0 < 1.5) throw new Error("Two towers stand too close for a wall between them");
    const w0 = leave(from, o.u, 0.05, WALK), w1 = leave(to, end, -0.05, WALK);
    // Steps come in flights of about a metre, so that the battlements step down the hill with them.
    const rise = to.walk - from.walk, flights = Math.abs(rise) < 0.02 ? 0 : Math.max(1, Math.round(Math.abs(rise) / 1.0)), stretches: Stretch[] = [];
    for (let k = 0; k <= flights; k++) {
      const p = (w1 - w0) / Math.max(1, flights), s0 = k === 0 ? u0 : w0 + (k - 0.5) * p, s1 = k === flights ? u1 : w0 + (k + 0.5) * p;
      stretches.push({ u0: s0, u1: s1, height: from.walk + (flights ? (rise * k) / flights : 0) });
    }
    let base = Infinity;
    for (let u = u0; u <= u1; u += 0.5) for (const d of [0.8, 0, -WALL - 0.4]) base = Math.min(base, ground(...along(a, b, u, d)));
    curtains.push({ id: curtains.length, from: o.tower, to: o2.tower, a, b, u0, u1, stretches, base: base - 0.8 });
  });

  // Stairs against the inner face, where a wall is long enough for the climb.
  const stairs: Stair[] = [];
  const candidates = curtains.map((c) => {
    const d = -WALL - STAIR / 2, clearOf = (u: number) => !towers.some((t) => inTower(t, round, ...along(c.a, c.b, u, d), STAIR / 2 + 0.25)) && inside(...along(c.a, c.b, u, d));
    let lo = c.u0, hi = c.u1;
    while (lo < hi && !clearOf(lo)) lo += 0.1;
    while (hi > lo && !clearOf(hi)) hi -= 0.1;
    return { c, lo, hi };
  }).sort((p, q) => q.hi - q.lo - (p.hi - p.lo));
  for (const { c, lo, hi } of candidates) {
    if (stairs.length >= 2) break;
    // Start next to the gate if this curtain leads there, so that the garrison reaches the walk at once.
    const forward = gates.includes(c.from) ? true : gates.includes(c.to) ? false : r() < 0.5;
    for (const [riser, tread] of [[0.19, 0.29], [0.205, 0.27], [0.22, 0.25], [0.235, 0.235]]) {
      const head = c.stretches[forward ? c.stretches.length - 1 : 0], top = head.height;
      // Climb to the stretch the head reaches.
      const clear = 0.5 + style.batter[1], foot = forward ? lo + clear : hi - clear, low = ground(...along(c.a, c.b, foot, -WALL - STAIR / 2)), steps = Math.ceil((top - low) / riser), run = steps * tread;
      if (run > hi - lo - 1.8) continue;
      const at = forward ? foot + run : foot - run;
      const reached = c.stretches.find((s) => at + (forward ? 0.6 : -0.6) >= s.u0 && at + (forward ? 0.6 : -0.6) <= s.u1);
      if (!reached || Math.abs(reached.height - top) > 0.01) {
        if (!reached) continue;
        const n2 = Math.ceil((reached.height - low) / riser), at2 = forward ? foot + n2 * tread : foot - n2 * tread, again = c.stretches.find((s) => at2 + (forward ? 0.6 : -0.6) >= s.u0 && at2 + (forward ? 0.6 : -0.6) <= s.u1);
        if (again !== reached || n2 * tread > hi - lo - 1.8) continue;
        stairs.push({ curtain: c.id, foot, head: at2, width: STAIR, low, high: reached.height, steps: n2 });
      } else stairs.push({ curtain: c.id, foot, head: at, width: STAIR, low, high: top, steps });
      break;
    }
  }
  if (!stairs.length) throw new Error("No wall is long enough for a stair to its walk");

  const gate: Gate = { towers: gates, centre: gateAt, along: way, out, width, height: 4.1, floor, walk: gateWalk, depth: 6.4, side: width / 2 + 2.1, bridge };
  // The keep takes the roomiest place, away from the gate. Halls take what is left along the walls.
  const taken: Rect[] = [];
  const stairRect = (s: Stair): Rect => { const c = curtains[s.curtain]; return { centre: along(c.a, c.b, (s.foot + s.head) / 2, -WALL - STAIR / 2), half: [Math.abs(s.head - s.foot) / 2 + 1.4, STAIR / 2 + 0.2], turn: Math.atan2(c.b[1] - c.a[1], c.b[0] - c.a[0]) }; };
  taken.push(...stairs.map(stairRect));
  const lane: Rect = { centre: along(side.a, side.b, middle, -gate.depth / 2 - 4), half: [3.4, gate.depth / 2 + 5.5], turn: Math.atan2(side.z, side.x) };
  const free = (q: Rect, margin: number, gap: number) => {
    for (let i = -4; i <= 4; i++) for (let j = -4; j <= 4; j++) {
      const p = spot(q, ((q.half[0] + gap) * i) / 4, ((q.half[1] + gap) * j) / 4);
      if (!inside(p[0], p[1], margin) || towers.some((t) => inTower(t, round, p[0], p[1], 0.8))) return false;
      if ([...taken, lane].some((t) => { const [x, z] = local(t, p[0], p[1]); return Math.abs(x) < t.half[0] && Math.abs(z) < t.half[1]; })) return false;
    }
    return !taken.some((t) => [-1, 0, 1].some((i) => [-1, 0, 1].some((j) => { const p = spot(t, t.half[0] * i, t.half[1] * j), [x, z] = local(q, p[0], p[1]); return Math.abs(x) < q.half[0] + gap && Math.abs(z) < q.half[1] + gap; })));
  };
  const lowest = (q: Rect) => { let low = Infinity, high = -Infinity; for (const i of [-1, -0.5, 0, 0.5, 1]) for (const j of [-1, 0, 1]) { const y = ground(...spot(q, q.half[0] * i, q.half[1] * j)); low = Math.min(low, y); high = Math.max(high, y); } return { low, high }; };
  let keep: Plan["keep"];
  if (spec.keep) {
    const shape: Point = style.id === "brick" ? [9.5, 5.2] : style.id === "south" ? [6.2, 6.2] : [7.2, 5.8], turn = Math.atan2(side.z, side.x);
    search: for (const k of [1, 0.88, 0.76, 0.66]) {
      let best = -Infinity;
      for (let x = -spec.size * 1.5; x <= spec.size * 1.5; x += 1.5) for (let z = -spec.size * 1.5; z <= spec.size * 1.5; z += 1.5) {
        const q: Rect = { centre: [x + outline.reduce((s, p) => s + p[0], 0) / n, z + outline.reduce((s, p) => s + p[1], 0) / n], half: [shape[0] * k, shape[1] * k], turn };
        const score = Math.hypot(q.centre[0] - gateAt[0], q.centre[1] - gateAt[1]) * 0.6 + natural(q.centre[0], q.centre[1]) * 1.2 - Math.hypot(x, z) * 0.35;
        if (score > best && free(q, WALL + 3, 2.4)) { best = score; const { low, high } = lowest(q); keep = { ...q, base: low - 0.8, floor: high + (style.id === "brick" ? 0.6 : 3.6), height: style.id === "brick" ? 13 : 21 }; }
      }
      if (keep) break search;
    }
    if (keep) taken.push(keep);
  }
  const halls: Plan["halls"] = [];
  for (const { c, lo, hi } of candidates) {
    if (halls.length >= 2) break;
    for (const long of [6.5, 5.2, 4]) {
      if (hi - lo < long * 2 + 1) continue;
      let done = false;
      for (let u = lo + long + 0.5; u <= hi - long - 0.5 && !done; u += 1) {
        const q: Rect = { centre: along(c.a, c.b, u, -WALL - 3.1 - 0.5), half: [long, 3.1], turn: Math.atan2(c.b[1] - c.a[1], c.b[0] - c.a[0]) };
        if (!free({ ...q, half: [q.half[0], q.half[1] - 0.3] }, WALL - 0.4, 0.9)) continue;
        const { low, high } = lowest(q);
        halls.push({ ...q, base: low - 0.6, height: high + 3.4, ridge: 3.1 * (style.roof.shape === "pyramid" ? 0.6 : 1.25) });
        taken.push(q);
        done = true;
      }
      if (done) break;
    }
  }
  return { spec: { seed, style, size: spec.size, wallHeight: spec.wallHeight, approach: spec.approach, keep: spec.keep }, outline, ground, natural, towers, curtains, gate, keep, halls, stairs, inside };
}

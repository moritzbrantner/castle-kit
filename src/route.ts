// The way from the field to every wall walk, as lines a character can follow.
import * as THREE from "three";
import type { Point } from "./frame.ts";
import { along, inTower, local, type Plan, type Rect, STAIR, WALK, WALL } from "./plan.ts";

export type Walkway = {
  id: string; kind: "bridge" | "court" | "stair" | "walk" | "tower" | "terrace";
  /** The nodes it joins, and the line between them, on the floor. */
  from: string; to: string; points: THREE.Vector3[];
  /** Clear width. */
  width: number;
};
const V = (p: Point, y: number) => new THREE.Vector3(p[0], y, p[1]);

export function walkways(p: Plan, round: boolean, doors: Map<number, { at: Point; way: Point; curtain?: number }[]>, keepStair?: { foot: THREE.Vector3; head: THREE.Vector3; door: THREE.Vector3; low: number; high: number; steps: number }): Walkway[] {
  const out: Walkway[] = [], g = p.gate, gx = (s: number, d: number): Point => [g.centre[0] + g.along[0] * s + g.out[0] * d, g.centre[1] + g.along[1] * s + g.out[1] * d];
  const add = (kind: Walkway["kind"], from: string, to: string, points: THREE.Vector3[], width: number) => { if (points.length > 1) out.push({ id: `${from}>${to}`, kind, from, to, points, width }); };
  add("bridge", "field", "gate", [V(gx(0, g.bridge + 3), g.floor), V(gx(0, g.bridge), g.floor), V(gx(0, 0.2), g.floor), V(gx(0, -g.depth), g.floor), V(gx(0, -g.depth - 1.4), p.ground(...gx(0, -g.depth - 1.4)))], g.width);

  // Across the court around whatever stands in it.
  const step = 0.5, xs = p.outline.map((q) => q[0]), zs = p.outline.map((q) => q[1]), x0 = Math.min(...xs), z0 = Math.min(...zs), w = Math.ceil((Math.max(...xs) - x0) / step), h = Math.ceil((Math.max(...zs) - z0) / step);
  const walls: Rect[] = [...(p.keep ? [{ ...p.keep, half: [p.keep.half[0] + 0.5, p.keep.half[1] + 0.5] as Point }] : []), ...p.halls, ...p.stairs.map((s) => { const c = p.curtains[s.curtain], way = Math.sign(s.head - s.foot), a = s.foot + way * 0.1, b = s.head + way * 1.5; return { centre: along(c.a, c.b, (a + b) / 2, -WALL - STAIR / 2), half: [Math.abs(b - a) / 2, STAIR / 2] as Point, turn: Math.atan2(c.b[1] - c.a[1], c.b[0] - c.a[0]) }; }),
    { centre: gx(0, -g.depth / 2), half: [g.side, g.depth / 2], turn: Math.atan2(g.along[1], g.along[0]) }];
  if (p.keep && keepStair) { const m = local(p.keep, keepStair.door.x, keepStair.door.z); walls.push({ centre: [(keepStair.foot.x + keepStair.door.x) / 2, (keepStair.foot.z + keepStair.door.z) / 2], half: [Math.hypot(keepStair.foot.x - keepStair.door.x, keepStair.foot.z - keepStair.door.z) / 2 - 0.2, 1.2], turn: p.keep.turn }); void m; }
  const free = new Uint8Array(w * h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const x = x0 + (i + 0.5) * step, z = z0 + (j + 0.5) * step, room = 0.42;
    free[j * w + i] = p.inside(x, z, WALL + room) && !p.towers.some((t) => inTower(t, round, x, z, room + p.spec.style.batter[1])) && !walls.some((q) => { const [a, b] = local(q, x, z); return Math.abs(a) < q.half[0] + room && Math.abs(b) < q.half[1] + room; }) ? 1 : 0;
  }
  const nearest = (q: Point) => { let best = -1, far = 3.5; for (let c = 0; c < w * h; c++) if (free[c]) { const d = Math.hypot(x0 + (c % w + 0.5) * step - q[0], z0 + (Math.floor(c / w) + 0.5) * step - q[1]); if (d < far) { far = d; best = c; } } return best; };
  const start = gx(0, -g.depth - 1.4), first = nearest(start), cost = new Float32Array(w * h).fill(Infinity), back = new Int32Array(w * h).fill(-1);
  if (first >= 0) {
    // Dijkstra over the open cells, preferring gentle ground.
    cost[first] = 0;
    const queue: number[][] = [[first]];
    for (let d = 0; d < queue.length; d++) for (const c of queue[d] ?? []) {
      if (Math.floor(cost[c] * 4) !== d) continue;
      const i = c % w, j = (c - i) / w;
      for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        const x = i + a, y = j + b, o = y * w + x;
        if (x < 0 || y < 0 || x >= w || y >= h || !free[o] || (a && b && (!free[j * w + x] || !free[y * w + i]))) continue;
        const next = cost[c] + Math.hypot(a, b);
        if (next < cost[o] - 1e-6) { cost[o] = next; back[o] = c; (queue[Math.floor(next * 4)] ??= []).push(o); }
      }
    }
  }
  const across = (to: Point): THREE.Vector3[] => {
    const end = nearest(to), cells: Point[] = [];
    if (end < 0 || !Number.isFinite(cost[end])) return [];
    for (let c = end; c >= 0; c = back[c]) cells.push([x0 + (c % w + 0.5) * step, z0 + (Math.floor(c / w) + 0.5) * step]);
    cells.reverse();
    // Pull the string tight.
    const sees = (a: Point, b: Point) => { const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.2); for (let i = 0; i <= n; i++) { const x = Math.floor((a[0] + ((b[0] - a[0]) * i) / n - x0) / step), z = Math.floor((a[1] + ((b[1] - a[1]) * i) / n - z0) / step); if (!free[z * w + x]) return false; } return true; };
    const path: Point[] = [start, cells[0]];
    for (let i = 0; i < cells.length - 1;) { let k = cells.length - 1; while (k > i + 1 && !sees(cells[i], cells[k])) k--; path.push(cells[k]); i = k; }
    path.push(to);
    // Follow the ground between the corners.
    return path.flatMap((q, i) => { if (!i) return [V(q, p.ground(...q))]; const o = path[i - 1], n = Math.max(1, Math.round(Math.hypot(q[0] - o[0], q[1] - o[1]) / 1)); return Array.from({ length: n }, (_, k) => { const t = (k + 1) / n, x = o[0] + (q[0] - o[0]) * t, z = o[1] + (q[1] - o[1]) * t; return V([x, z], p.ground(x, z)); }); });
  };
  for (const s of p.stairs) {
    const c = p.curtains[s.curtain], way = Math.sign(s.head - s.foot), d = -WALL - s.width / 2 + 0.02, tread = Math.abs(s.head - s.foot) / s.steps, foot = along(c.a, c.b, s.foot - way * 0.6, d);
    add("court", "gate", `foot-${c.id}`, across(foot), 1);
    const climb = [V(foot, p.ground(...foot))];
    for (let i = 0; i < s.steps; i++) climb.push(V(along(c.a, c.b, s.foot + way * (i + 0.5) * tread, d), s.low + ((i + 1) * (s.high - s.low)) / s.steps));
    climb.push(V(along(c.a, c.b, s.head + way * 0.75, d), s.high), V(along(c.a, c.b, s.head + way * 0.75, WALK), s.high));
    add("stair", `foot-${c.id}`, `walk-${c.id}`, climb, s.width);
  }
  if (keepStair) {
    add("court", "gate", "keep-foot", across([keepStair.foot.x, keepStair.foot.z]), 1);
    const climb = [keepStair.foot.clone().setY(p.ground(keepStair.foot.x, keepStair.foot.z))];
    for (let i = 0; i < keepStair.steps; i++) climb.push(new THREE.Vector3().lerpVectors(keepStair.foot, keepStair.head, 0).add(new THREE.Vector3().subVectors(keepStair.head, keepStair.foot).setY(0).normalize().multiplyScalar(0.5 + (i + 0.5) * 0.29)).setY(keepStair.low + ((i + 1) * (keepStair.high - keepStair.low)) / keepStair.steps));
    climb.push(keepStair.head.clone(), keepStair.door.clone());
    add("stair", "keep-foot", "keep", climb, 1.3);
  }
  // Along each walk, from the door of one tower to the door of the next, up and down its steps.
  for (const c of p.curtains) {
    const door = (t: number) => doors.get(t)!.find((q) => q.curtain === c.id)!.at, a = door(c.from), b = door(c.to);
    const points = [V(a, c.stretches[0].height)];
    c.stretches.slice(1).forEach((s, i) => {
      const before = c.stretches[i], n = Math.max(1, Math.ceil(Math.abs(s.height - before.height) / 0.2)), up = s.height > before.height, from = up ? s.u0 - n * 0.3 : s.u0;
      points.push(V(along(c.a, c.b, from - 0.02, WALK), before.height));
      for (let k = 0; k < n; k++) { const t = up ? k + 1 : n - k; points.push(V(along(c.a, c.b, from + (k + 0.5) * 0.3, WALK), Math.min(s.height, before.height) + (Math.abs(s.height - before.height) * t) / n)); }
      points.push(V(along(c.a, c.b, from + n * 0.3 + 0.02, WALK), s.height));
    });
    points.push(V(b, c.stretches.at(-1)!.height));
    // A stair may join in the middle: the walk itself is the node.
    add("walk", `door-${c.from}-${c.id}`, `door-${c.to}-${c.id}`, points, 1.6);
    out.push({ ...out.at(-1)!, id: `walk-${c.id}`, from: `walk-${c.id}`, to: `door-${c.from}-${c.id}`, points: out.at(-1)!.points.slice(0, 2) });
  }
  // Through every tower, door to door.
  for (const t of p.towers) {
    const list = doors.get(t.id) ?? [], names = [...p.curtains.filter((c) => c.from === t.id || c.to === t.id).map((c) => `door-${t.id}-${c.id}`), ...(t.kind === "gate" ? [`terrace-${t.id}`] : [])];
    if (list.length < 2) continue;
    const inner = (q: { at: Point; way: Point }): Point => { const l = Math.hypot(...q.way); return [q.at[0] - (q.way[0] / l) * 1.5, q.at[1] - (q.way[1] / l) * 1.5]; };
    // Doors were entered in the order of the curtains, then the terrace.
    add("tower", names[0], names[1], [V(list[0].at, t.walk), V(inner(list[0]), t.walk), V(inner(list[1]), t.walk), V(list[1].at, t.walk)], 1);
  }
  const [a, b] = g.towers.map((t) => doors.get(t)!.at(-1)!.at), d = round ? -2.5 : -1.75;
  add("terrace", `terrace-${g.towers[0]}`, `terrace-${g.towers[1]}`, [V(a, g.walk), ...[[-1, d], [-1, -4.95], [1, -4.95], [1, d]].map(([s, e]) => V(gx(s * (g.side - 0.9), e), g.walk)), V(b, g.walk)], 1.2);
  return out;
}

/** Every node that can be reached from one, with the line that leads there. */
export function reach(ways: Walkway[], from = "field"): Map<string, THREE.Vector3[]> {
  const found = new Map<string, THREE.Vector3[]>([[from, []]]), queue = [from];
  for (const node of queue) for (const w of ways) for (const [a, b, points] of [[w.from, w.to, w.points], [w.to, w.from, [...w.points].reverse()]] as const) {
    if (a !== node || found.has(b)) continue;
    found.set(b, [...found.get(node)!, ...points]);
    queue.push(b);
  }
  return found;
}

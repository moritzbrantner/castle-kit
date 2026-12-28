// Laying a wall in the order a mason has to: nothing before what it rests on, arches on their centring, and the timber
// struck once the keystone is in. The loads of the finished wall run down the same beds.
import { random } from "@moritzbrantner/asset-kit-core";
import * as THREE from "three";
import { Batch } from "./batch.ts";
import { curtain, Swarm, solid, weatherOf, type WallOptions } from "./breach.ts";
import { block, type Dress, workSkin } from "./dress.ts";
import { clear, type Opening } from "./masonry.ts";
import { smooth } from "./noise.ts";
import { beam } from "./roof.ts";
import { analyse, DENSITY, type Structure } from "./structure.ts";
import type { Finish } from "./surface.ts";

/** The order in which a mason can lay the wall: nothing before what it rests on, and arches on their centring from both ends. */
export function layingOrder(s: Structure): number[] {
  const { wall: w, under, arches } = s, placed = new Uint8Array(w.stones.length), order: number[] = [], arch = new Map<number, [number, number]>();
  arches.forEach((a, i) => a.stones.forEach((id, k) => arch.set(id, [i, k])));
  const whole = arches.map((a) => a.stones.length), ready = (id: number) => {
    const at = arch.get(id);
    if (at) {
      const { stones } = arches[at[0]], n = stones.length, left = at[1] < n / 2, before = left ? at[1] - 1 : at[1] + 1;
      // The keystone waits for both sides.
      if (n % 2 && at[1] === (n - 1) / 2) return placed[stones[at[1] - 1]] === 1 && placed[stones[at[1] + 1]] === 1;
      return before < 0 || before >= n ? under[id].every((b) => arch.has(b.id) || placed[b.id]) : placed[stones[before]] === 1;
    }
    return under[id].every((b) => { const a = arch.get(b.id); return placed[b.id] && (!a || whole[a[0]] === 0); });
  };
  const key = (id: number) => { const x = w.stones[id]; return x.v0 + x.layer * 0.02 + x.u0 * 0.0004; };
  const waiting = w.stones.map((x) => x.id).sort((a, b) => key(a) - key(b));
  let open = waiting;
  while (open.length) {
    const rest: number[] = [];
    let moved = 0;
    for (const id of open) {
      if (!ready(id)) { rest.push(id); continue; }
      placed[id] = 1; order.push(id); moved++;
      const a = arch.get(id);
      if (a) whole[a[0]]--;
    }
    if (!moved) { order.push(...rest); break; }
    open = rest;
  }
  return order;
}

/** Tonnes that every stone carries, its own weight included. Arches pass theirs on from the keystone to both sides. */
export function loads(s: Structure, density: number): Float64Array {
  const { wall: w } = s, carried = new Float64Array(w.stones.length), order = layingOrder(s).filter((id) => !w.gone[id]).reverse(), next = new Map<number, [number, number][]>();
  const ring = new Map<number, [number, number]>();
  s.arches.forEach((a, i) => a.stones.forEach((id, k) => ring.set(id, [i, k])));
  for (const id of order) {
    if (s.grounded[id]) continue;
    const at = ring.get(id), rest = s.under[id].filter((b) => !w.gone[b.id]).map((b): [number, number] => [b.id, b.to - b.from]);
    if (at) {
      const { stones } = s.arches[at[0]], n = stones.length, k = at[1], half = (n - 1) / 2;
      if (k > 0 && k < n - 1) { next.set(id, k < half ? [[stones[k - 1], 1]] : k > half ? [[stones[k + 1], 1]] : [[stones[k - 1], 1], [stones[k + 1], 1]]); continue; }
    }
    next.set(id, rest.length ? rest : (s.keyed.get(id) ?? []).filter((q) => !w.gone[q]).map((q) => [q, 1]));
  }
  let waiting = new Map<number, number>(order.map((id) => [id, w.volume(w.stones[id]) * density]));
  // Most of it arrives in one pass from the top down. Slivers that lean on a neighbour need another.
  for (let pass = 0; pass < 40 && waiting.size; pass++) {
    const later = new Map<number, number>(), done = new Set<number>();
    for (const id of order) {
      const load = waiting.get(id);
      done.add(id);
      if (!load || load < 1e-9) continue;
      carried[id] += load;
      const to = next.get(id) ?? [], sum = to.reduce((n, [, k]) => n + k, 0);
      for (const [q, k] of to) { const target = done.has(q) ? later : waiting; target.set(q, (target.get(q) ?? 0) + (load * k) / sum); }
    }
    waiting = later;
  }
  return carried;
}

export type Laying = {
  object: THREE.Group; structure: Structure; stones: number;
  /** Seconds until the last stone lies, and until the timber is gone. */
  laid: number; end: number;
  /** How many lie at a moment. */
  count(time: number): number;
  /** Tonnes on the most heavily loaded stone. */
  most: number; tonnes: number;
  /** Colour every stone by what it carries. */
  showLoad(on: boolean): void;
  sample(time: number): void;
};
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

export function laying(options: WallOptions & { seconds?: number; scaffold?: boolean }, finish: Finish): Laying {
  const { style, seed, length = 9, height = 4, thickness = 1.6, openings = [], detail = 1, age = 0.1 } = options, laid = options.seconds ?? 40;
  const w = curtain({ ...options, length, height, thickness }), s = analyse(w, () => 0), order = layingOrder(s), object = new THREE.Group(), r = random(`${seed}/laying`);
  object.name = "laying";
  const dress: Dress = { stone: style.id, detail, age, weather: weatherOf(age), striped: style.striped };
  // What lies below the ground was laid before we came.
  const shown = order.filter((id) => w.stones[id].v1 > 0.02), parts = shown.map((id) => solid(w, [id], dress)), swarm = new Swarm(parts, finish);
  object.add(swarm.object);
  // Small stones take less time than large ones.
  const effort = shown.map((id) => 0.35 + Math.sqrt(w.volume(w.stones[id]))), sum = effort.reduce((n, x) => n + x, 0), start: number[] = [];
  let run = 0;
  for (const e of effort) { start.push((run / sum) * laid); run += e; }
  const drop = 0.55, half = thickness / 2;

  // Centring: two ribs under each arch, boards across them, and posts on folding wedges.
  const timbers: { object: THREE.Object3D; from: number; until: number }[] = [], timber = (draw: (b: Batch) => void, from: number, until: number, name: string) => { const b = new Batch(); draw(b); const o = b.build(finish, name); object.add(o); timbers.push({ object: o, from, until }); };
  const X = (u: number) => u - length / 2, when = (test: (id: number) => boolean, last = false) => { let t = last ? 0 : laid; shown.forEach((id, i) => { if (test(id)) t = last ? Math.max(t, start[i]) : Math.min(t, start[i]); }); return t; };
  const arched = openings.filter((o) => o.head !== "flat");
  arched.forEach((o: Opening, k) => {
    // The two lower corners come first, then the arch from right to left.
    const curve = clear(o).slice(2).reverse(), top = Math.max(...curve.map((p) => p[1])), spring = curve[0][1];
    const near = (id: number) => { const x = w.stones[id]; return x.arch !== undefined && x.kind !== "lintel" && x.u1 > o.u - o.width && x.u0 < o.u + o.width; };
    timber((b) => {
      const depth = [-0.16, -thickness + 0.16], thick = 0.055;
      for (const z of depth) {
        for (let i = 0; i + 1 < curve.length; i++) { const a = curve[i], c = curve[i + 1], n = V(-(c[1] - a[1]), c[0] - a[0], 0).normalize(); beam(b, V(X(a[0]), a[1], z).addScaledVector(n, -thick - 0.1), V(X(c[0]), c[1], z).addScaledVector(n, -thick - 0.1), [0.17, 0.07], 0.2 + z * 0.1); }
        beam(b, V(X(curve[0][0]) + 0.02, spring - 0.04, z), V(X(curve.at(-1)![0]) - 0.02, spring - 0.04, z), [0.15, 0.09], 0.5);
        beam(b, V(X(o.u), spring, z), V(X(o.u), top - 0.14, z), [0.12, 0.08], 0.7);
        for (const e of [-1, 1]) {
          beam(b, V(X(o.u), spring + 0.03, z), V(X(o.u + e * o.width * 0.33), spring + (top - spring) * 0.68, z), [0.1, 0.07], 0.35);
          const x = X(o.u + e * (o.width / 2 - 0.13)), foot = Math.max(0, o.sill);
          beam(b, V(x, foot + 0.17, z), V(x, spring - 0.11, z), [0.14, 0.14], 0.9);
          for (const f of [-1, 1]) block(b, new THREE.Matrix4().makeRotationZ(f * 0.12).setPosition(x, foot + 0.085 + f * 0.035, z), [0.3, 0.06, 0.13], 0.008, workSkin("beam", 0.3 + f * 0.2));
        }
      }
      // Lagging boards lie on the ribs and carry the stones.
      let along = 0;
      const total = curve.reduce((n, p, i) => (i ? n + Math.hypot(p[0] - curve[i - 1][0], p[1] - curve[i - 1][1]) : 0), 0), count = Math.max(6, Math.round(total / 0.13));
      let i = 0;
      for (let q = 0; q < count; q++) {
        const want = ((q + 0.5) / count) * total;
        while (i < curve.length - 2 && along + Math.hypot(curve[i + 1][0] - curve[i][0], curve[i + 1][1] - curve[i][1]) < want) { along += Math.hypot(curve[i + 1][0] - curve[i][0], curve[i + 1][1] - curve[i][1]); i++; }
        const a = curve[i], c = curve[i + 1], l = Math.hypot(c[0] - a[0], c[1] - a[1]), t = (want - along) / l, n = V(-(c[1] - a[1]) / l, (c[0] - a[0]) / l, 0), at = V(X(a[0] + (c[0] - a[0]) * t), a[1] + (c[1] - a[1]) * t, 0).addScaledVector(n, -0.028);
        const m = new THREE.Matrix4().makeBasis(V(0, 0, 1), n, V(0, 0, 1).cross(n)).setPosition(at.x, at.y, -half + (r() - 0.5) * 0.06);
        block(b, m, [thickness + 0.12, 0.045, (total / count) * 0.94], 0.006, workSkin("plank", r()));
      }
    }, Math.max(0, when(near) - 1.2), when(near, true) + 2.6, `centring-${k}`);
  });

  // A scaffold on the inner side, a lift at a time as the wall grows.
  if (options.scaffold !== false) {
    const bays = Math.max(2, Math.round(length / 2.4)), back = -thickness - 1.25, lift = 1.65, lifts = Math.max(1, Math.ceil((height - 0.6) / lift)), rope = (b: Batch, p: THREE.Vector3) => { for (const a of [-0.9, 0.9]) block(b, new THREE.Matrix4().makeRotationZ(a).setPosition(p), [0.2, 0.05, 0.2], 0.02, workSkin("rope", 0.5)); };
    const pole = (b: Batch, a: THREE.Vector3, c: THREE.Vector3, d: number, pick: number) => { const m = new THREE.Matrix4(), way = c.clone().sub(a), l = way.length(), x = way.normalize(), y = Math.abs(x.y) > 0.9 ? V(0, 0, 1) : V(0, 1, 0), z = x.clone().cross(y).normalize(); m.makeBasis(x, z.clone().cross(x), z).setPosition(a.clone().add(c).multiplyScalar(0.5)); block(b, m, [l, d, d], d * 0.32, workSkin("beam", pick)); };
    for (let k = 0; k < lifts; k++) {
      const y = 1.35 + k * lift, from = Math.min(laid, when((id) => w.stones[id].v0 > y - 0.5) - 0.8);
      timber((b) => {
        const low = k ? y - lift + 0.1 : 0, high = y + (k === lifts - 1 ? 1.2 : 0.35);
        for (let i = 0; i <= bays; i++) {
          const x = -length / 2 + 0.35 + (i * (length - 0.7)) / bays + (r() - 0.5) * 0.08;
          pole(b, V(x, k ? low - 0.35 : -0.25, back), V(x + (r() - 0.5) * 0.05, high, back + 0.02), 0.11, r());
          pole(b, V(x + 0.09, y - 0.14, back - 0.18), V(x + 0.09, y - 0.14, -thickness - 0.02), 0.09, r());
          rope(b, V(x + 0.03, y - 0.11, back + 0.02));
        }
        pole(b, V(-length / 2, y - 0.23, back + 0.09), V(length / 2, y - 0.23, back + 0.09), 0.09, r());
        pole(b, V(-length / 2 + 0.1, y + 0.85, back + 0.08), V(length / 2 - 0.1, y + 0.82, back + 0.08), 0.07, r());
        for (let q = 0; q < 4; q++) for (let e = 0; e < 2; e++) { const l = length / 2 + 0.12; block(b, new THREE.Matrix4().makeRotationY((r() - 0.5) * 0.02).setPosition(-length / 4 + (e * length) / 2, y - 0.06 + (e ? 0.012 : 0), back + 0.24 + q * 0.27), [l, 0.05, 0.255], 0.007, workSkin("plank", r())); }
      }, Math.max(0, from), laid + 4 + (lifts - k) * 0.8, `scaffold-${k}`);
    }
  }
  const end = Math.max(laid, ...timbers.map((t) => t.until + 1));

  const tonnes = shown.reduce((n, id) => n + w.volume(w.stones[id]), 0) * DENSITY[style.id];
  let load: Float64Array | undefined;
  const colours = () => { load ??= loads(s, DENSITY[style.id]); return load; };
  const p = new THREE.Vector3(), q = new THREE.Quaternion();
  return {
    object, structure: s, stones: shown.length, laid, end, tonnes,
    get most() { return Math.max(...shown.map((id) => colours()[id])); },
    count: (time) => { let n = 0; for (const t of start) if (t + 0.35 <= time) n++; return n; },
    showLoad(on) {
      const all = colours(), widths = shown.map((id) => Math.max(0.05, (w.stones[id].u1 - w.stones[id].u0) * (w.leaves[w.stones[id].layer].front - w.leaves[w.stones[id].layer].back))), stress = shown.map((id, i) => all[id] / widths[i]), top = [...stress].sort((a, b) => a - b)[Math.floor(stress.length * 0.985)];
      shown.forEach((_, i) => swarm.paint(i, on ? heat(Math.min(1, stress[i] / top)) : new THREE.Color(1, 1, 1)));
    },
    sample(time) {
      parts.forEach((part, i) => {
        const t = (time - start[i]) / 0.35;
        swarm.show(i, t > 0);
        if (t <= 0) return;
        // Let down onto its bed of mortar, and tapped home.
        const high = t >= 1 ? 0 : drop * (1 - t) ** 2;
        swarm.set(i, p.copy(part.middle).setY(part.middle.y + high), q);
      });
      for (const t of timbers) {
        t.object.visible = time >= t.from && time < t.until;
        // Struck centring is let down on its wedges before it is carried away.
        const gone = t.object.name.startsWith("centring") ? smooth(t.until - 1.6, t.until - 0.9, time) : 0;
        t.object.position.y = -0.09 * gone;
        t.object.position.z = t.object.name.startsWith("centring") ? smooth(t.until - 0.9, t.until, time) * 1.4 : 0;
      }
    },
  };
}
/** Pale blue for a stone that carries itself, through yellow to red for the most heavily loaded. */
export function heat(t: number) {
  const stops: [number, number, number][] = [[0.5, 0.85, 1.5], [1.05, 1.25, 0.75], [1.9, 1.15, 0.25], [2.1, 0.32, 0.12]], k = Math.min(2.999, Math.max(0, t) * 3), i = Math.floor(k), f = k - i;
  return new THREE.Color().setRGB(...([0, 1, 2].map((c) => stops[i][c] + (stops[i + 1][c] - stops[i][c]) * f) as [number, number, number]));
}


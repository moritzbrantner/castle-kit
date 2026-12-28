// A length of curtain wall that can be laid, struck and left to the weather. Each stone knows what carries it, so what
// comes down is what lost its support, and what lies below is as much stone as is missing above.
import { random } from "@moritzbrantner/asset-kit-core";
import * as THREE from "three";
import { Batch, blend, times, type Tint } from "./batch.ts";
import { block, type Dress, dressWall, stoneSkin } from "./dress.ts";
import { line } from "./frame.ts";
import { centre, contains, type Opening, type Stone, type Wall, wall } from "./masonry.ts";
import { noise3, smooth } from "./noise.ts";
import { debris, type Flight, flight, type Heap, heap, heapMesh, lump, pose } from "./rubble.ts";
import { analyse, bodies, collapse, DENSITY, type Fall, type Structure, struck, weathered } from "./structure.ts";
import { battlement, merlons, type Style } from "./style.ts";
import type { Finish } from "./surface.ts";

export type WallOptions = { style: Style; seed: number; length?: number; height?: number; thickness?: number; openings?: Opening[]; detail?: Dress["detail"]; age?: number };
const PARAPET = 0.45;

/** A free length of wall with battlements, standing on level ground with its outer face to +Z. */
export function curtain({ style, seed, length = 12, height = 6, thickness = 2, openings = [] }: WallOptions) {
  const L = length, frame = line([-L / 2, 0], [L / 2, 0], { height: style.batter[0], reach: style.batter[1], from: 0 }), foot = -0.7;
  const built = wall({
    frame, outline: [[0, foot], [L, foot], ...battlement(style, 0, L, height).reverse()], behind: [[0, foot], [L, foot], [L, height], [0, height]],
    thickness, facing: PARAPET, core: 1, bond: style.bond, openings, levels: [height], seed, plinth: style.plinth ? { top: style.plinth.height, bond: style.plinth.bond } : undefined, quoins: [1, 1],
  });
  return built;
}
export function weatherOf(age: number): NonNullable<Dress["weather"]> {
  const damp: Tint = [0.62, 0.66, 0.5], moss: Tint = [0.5, 0.58, 0.32], soot: Tint = [0.6, 0.58, 0.55], by = (t: Tint, k: Tint): Tint => [t[0] * k[0], t[1] * k[1], t[2] * k[2]];
  return ({ x, y, z }, up, tone) => {
    let t: Tint = [1, 1, 1];
    t = times(t, 0.9 + 0.1 * noise3(x * 0.33, y * 0.4, z * 0.33, 1));
    if (age > 0.12) {
      t = blend(t, by(t, soot), smooth(0.52, 0.9, noise3(x * 1.7, y * 0.16, z * 1.7, 2)) * 0.75 * age);
      t = blend(t, by(t, damp), (1 - smooth(0.1, 1.7 + noise3(x * 0.6, 0, z * 0.6, 4) * 1.6, y)) * 0.85 * age);
      if (up > 0.5) t = blend(t, by(t, moss), smooth(0.35, 0.75, noise3(x * 0.9, y, z * 0.9, 5)) * 0.8 * age);
    }
    return times(t, 0.95 + tone * 0.05);
  };
}

/** Some stones of a wall as a body of their own, with all of its sides, about its middle. */
export function solid(w: Wall, ids: readonly number[], dress: Dress): { batch: Batch; middle: THREE.Vector3; size: THREE.Vector3 } {
  const stones = ids.map((i) => w.stones[i]), batch = new Batch(), box = new THREE.Box3(), p = new THREE.Vector3();
  for (const s of stones) for (const [u, v] of s.poly) for (const d of [w.leaves[s.layer].front, w.leaves[s.layer].back]) box.expandByPoint(w.frame.at(u, v, d, p));
  const middle = box.getCenter(new THREE.Vector3());
  const alone: Wall = { ...w, stones, gone: new Uint8Array(w.stones.length), standing: (leaf, u, v) => stones.some((s) => s.layer === leaf && u >= s.u0 && u <= s.u1 && v >= s.v0 && v <= s.v1 && contains(s.poly, u, v)) };
  batch.matrix = new THREE.Matrix4().makeTranslation(-middle.x, -middle.y, -middle.z);
  dressWall(batch, alone, { ...dress, hidden: undefined, back: true });
  return { batch, middle, size: box.getSize(new THREE.Vector3()) };
}
/** Many small solids with poses of their own, one draw call per material. */
export class Swarm {
  readonly object = new THREE.Group();
  private readonly meshes: { mesh: THREE.BatchedMesh; ids: (number | undefined)[] }[] = [];
  private readonly m = new THREE.Matrix4();
  constructor(readonly parts: { batch: Batch; middle: THREE.Vector3 }[], finish: Finish) {
    for (const slot of ["stone", "wall"] as const) {
      const built = parts.map(({ batch }) => batch.slots[slot].index.length ? batch.build(finish).children.find((c) => (c as THREE.Mesh).material === finish[slot]) as THREE.Mesh : undefined);
      const vertices = built.reduce((n, g) => n + (g?.geometry.attributes.position.count ?? 0), 0), indices = built.reduce((n, g) => n + (g?.geometry.index!.count ?? 0), 0);
      if (!vertices) continue;
      const mesh = new THREE.BatchedMesh(parts.length, vertices, indices, finish[slot]);
      mesh.frustumCulled = mesh.perObjectFrustumCulled = mesh.sortObjects = false;
      const ids = built.map((g) => (g ? mesh.addInstance(mesh.addGeometry(g.geometry)) : undefined));
      this.meshes.push({ mesh, ids });
      this.object.add(mesh);
    }
    parts.forEach((p, i) => this.set(i, p.middle, new THREE.Quaternion()));
  }
  set(i: number, at: THREE.Vector3, turn: THREE.Quaternion, size = 1) {
    this.m.compose(at, turn, new THREE.Vector3(size, size, size));
    for (const { mesh, ids } of this.meshes) if (ids[i] !== undefined) mesh.setMatrixAt(ids[i]!, this.m);
  }
  paint(i: number, colour: THREE.Color) { for (const { mesh, ids } of this.meshes) if (ids[i] !== undefined) mesh.setColorAt(ids[i]!, colour); }
  show(i: number, on: boolean) { for (const { mesh, ids } of this.meshes) if (ids[i] !== undefined) mesh.setVisibleAt(ids[i]!, on); }
}

function crown(b: Batch, w: Wall, options: WallOptions, dress: Dress) {
  const { style, seed } = options, length = w.frame.length, height = options.height ?? 6;
  if (!style.merlon.coping) return;
  const r = random(`${seed}/coping`), v = height + style.merlon.sill + style.merlon.height;
  for (const [a, c] of merlons(style, 0, length)) {
    const pick = r(), q = w.frame.at((a + c) / 2, v + 0.07, -PARAPET / 2);
    if (!w.standing(0, (a + c) / 2, v - 0.15)) continue;
    block(b, new THREE.Matrix4().setPosition(q), [c - a + 0.12, 0.17, PARAPET + 0.16], 0.035, stoneSkin(style.id, "trim", dress.age, pick), (p, up) => dress.weather!(p, up, pick), (p) => { if (p.y > 0) p.z *= style.id === "brick" ? 0.35 : 0.72; });
  }
}

export type State = "intact" | "breached" | "ruin";
export type Breach = {
  object: THREE.Group; wall: Wall; structure: Structure; falls: Fall[]; pile?: Heap;
  /** Cubic metres in the wall, missing from it, and lying below. Loose stone takes more room. */
  volume: { whole: number; missing: number; heap: number; carried: number };
  /** Seconds until the last stone lies still. */
  end: number;
  sample(time: number): void;
};
/** The shot lands at this moment. */
export const IMPACT = 1.2;

export function breach(options: WallOptions & { state: State; strike?: { u: number; v: number; size: number } }, finish: Finish): Breach {
  const { style, seed, state, length = 12, height = 6, thickness = 2, detail = 1 } = options, age = options.age ?? (state === "ruin" ? 1 : 0.45), w = curtain(options), structure = analyse(w, () => 0);
  const dress: Dress = { stone: style.id, detail, age: age * 0.8, weather: weatherOf(age), striped: style.striped, hidden: (_, v) => v < -0.35 };
  const object = new THREE.Group(), whole = w.stones.reduce((n, s) => n + w.volume(s), 0), r = random(`${seed}/fall`);
  object.name = "breach";
  let falls: Fall[] = [], pile: Heap | undefined, sample = (_: number) => {}, end = 0, carried = 0, missing = 0;
  const { u, v, size } = { u: length / 2, v: height * 0.42, size: 1.5, ...options.strike };
  if (state !== "intact") {
    const lost = struck(w, { u, v, radius: [size * 1.25, size], depth: 1.4, rough: 0.6 }, seed);
    if (state === "ruin") lost.push(...weathered(w, 0.62, seed, () => 0));
    falls = collapse(structure, lost);
    const deposits: { x: number; z: number; volume: number }[] = [], landing: { stone: Stone; x: number; z: number; wave: number }[] = [];
    for (const f of falls) {
      const s = w.stones[f.id], leaf = w.leaves[s.layer], [cu, cv] = centre(s.poly), volume = w.volume(s);
      missing += volume;
      // Over the centuries about half of a fallen wall is carried off for other walls.
      if (state === "ruin" && r() < 0.5) { carried += volume; continue; }
      const from = w.frame.at(cu, cv, (leaf.front + leaf.back) / 2), high = Math.max(0.2, cv), hit = Math.hypot(cu - u, cv - v) < size * 1.5;
      // The shot drives stone through the wall. What loses its footing topples to its own side.
      const side = hit ? (r() < 0.72 ? -1 : 1) : s.layer === 0 ? 1 : s.layer === w.leaves.length - 1 ? -1 : r() < 0.5 ? 1 : -1;
      const x = from.x + (r() - 0.5) * (0.6 + high * 0.35), z = side > 0 ? 0.35 + r() ** 1.4 * (0.5 + high * 0.55) : -thickness - 0.35 - r() ** 1.4 * (0.5 + high * (hit ? 0.8 : 0.5));
      deposits.push({ x, z, volume });
      landing.push({ stone: s, x, z, wave: f.wave });
    }
    pile = heap({ x0: -length / 2 - 7, x1: length / 2 + 7, z0: -thickness - 9, z1: 9 }, 0.25, () => 0, deposits, { slope: state === "ruin" ? 0.5 : undefined, wall: (x, z) => (z < 0 && z > -thickness && Math.abs(x) < length / 2 ? highest(w, x + length / 2) : -Infinity) });
    const surface = new Batch(), moss: Tint = [0.52, 0.6, 0.36];
    heapMesh(surface, pile, style.id, (p, up) => state === "ruin" ? blend(dress.weather!(p, up, 0.5), moss, 0.5 * smooth(0.3, 0.65, noise3(p.x * 0.5, 0, p.z * 0.5, 9))) : [0.66, 0.63, 0.58], seed);
    if (detail > 0) debris(surface, pile, style.id, (p, up) => state === "ruin" ? dress.weather!(p, up, 0.5) : [0.95, 0.94, 0.92], seed, { perMetre: state === "ruin" ? 22 : 40, most: 1800, old: state === "ruin" ? 0.8 : 0 });
    const mound = surface.build(finish, "heap");
    object.add(mound);
    if (state === "ruin") {
      const b = new Batch();
      landing.forEach((l, i) => {
        if (l.stone.kind === "core" || i % 3) return;
        const leaf = w.leaves[l.stone.layer], m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(r.range(-0.5, 0.5), r() * 7, r.range(-0.5, 0.5))), s: [number, number, number] = [(l.stone.u1 - l.stone.u0) * r.range(0.6, 1), (l.stone.v1 - l.stone.v0) * r.range(0.7, 1), Math.min(0.5, leaf.front - leaf.back) * r.range(0.6, 1)];
        lump(b, m.setPosition(l.x, pile!.top(l.x, l.z) + s[1] * 0.1, l.z), s, style.id, i, (p, up) => dress.weather!(p, up, 0.5), 0.8);
      });
      object.add(b.build(finish, "lumps"));
    } else {
      // Everything that comes down is drawn as itself, from its bed in the wall to its place on the heap.
      const parts = landing.map((l) => solid(w, [l.stone.id], { ...dress, detail: Math.min(1, detail) as 0 | 1 })), swarm = new Swarm(parts, finish), flights: Flight[] = [];
      landing.forEach((l, i) => {
        const { middle, size: s } = parts[i], away = Math.hypot(centre(l.stone.poly)[0] - u, centre(l.stone.poly)[1] - v), start = IMPACT + (l.wave ? 0.12 + l.wave * 0.16 + r() * 0.12 : away * 0.03);
        const turn = new THREE.Quaternion().setFromEuler(new THREE.Euler(r.range(-0.7, 0.7) + (l.stone.layer ? 0 : 1.2), r() * 6.3, r.range(-0.7, 0.7)));
        // It lies half sunk between its neighbours. The later it falls, the higher it lies.
        const to = new THREE.Vector3(l.x, pile!.top(l.x, l.z) - s.y * 0.1 + Math.min(0.12, i / landing.length * 0.16), l.z);
        flights.push(flight(middle, to, start, l.wave ? r() * 0.4 : 0.6 + r() * 1.6, new THREE.Vector3(r.range(-4, 4), r.range(-2, 2), r.range(-4, 4)), turn));
      });
      end = Math.max(0, ...flights.map((f) => f.start + f.time));
      object.add(swarm.object);
      const p = new THREE.Vector3(), q = new THREE.Quaternion(), upright = new THREE.Quaternion(), risen = mound.children.map((c) => { const g = (c as THREE.Mesh).geometry.attributes.position as THREE.BufferAttribute; return { g, rest: (g.array as Float32Array).slice() }; });
      const order = flights.map((f, i) => ({ t: f.start + f.time, v: w.volume(landing[i].stone) })).sort((a, b) => a.t - b.t), sum = order.reduce((n, o) => n + o.v, 0);
      sample = (time) => {
        flights.forEach((f, i) => { pose(f, time, p, q, upright); swarm.set(i, p, q); });
        // The heap grows with the stone that has arrived.
        let there = 0;
        for (const o of order) if (o.t <= time) there += o.v;
        const k = sum ? there / sum : 0;
        mound.visible = k > 0;
        for (const { g, rest } of risen) { for (let i = 0; i < g.count; i++) g.setY(i, rest[i * 3 + 1] * k - (1 - k) * 0.06); g.needsUpdate = true; }
      };
    }
  }
  const standing = new Batch();
  dressWall(standing, w, dress);
  crown(standing, w, options, dress);
  object.add(standing.build(finish, "wall"));
  sample(end + 9);
  return { object, wall: w, structure, falls, pile, volume: { whole, missing, heap: pile?.volume() ?? 0, carried }, end, sample };
}
function highest(w: Wall, u: number) {
  let best = 0;
  w.leaves.forEach((_, layer) => { for (let v = 14; v > best; v -= 0.2) if (w.standing(layer, u, v)) { best = v; break; } });
  return best;
}

/** The same wall cut into bodies for a physics engine: a node for each, with its mass, box and what it rests on. */
export function fracture(options: WallOptions & { body?: [number, number] }, finish: Finish) {
  const w = curtain(options), s = analyse(w, () => 0), list = bodies(s, options.body ?? [1.1, 0.75], DENSITY[options.style.id] ?? 2300), object = new THREE.Group(), age = options.age ?? 0.45;
  object.name = "fracture";
  const round = (n: number) => Math.round(n * 1000) / 1000;
  const data = list.map((body) => {
    const { batch, middle, size } = solid(w, body.stones, { stone: options.style.id, detail: options.detail ?? 0, age: age * 0.8, weather: weatherOf(age), striped: options.style.striped }), node = batch.build(finish, `body-${body.id}`);
    node.position.copy(middle);
    object.add(node);
    return { node: node.name, layer: body.layer, mass: Math.round(body.mass), centre: middle.toArray().map(round), half: size.clone().multiplyScalar(0.5).toArray().map(round), grounded: body.grounded, restsOn: body.rests.map((q) => ({ node: `body-${q.body}`, area: round(q.area) })) };
  });
  return { object, bodies: data, wall: w };
}

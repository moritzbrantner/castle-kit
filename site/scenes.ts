import type { Control, ShowScene, View } from "@moritzbrantner/asset-kit-core/stage";
import { random } from "@moritzbrantner/asset-kit-core";
import * as THREE from "three";
import { Batch } from "../src/batch.ts";
import { breach, IMPACT, type State } from "../src/breach.ts";
import { type Castle, castle, wave } from "../src/castle.ts";
import { type WorkingGate } from "../src/gate.ts";
import { type Land, land } from "../src/ground.ts";
import { laying } from "../src/laying.ts";
import type { Opening } from "../src/masonry.ts";
import type { Point } from "../src/frame.ts";
import { noise3, smooth } from "../src/noise.ts";
import { along, plan, WALL } from "../src/plan.ts";
import { lump } from "../src/rubble.ts";
import { dust } from "./dust.ts";
import { estate } from "./estate.ts";
import { drawPlan } from "./drawn.ts";
import { ageChoice, ageOf, finishOf, styleChoice, styleOf } from "./shop.ts";
import { grass, haze, terrain, type Tree, woods } from "./terrain.ts";
import { yard } from "./yard.ts";

type P3 = [number, number, number];
/** A view can be linked: `&cam=x,y,z,x,y,z,fov`. */
export function linked(): View | undefined {
  const n = new URLSearchParams(location.hash.split("?")[1]).get("cam")?.split(",").map(Number);
  return n && n.length >= 6 && n.every(Number.isFinite) ? { position: n.slice(0, 3) as P3, target: n.slice(3, 6) as P3, fov: n[6] } : undefined;
}
const views: Control = { key: "view", label: "Look from", type: "choice", options: [{ value: "field", label: "The field" }, { value: "road", label: "The road" }, { value: "court", label: "The court" }, { value: "walk", label: "A wall walk" }, { value: "air", label: "Above" }], value: "field" };
const field: View = { position: [-30, -7, 82], target: [0, 9, 0], fov: 36 };
function viewOf(c: Castle, id: string): View {
  const { gate: g, ground, curtains } = c.plan, at = (out: number, side: number, y: number): P3 => { const x = g.centre[0] + g.out[0] * out + g.along[0] * side, z = g.centre[1] + g.out[1] * out + g.along[1] * side; return [x, Math.max(y, ground(x, z) + 1.65), z]; };
  if (id === "road") return { position: at(21, 6.5, 0), target: at(0, 0, g.floor + 4.6), fov: 46 };
  if (id === "court") return { position: at(-17, 9, 0), target: at(-6, -8, g.floor + 4.5), fov: 62 };
  if (id === "walk") {
    const w = [...curtains].sort((a, b) => b.u1 - b.u0 - (a.u1 - a.u0))[0], from = along(w.a, w.b, w.u0 + 3.2, -WALL * 0.62), to = along(w.a, w.b, w.u1, -WALL * 0.62), y = w.stretches[0].height;
    return { position: [from[0], y + 1.7, from[1]], target: [to[0], y + 1.2, to[1]], fov: 58 };
  }
  if (id === "air") return { position: [48, 52, 58], target: [0, 5, 0], fov: 40 };
  // From the low field, 50 to 70 degrees round from the sun, so that every tower has a lit side and a shaded one.
  const { towers } = c.plan, n = towers.length, mx = towers.reduce((s, t) => s + t.centre[0], 0) / n, mz = towers.reduce((s, t) => s + t.centre[1], 0) / n, SUN = 0.62, off = Math.atan2(g.out[1], g.out[0]) + 0.2 - SUN, a = SUN + Math.min(1.2, Math.max(0.87, Math.atan2(Math.sin(off), Math.cos(off)))), x = mx + Math.cos(a) * 88, z = mz + Math.sin(a) * 88;
  return { position: [x, ground(x, z) + 1.9, z], target: [mx, g.floor + 6.2, mz], fov: 37 };
}
const home: ShowScene = {
  id: "castle", title: "Castle on a hill", text: "Grown from one seed over uneven ground: walls, towers, stairs, keep and a gate that opens. Draw another seed, or change the way it is built.",
  mood: "dusk", ground: "none", duration: 26, start: 14, camera: field,
  controls: [styleChoice(), views, { key: "seed", label: "Seed", type: "seed", value: 9 }, ageChoice(), { key: "keep", label: "Keep", type: "toggle", value: true }],
  async build(stage, v) {
    const style = styleOf(v.style), seed = Number(v.seed);
    let view: View = field;
    const made = await estate(stage, await finishOf(stage, style.id), { style, seed, age: ageOf(v.age), keep: Boolean(v.keep), ground: land("hill", seed, 15), size: 31, approach: 1.75, detail: 1, view: (c) => (view = linked() ?? viewOf(c, String(v.view))) });
    const { castle: c } = made;
    return {
      object: made.object, camera: view,
      sample(t, camera) { made.sample(camera); wave(c.flags, t); made.gate?.sample(t); },
      dispose: made.dispose,
      facts: () => ({ Stones: c.stones.toLocaleString("en"), Masonry: `${Math.round(c.volume).toLocaleString("en")} m³`, ...(c.fallen ? { Fallen: `${Math.round(c.fallen * 100)} %` } : {}), Towers: c.plan.towers.length }),
    };
  },
};

const heads = [{ value: "round", label: "Round" }, { value: "pointed", label: "Pointed" }, { value: "flat", label: "Lintel" }];
const masonry: ShowScene = {
  id: "masonry", title: "Laying a wall", text: "Nothing is laid before what it rests on. Arches wait on timber centring until the keystone is in. Colour the stones by load to see the weight flow round the opening.",
  mood: "day", ground: "none", duration: 48, start: 30, camera: { position: [5.6, 2.7, 12.6], target: [0.5, 2.2, -0.4], fov: 40 },
  controls: [
    styleChoice("south"),
    { key: "head", label: "Doorway", type: "choice", options: heads, value: "round" },
    { key: "width", label: "Its width", type: "range", min: 1, max: 3.2, step: 0.1, value: 2.2, unit: "m" },
    { key: "length", label: "Wall length", type: "range", min: 6, max: 11, step: 0.1, value: 8.4, unit: "m" },
    { key: "load", label: "Colour by load", type: "toggle", value: false, live: true },
    { key: "scaffold", label: "Scaffold", type: "toggle", value: true },
    { key: "seed", label: "Seed", type: "seed", value: 3 },
  ],
  async build(stage, v) {
    const style = styleOf(v.style), length = Number(v.length), width = Number(v.width), head = String(v.head) as Opening["head"];
    const openings: Opening[] = [{ head, u: length * 0.42, sill: 0, width, height: 1.9, ring: 0.42, voussoir: 0.26 }, { head: head === "flat" ? "flat" : style.arch, u: length * 0.42 + width / 2 + 1.75, sill: 1.5, width: 0.62, height: 1.0, ring: 0.3, voussoir: 0.2 }];
    const made = laying({ style, seed: Number(v.seed), length, height: 4.1, thickness: 1.2, openings: openings.filter((o) => o.u + o.width < length - 0.4), scaffold: Boolean(v.scaffold), seconds: 38 }, await finishOf(stage, style.id));
    let now = 0;
    if (v.load) made.showLoad(true);
    const object = new THREE.Group();
    const around = await country(8, (x, z) => smooth(10.5 + 3 * noise3(x * 0.2, 1, z * 0.2, 7), 7, Math.hypot(x * 0.8, z * 1.1)), { at: [2, 9], keepOff: (x, z) => Math.hypot(x * 0.8, z * 1.1) < 6 });
    object.add(made.object, around.object, yard(await finishOf(stage, style.id), style.id, length));
    return {
      object, camera: linked(),
      sample(t, camera) { now = t; made.sample(t); around.sample(camera); },
      dispose: around.dispose,
      set(next) { made.showLoad(Boolean(next.load)); },
      facts: () => ({ Laid: `${made.count(now)} of ${made.stones} stones`, "Weight of the wall": `${made.tonnes.toFixed(0)} t`, "Heaviest load on one stone": `${made.most.toFixed(1)} t` }),
    };
  },
};
/** Open country for a small scene: a level place in rolling land, with a meadow, bare earth where people work, and woods far off. */
async function country(seed: number, bare: (x: number, z: number) => number, options: { at?: Point; blades?: number; cards?: number; keepOff?(x: number, z: number): boolean; conifers?: number } = {}) {
  const wild = land("level", seed), ground = (x: number, z: number) => wild(x, z) * smooth(26, 60, Math.hypot(x, z)), object = new THREE.Group(), r = random(`country/${seed}`), trees: Tree[] = [];
  const wood = (x: number, z: number) => smooth(0.5, 0.58, noise3(x * 0.016, seed, z * 0.016, 41) * 0.75 + noise3(x * 0.06, 1, z * 0.06, 42) * 0.25) * smooth(85, 120, Math.hypot(x, z));
  for (let i = 0; i < 9000 && trees.length < 2600; i++) {
    const a = r() * 7, d = 85 + 380 * Math.sqrt(r()), x = Math.cos(a) * d, z = Math.sin(a) * d;
    if (r() > wood(x, z)) continue;
    const conifer = r() < (options.conifers ?? 0.35);
    trees.push({ x, z, size: conifer ? r.range(12, 20) : r.range(9, 15), conifer });
  }
  const cover = (x: number, z: number): [number, number, number, number] => { const dirt = Math.max(bare(x, z), smooth(0.62, 0.75, noise3(x * 0.09, 7, z * 0.09, 43)) * 0.7); return [wood(x, z) * (1 - dirt), dirt, 0, 0]; }, air = haze(object);
  object.add(await terrain(ground, { cover }), woods(ground, trees, seed), grass(ground, cover, options.at ?? [0, 0], { count: options.blades ?? 6000, cards: options.cards ?? 24_000, reach: 13, far: 75, seed: 5, keepOff: options.keepOff }));
  return { object, ground, sample: air.sample, dispose: air.dispose };
}
const breaching: ShowScene = {
  id: "breach", title: "Breach", text: "Choose where the shot lands. It takes out what it hits, and then every stone that has lost its footing comes down. The heap holds as much stone as the wall is missing.",
  mood: "day", ground: "none", duration: 9, start: 7.5, camera: { position: [7.5, 3.1, 12.5], target: [-0.3, 2.9, -0.8], fov: 42 },
  controls: [
    styleChoice(),
    { key: "state", label: "State", type: "choice", options: [{ value: "intact", label: "Intact" }, { value: "breached", label: "Breached" }, { value: "ruin", label: "Old ruin" }], value: "breached" },
    { key: "along", label: "Hit along the wall", type: "range", min: 0.15, max: 0.85, step: 0.01, value: 0.52 },
    { key: "high", label: "Hit height", type: "range", min: 0.6, max: 5.5, step: 0.1, value: 2.4, unit: "m" },
    { key: "size", label: "Size of the hit", type: "range", min: 0.5, max: 2.4, step: 0.1, value: 1.4, unit: "m" },
    { key: "seed", label: "Seed", type: "seed", value: 5 },
  ],
  async build(stage, v) {
    const style = styleOf(v.style), finish = await finishOf(stage, style.id), length = 14, state = String(v.state) as State, u = Number(v.along) * length, high = Number(v.high), size = Number(v.size);
    const slit = (at: number): Opening => ({ head: "flat", u: at, sill: 1.7, width: 0.16, height: 1.15, ring: 0.24 });
    const made = breach({ style, seed: Number(v.seed), state, length, height: 6, thickness: 1.9, strike: { u, v: high, size }, openings: [slit(3.2), slit(length - 3.2)] }, finish), object = new THREE.Group();
    const under = (x: number, z: number) => (Math.abs(x) < length / 2 + 0.2 && z < 0.55 && z > -2.3) || (made.pile?.rubble(x, z) ?? 0) > 0.02;
    const around = await country(5, (x, z) => { const wall = Math.hypot(Math.max(0, Math.abs(x) - length / 2), Math.max(0, z, -2 - z)); return smooth(1.6 + 2.4 * noise3(x * 0.35, 1, z * 0.35, 6), 0.3, wall) * 0.85; }, { at: [2, 3], keepOff: under });
    object.add(made.object, around.object);
    let shot: THREE.Object3D | undefined, cloud: ReturnType<typeof dust> | undefined;
    if (state === "breached") {
      const b = new Batch(), r = 0.2 + size * 0.09;
      lump(b, new THREE.Matrix4(), [r * 2, r * 2, r * 2], style.id, 3, () => [0.8, 0.78, 0.75], 0);
      object.add(shot = b.build(finish, "shot"));
      cloud = dust({ at: new THREE.Vector3(u - length / 2, high, 0), size, start: IMPACT, seed: Number(v.seed) });
      object.add(cloud.object);
    }
    const target = new THREE.Vector3(u - length / 2, high, -0.4), from = new THREE.Vector3(9, 11, 46), flat = target.clone().sub(from);
    const loose = made.falls.length, { volume } = made;
    return {
      object, camera: linked(),
      dispose: around.dispose,
      sample(t, camera) {
        around.sample(camera);
        made.sample(t);
        cloud?.sample(t, camera);
        if (shot) {
          // A ballistic arc that ends in the wall.
          const k = t / IMPACT, lift = (0.5 * 9.81 * IMPACT * IMPACT) * 4;
          shot.visible = k < 1;
          shot.position.copy(from).addScaledVector(flat, k).setY(from.y + flat.y * k + lift * k * (1 - k));
          shot.rotation.set(-t * 5, 0, t * 2);
        }
      },
      facts: () => ({ "Stones down": loose, "Struck directly": made.falls.filter((f) => !f.wave).length, "Missing from the wall": `${volume.missing.toFixed(1)} m³`, ...(volume.carried ? { "Carried off over the years": `${volume.carried.toFixed(1)} m³` } : {}), "In the heap": `${volume.heap.toFixed(1)} m³ loose` }),
    };
  },
};

const gateway: ShowScene = {
  id: "gate", title: "One windlass", text: "Two men at the crank raise the portcullis while the drawbridge goes down. The chains keep their length, and the counterweight takes up what the two do not balance. Cut the gatehouse open to watch.",
  mood: "day", ground: "none", duration: 26, start: 6.6, camera: { position: [11, 7, 15], target: [0, 4, 0], fov: 40 },
  controls: [
    styleChoice(),
    { key: "cut", label: "Cut the gatehouse open", type: "toggle", value: true },
    { key: "hand", label: "Turn it by hand", type: "toggle", value: false, live: true },
    { key: "open", label: "Open", type: "range", min: 0, max: 100, value: 40, unit: "%", live: true },
  ],
  async build(stage, v) {
    const style = styleOf(v.style), cut = Boolean(v.cut);
    let camera: View | undefined;
    let g: Castle["plan"]["gate"];
    const made = await estate(stage, await finishOf(stage, style.id), {
      style, seed: 12, age: 0.45, outline: [[-24, 14], [24, 14], [20, -26], [-20, -26]], keep: false, blades: 3000, cards: 20_000,
      ground: land("level", 12), only: (name) => name === "gatehouse" || name === "flags" || !cut || /^(curtain|tower)/.test(name),
      section: cut ? (x, z, part) => { const s = (x - g.centre[0]) * g.along[0] + (z - g.centre[1]) * g.along[1], d = (x - g.centre[0]) * g.out[0] + (z - g.centre[1]) * g.out[1]; return s > (part === "gate-vault" ? 0.5 : g.width / 2 + 0.06) && s < 9.5 && d > -14; } : undefined,
      planned: (p) => { g = p.gate; },
      view: (c) => { g = c.plan.gate; const at = (out: number, side: number, y: number): P3 => [g.centre[0] + g.out[0] * out + g.along[0] * side, g.floor + y, g.centre[1] + g.out[1] * out + g.along[1] * side]; return camera = linked() ?? (cut ? { position: at(6.5, 14.5, 6.2), target: at(-0.6, 0, 4.7), fov: 42 } : { position: at(17, 8, 4), target: at(-0.5, 0, 4.4), fov: 42 }); },
    });
    const w = made.gate as WorkingGate, m = w.mechanism;
    let hand = Boolean(v.hand), open = Number(v.open) / 100, now = 0;
    const phi = () => (hand ? open * m.turns : m.angleAt(now)), pose = () => (hand ? w.turn(phi()) : w.sample(now));
    return {
      object: made.object, camera,
      sample(t, camera) { made.sample(camera); now = t; pose(); wave(made.castle.flags, t); },
      dispose: made.dispose,
      set(next) { hand = Boolean(next.hand); open = Number(next.open) / 100; pose(); },
      facts() {
        const p = m.pose(phi());
        return { "Portcullis raised": `${p.lift.toFixed(2)} m`, "Drawbridge stands at": `${THREE.MathUtils.radToDeg(p.angle).toFixed(0)}°`, "Turns of the crank": Math.abs(p.pinion / Math.PI / 2).toFixed(1), "Push for each man": `${Math.abs(m.hand(phi())).toFixed(0)} N`, "Weight of the bridge": `${m.mBridge.toFixed(0)} kg`, "Weight of the portcullis": `${m.mGrille.toFixed(0)} kg` };
      },
    };
  },
};

const plans: ShowScene = {
  id: "plan", title: "Draw the plan", text: "Click the ground, and the nearest corner moves there. Walls step with the land, towers stand at every corner, and a guard walks from the gate up to every wall walk.",
  mood: "day", ground: "none", duration: 90, start: 24, camera: { position: [40, 44, 58], target: [0, 4, 2], fov: 38 },
  controls: [
    styleChoice("brick"),
    { key: "shape", label: "Outline", type: "choice", options: [{ value: "drawn", label: "From the seed" }, { value: "triangle", label: "Triangle" }, { value: "long", label: "Long" }, { value: "bent", label: "Bent" }], value: "bent" },
    { key: "land", label: "Land", type: "choice", options: [{ value: "level", label: "Level" }, { value: "slope", label: "Slope" }, { value: "hill", label: "Hill" }, { value: "ridge", label: "Ridge" }], value: "slope" },
    { key: "rise", label: "Rise of the land", type: "range", min: 0, max: 16, step: 0.5, value: 9, unit: "m" },
    { key: "wall", label: "Wall height", type: "range", min: 5, max: 10, step: 0.5, value: 7, unit: "m" },
    { key: "seed", label: "Seed", type: "seed", value: 6 },
    { key: "route", label: "Show the way", type: "toggle", value: true, live: true },
  ],
  build: async (stage, v) => drawPlan(stage, v, land(String(v.land) as Land, Number(v.seed), Number(v.rise)), linked()),
};

const ageing: ShowScene = {
  id: "ages", title: "Three ages", text: "The same corner of the same castle: just built, weathered for some centuries, and left to fall. Moss sits on ledges, damp climbs from the foot, soot and rain run down the face.",
  mood: "day", ground: "none", camera: { position: [4, 5, 40], target: [0, 6.5, 0], fov: 40 },
  controls: [styleChoice("south"), { key: "seed", label: "Seed", type: "seed", value: 2 }],
  async build(stage, v) {
    const style = styleOf(v.style), finish = await finishOf(stage, style.id), object = new THREE.Group(), seed = Number(v.seed), facts: Record<string, string> = {};
    const spec = { style, seed, keep: false, approach: -Math.PI / 2, outline: [[0, 0], [-19, -19], [0, -60], [19, -19]] as Point[] }, GAP = 17;
    const corner = plan(spec).towers.reduce((a, b) => (Math.hypot(...a.centre) < Math.hypot(...b.centre) ? a : b));
    const near = (x: number, z: number) => Math.hypot(((x + GAP * 1.5 + GAP * 20) % GAP) - GAP / 2, z);
    for (const [i, [name, age]] of ([["New", 0.06], ["Weathered", 0.62], ["Ruined", 0.97]] as const).entries()) {
      const group = `tower-${corner.id}`, c = castle({ ...spec, age, detail: 1, only: (g) => g === group || g === "rubble" }, finish), own = c.parts.filter((p) => p.group === group).flatMap((p) => [...p.wall.gone]), lost = own.reduce((n, g) => n + g, 0);
      c.object.position.set((i - 1) * GAP - corner.centre[0], 0, -corner.centre[1]);
      object.add(c.object);
      facts[name] = lost ? `${Math.round((lost / own.length) * 100)} % of the stones have fallen` : `${own.length.toLocaleString("en")} stones laid`;
    }
    const around = await country(3, (x, z) => (Math.abs(x) < GAP * 1.5 ? smooth(6.6 + noise3(x * 0.3, 1, z * 0.3, 5) * 2.5, 4.4, near(x, z)) * 0.85 : 0), { at: [0, 20], keepOff: (x, z) => near(x, z) < 4 && Math.abs(x) < GAP * 1.5 });
    object.add(around.object);
    return { object, camera: linked(), facts: () => facts, sample: (_, camera) => around.sample(camera), dispose: around.dispose };
  },
};

export const scenes: ShowScene[] = [home, plans, masonry, breaching, gateway, ageing];

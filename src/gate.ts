// One windlass works the whole gate. Turning it lifts the portcullis, lets the bridge down and moves a counterweight
// that evens out what is left. Every chain keeps its length, so every pose follows from the angle of the drum.
//
// The gate's own frame: the middle of the threshold is the origin, X runs along the wall, Y up, Z out to the field.
import * as THREE from "three";
import { Batch, times, white } from "./batch.ts";
import { block, stoneSkin, uvIn, workSkin } from "./dress.ts";
import { beam } from "./roof.ts";
import { atlases, cell, type Finish, type StoneName } from "./surface.ts";

export type GateSpec = { stone: StoneName; width: number; height: number; /** Span of the ditch. */ bridge: number; /** Floor of the winch loft above the threshold. */ loft: number };
type P2 = [number, number];
type Circle = { at: P2; r: number; /** 1 turns from Z towards Y, -1 the other way. */ way: 1 | -1 };

// ---------------------------------------------------------------- chains
/** A tangent from one circle to the next, for a chain that runs round both. A point is a circle without radius. */
export function tangent(a: Circle, b: Circle): { from: P2; to: P2; t: P2; length: number } {
  const D: P2 = [b.at[0] - a.at[0], b.at[1] - a.at[1]], L = Math.hypot(...D), turn = Math.atan2(D[1], D[0]) - Math.acos((a.way * a.r - b.way * b.r) / L), m: P2 = [Math.cos(turn), Math.sin(turn)], t: P2 = [-m[1], m[0]];
  const from: P2 = [a.at[0] + a.way * a.r * m[0], a.at[1] + a.way * a.r * m[1]], to: P2 = [b.at[0] + b.way * b.r * m[0], b.at[1] + b.way * b.r * m[1]];
  return { from, to, t, length: Math.hypot(to[0] - from[0], to[1] - from[1]) };
}
type Leg = { length: number; at(s: number): { p: P2; t: P2 } };
/** The free chain from its eye over the sheaves to the drum. */
export function run(eye: P2, circles: Circle[]): { legs: Leg[]; length: number; contact: number } {
  const all: Circle[] = [{ at: eye, r: 0, way: 1 }, ...circles], lines = all.slice(1).map((c, i) => tangent(all[i], c)), legs: Leg[] = [];
  lines.forEach((l, i) => {
    legs.push({ length: l.length, at: (s) => ({ p: [l.from[0] + l.t[0] * s, l.from[1] + l.t[1] * s], t: l.t }) });
    const c = all[i + 1], next = lines[i + 1];
    if (!next) return;
    const a0 = Math.atan2(l.to[1] - c.at[1], l.to[0] - c.at[0]), a1 = Math.atan2(next.from[1] - c.at[1], next.from[0] - c.at[0]);
    const sweep = ((((a1 - a0) * c.way) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
    legs.push({ length: sweep * c.r, at: (s) => { const a = a0 + (c.way * s) / c.r; return { p: [c.at[0] + Math.cos(a) * c.r, c.at[1] + Math.sin(a) * c.r], t: [-Math.sin(a) * c.way, Math.cos(a) * c.way] }; } });
  });
  const end = lines.at(-1)!, drum = all.at(-1)!;
  return { legs, length: legs.reduce((n, l) => n + l.length, 0), contact: Math.atan2(end.to[1] - drum.at[1], end.to[0] - drum.at[0]) };
}

const GRAVITY = 9.81, OAK = 720, IRON = 7800, STONE = 2300, PITCH = 0.13;
const smoothTurn = (t: number) => { // steady work with a slow start and a slow end
  const e = 0.12, k = 1 / (1 - e);
  return t <= 0 ? 0 : t >= 1 ? 1 : t < e ? (k * t * t) / (2 * e) : t > 1 - e ? 1 - (k * (1 - t) ** 2) / (2 * e) : k * (t - e / 2);
};

export type Mechanism = ReturnType<typeof mechanism>;
/** Radii, ratios, lengths and loads. No geometry yet. */
export function mechanism(spec: GateSpec) {
  const { width, height, bridge, loft } = spec;
  const deck = { length: bridge - 0.2, half: width / 2 + 0.5, thick: 0.075 }, hinge: P2 = [0.24, -0.1], eyeAt = deck.length - 0.32;
  const grille = { half: width / 2 + 0.14, height: height + 0.15, z: -1.75, eye: 1.1 };
  const drum: P2 = [-3.0, loft + 0.95], sheave = 0.14, slot = height + 1.2, head = loft + 2.35, chainX = width / 2 + 0.33;
  const A: Circle = { at: [-0.22, slot], r: sheave, way: 1 }, B: Circle = { at: [grille.z + sheave, slot + 2 * sheave], r: sheave, way: -1 }, C: Circle = { at: [grille.z - sheave, head], r: sheave, way: 1 };
  /** The bridge's eye when it stands at an angle, 0 level and a right angle upright. The eye sits on top of the deck. */
  const tip = (angle: number): P2 => { const c = Math.cos(angle), s = Math.sin(angle), y = 0.14; return [hinge[0] + eyeAt * c - y * s, hinge[1] + eyeAt * s + y * c]; };
  // Radius of the drum under the bridge chains follows from the chain that has to be wound while the grille falls.
  const lift = height, rGrille = 0.16, turns = lift / rGrille, upright = Math.PI / 2;
  const free = (angle: number, r: number) => run(tip(angle), [A, B, C, { at: drum, r, way: 1 }]).length;
  let rBridge = 0.27;
  for (let i = 0; i < 20; i++) rBridge = (free(0, rBridge) - free(upright, rBridge)) / turns;
  // Weights of the timber and iron that are drawn below.
  const planks = deck.length * deck.half * 2 * deck.thick, bearers = 4 * deck.length * 0.16 * 0.14, mBridge = (planks + bearers) * OAK + 0.013 * IRON;
  const bars = barsOf(grille.half, grille.height), mGrille = bars.volume * OAK + bars.iron * IRON;
  const middle = deck.length / 2 - 0.05, eBridge = mBridge * middle, eGrille = mGrille * lift, travel = 1.35;
  /** 1: the counterweight falls while the grille rises. */
  const helps: 1 | -1 = eGrille > eBridge ? 1 : -1, mWeight = Math.abs(eGrille - eBridge) / travel, rWeight = travel / turns;
  const D: Circle = { at: [-2.28 - 0.1, head], r: 0.1, way: 1 };
  const ratio = 4, crank = 0.38;

  const total = free(upright, rBridge);
  /** Angle of the bridge for an angle of the drum: the one at which the chain is as long as it was. */
  const bridgeAngle = (phi: number) => {
    const want = total + rBridge * phi;
    let lo = 0, hi = upright;
    if (want >= free(0, rBridge)) return 0;
    for (let i = 0; i < 44; i++) { const mid = (lo + hi) / 2; if (free(mid, rBridge) > want) lo = mid; else hi = mid; }
    return (lo + hi) / 2;
  };
  const pose = (phi: number) => {
    const angle = bridgeAngle(phi);
    return { phi, lift: rGrille * phi, angle, weight: helps * -rWeight * phi, pinion: -ratio * phi };
  };
  /** What a man at one of the two crank handles feels, in newtons, with nothing lost to friction. Positive: he pushes to open. */
  const hand = (phi: number) => {
    const h = 1e-3, a = Math.max(0, phi - h), b = Math.min(turns, phi + h), height = (f: number) => { const p = pose(f), c = Math.cos(p.angle), s = Math.sin(p.angle); return mGrille * p.lift + mBridge * (middle * s - 0.05 * c) + mWeight * p.weight; };
    return (((height(b) - height(a)) / (b - a)) * GRAVITY) / ratio / crank / 2;
  };
  /** The day's work: closed, opened, open for a while, closed again. */
  const period = 26, angleAt = (time: number) => { const t = ((time % period) + period) % period; return turns * (t < 13.5 ? smoothTurn((t - 1.5) / 10) : 1 - smoothTurn((t - 14.5) / 10)); };
  return { spec, deck, hinge, eyeAt, grille, bars, drum, head, slot, chainX, A, B, C, D, tip, turns, lift, rGrille, rBridge, rWeight, ratio, crank, helps, travel, mBridge, mGrille, mWeight, middle, free, bridgeAngle, pose, hand, period, angleAt, sheave };
}

/** The grille's timbers: uprights with iron points, and rails between them. */
function barsOf(half: number, height: number) {
  const n = Math.round((half * 2) / 0.36), pitch = (half * 2 - 0.13) / n, uprights = Array.from({ length: n + 1 }, (_, i) => -half + 0.065 + i * pitch), m = Math.round((height - 0.5) / 0.52), rails = Array.from({ length: m + 1 }, (_, i) => 0.36 + ((height - 0.5) * i) / m);
  return { uprights, rails, volume: uprights.length * height * 0.13 * 0.085 + rails.length * half * 2 * 0.12 * 0.07, iron: uprights.length * 0.0011 + rails.length * uprights.length * 0.00016 };
}

// ---------------------------------------------------------------- drawing
const X = new THREE.Vector3(1, 0, 0), V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const iron = (b: Batch, m: THREE.Matrix4, size: [number, number, number], pick = 0.3, bevel = 0.008, group = "iron") => block(b, m, size, bevel, workSkin(group, pick), () => times(white, 0.8 + pick * 0.2));
const at = (x: number, y: number, z: number) => new THREE.Matrix4().makeTranslation(x, y, z);

/** A turned part along X: radii at places along it, with a texture that keeps its size. */
export function turned(b: Batch, profile: [x: number, r: number][], sides: number, group: string, m = new THREE.Matrix4(), tint = white, tooth?: (k: number, r: number, x: number) => number) {
  const c = cell(atlases.works, group, 0.4), p = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i + 1 < profile.length; i++) {
    const [x0, r0] = profile[i], [x1, r1] = profile[i + 1], slope = Math.atan2(r0 - r1, x1 - x0), rows: number[][] = [[], []];
    for (let k = 0; k <= sides; k++) {
      const a = (k / sides) * Math.PI * 2;
      for (const [row, x, r] of [[0, x0, r0], [1, x1, r1]] as const) {
        const R = tooth ? tooth(k, r, x) : r;
        p.set(x, Math.cos(a) * R, Math.sin(a) * R).applyMatrix4(m);
        n.set(Math.sin(slope), Math.cos(a) * Math.cos(slope), Math.sin(a) * Math.cos(slope)).transformDirection(m);
        const flat = Math.abs(x1 - x0) < 0.004;
        const u = flat ? 0.5 + (Math.cos(a) * R) / Math.max(r0, r1) / 2 : Math.min(1, Math.max(0, (x - profile[0][0]) / Math.max(1.6, profile.at(-1)![0] - profile[0][0]))), v = flat ? 0.5 + (Math.sin(a) * R) / Math.max(r0, r1) / 2 : Math.abs(((k / sides) * 4) % 2 - 1);
        rows[row].push(b.vertex("works", p, n, ...uvIn(c, u, v), tint));
      }
    }
    for (let k = 0; k < sides; k++) { b.tri("works", rows[0][k], rows[1][k], rows[1][k + 1]); b.tri("works", rows[0][k], rows[1][k + 1], rows[0][k + 1]); }
  }
}
function linkGeometry() {
  const b = new Batch(), c = cell(atlases.works, "iron", 0), wire = 0.0125, half = PITCH / 2 + wire * 0.9, wide = 0.033, n = 16, m = 7, p = V(0, 0, 0), o = V(0, 0, 0), t = V(0, 0, 0);
  const middle = (k: number, out: THREE.Vector3) => { const a = (k / n) * Math.PI * 2, x = Math.cos(a), y = Math.sin(a), s = half - wide; return out.set(Math.sign(x) * (Math.abs(x) < 1e-6 ? 0 : s) + x * wide, y * wide, 0); };
  const ids: number[][] = [];
  for (let k = 0; k <= n; k++) {
    middle(k % n, p); middle((k + 1) % n, t).sub(middle((k + n - 1) % n, o)).normalize();
    const side = V(-t.y, t.x, 0), row: number[] = [];
    for (let j = 0; j <= m; j++) { const a = (j / m) * Math.PI * 2, d = side.clone().multiplyScalar(Math.cos(a)).add(V(0, 0, Math.sin(a))); row.push(b.vertex("works", d.clone().multiplyScalar(wire).add(p), d, ...uvIn(c, k / n, Math.abs(j / m * 2 - 1)), times(white, 0.85))); }
    ids.push(row);
  }
  for (let k = 0; k < n; k++) for (let j = 0; j < m; j++) { b.tri("works", ids[k][j], ids[k + 1][j + 1], ids[k + 1][j]); b.tri("works", ids[k][j], ids[k][j + 1], ids[k + 1][j + 1]); }
  return b;
}

export type WorkingGate = {
  object: THREE.Group; mechanism: Mechanism; period: number;
  sample(time: number): void;
  /** Turn the drum to an angle, 0 closed and `mechanism.turns` open. */
  turn(phi: number): void;
  /** One clip that opens the gate. */
  clip(step?: number): THREE.AnimationClip;
  chains: { name: string; total: number; free(phi: number): number; links: THREE.Matrix4[] }[];
};

/** Draw the gate. `nodes` gives every chain link a node of its own, as an exported clip needs it. */
export function gate(spec: GateSpec, finish: Finish, options: { nodes?: boolean } = {}): WorkingGate {
  const WEIGHT = 0.5, m = mechanism(spec), object = new THREE.Group();
  object.name = "gate";
  const part = (name: string, draw: (b: Batch) => void, at: [number, number, number] = [0, 0, 0], parent: THREE.Object3D = object) => { const b = new Batch(); draw(b); const g = b.build(finish, name); g.position.set(...at); parent.add(g); return g; };
  const { deck, hinge, grille, drum, head } = m, ringBolt = (b: Batch, x: number, y: number, z: number) => iron(b, at(x, y, z), [0.03, 0.12, 0.07], 0.5, 0.01);

  const bridge = part("bridge", (b) => {
    const top = -hinge[1], n = Math.round(deck.length / 0.29);
    for (let i = 0; i < n; i++) { const z = 0.02 + ((i + 0.5) * (deck.length - 0.02)) / n, pick = (i * 0.618) % 1; beam(b, V(-deck.half, top - deck.thick / 2, z), V(deck.half, top - deck.thick / 2, z), [deck.thick, deck.length / n - 0.012], pick, "plank", times(white, 0.68 + pick * 0.3)); }
    for (const x of [-0.94, -0.33, 0.33, 0.94]) beam(b, V(x * deck.half, top - deck.thick - 0.08, -0.06), V(x * deck.half, top - deck.thick - 0.08, deck.length), [0.16, 0.14], Math.abs(x), "beam");
    for (const s of [-1, 1]) {
      // Kerbs, straps and the eyes for the chains.
      beam(b, V(s * (deck.half - 0.08), top + 0.06, 0.1), V(s * (deck.half - 0.08), top + 0.06, deck.length), [0.12, 0.14], 0.3 + s * 0.2, "beam", times(white, 0.85));
      iron(b, at(s * m.chainX, top - 0.03, m.eyeAt), [0.1, 0.24, 0.12], 0.4);
      ringBolt(b, s * m.chainX, top + 0.13, m.eyeAt);
      for (const z of [0.5, deck.length * 0.5, deck.length - 0.28]) block(b, at(0, top + 0.006, z), [deck.half * 2 - 0.34, 0.014, 0.085], 0.004, workSkin("strap", 0.2), () => times(white, 0.8));
    }
    turned(b, [[-deck.half - 0.1, 0], [-deck.half - 0.1, 0.045], [deck.half + 0.1, 0.045], [deck.half + 0.1, 0]], 12, "iron");
  }, [0, hinge[1], hinge[0]]);

  const portcullis = part("portcullis", (b) => {
    const { uprights, rails } = m.bars;
    uprights.forEach((x, i) => {
      const pick = (i * 0.618) % 1;
      beam(b, V(x, 0.22, 0), V(x, grille.height, 0), [0.13, 0.085], pick, "beam", times(white, 0.75 + pick * 0.2), X);
      // Iron shoe drawn out to a point.
      block(b, at(x, 0.14, 0), [0.145, 0.28, 0.1], 0.012, workSkin("iron", pick), () => times(white, 0.9), (p) => { const k = Math.min(1, Math.max(0.08, (p.y + 0.14) / 0.2)); p.x *= k; p.z *= k; });
      for (const y of rails) iron(b, at(x, y, 0.09), [0.035, 0.035, 0.03], pick, 0.012);
    });
    rails.forEach((y, i) => { for (const z of [0.07]) beam(b, V(-grille.half, y, z), V(grille.half, y, z), [0.12, 0.06], (i * 0.37) % 1, "beam", times(white, 0.86)); });
    for (const s of [-1, 1]) { iron(b, at(s * grille.eye, grille.height - 0.12, 0), [0.07, 0.34, 0.14], 0.3); ringBolt(b, s * grille.eye, grille.height + 0.08, 0); }
  }, [0, 0, grille.z]);

  const ROLL = 1.93, GEAR = 0.5, PEGS = 40, STAVES = PEGS / m.ratio;
  const drumGroup = part("drum", (b) => {
    turned(b, [[-ROLL - 0.28, 0], [-ROLL - 0.28, 0.045], [ROLL + 0.28, 0.045], [ROLL + 0.28, 0]], 14, "iron");
    const wire = 0.022;
    for (const s of [-1, 1]) {
      const barrel = (x0: number, x1: number, r: number) => turned(b, (s < 0 ? [[-x1, 0], [-x1, r + 0.07], [-x1 + 0.05, r + 0.07], [-x1 + 0.05, r - wire], [-x0 - 0.05, r - wire], [-x0 - 0.05, r + 0.07], [-x0, r + 0.07], [-x0, 0]] : [[x0, 0], [x0, r + 0.07], [x0 + 0.05, r + 0.07], [x0 + 0.05, r - wire], [x1 - 0.05, r - wire], [x1 - 0.05, r + 0.07], [x1, r + 0.07], [x1, 0]]), 28, "wood", undefined, times(white, 0.92));
      barrel(1.32, ROLL, m.rBridge);
      barrel(0.66, 1.3, m.rGrille);
    }
    // The pegged wheel: a rim of four felloes on crossed spokes, with a peg for every stave it meets.
    const inner = GEAR - 0.12;
    turned(b, [[-0.045, inner], [-0.045, GEAR - 0.02], [0.045, GEAR - 0.02], [0.045, inner], [-0.045, inner]], 40, "wood");
    for (const a of [0, Math.PI / 2]) { const d = V(0, Math.cos(a), Math.sin(a)).multiplyScalar(inner + 0.03); beam(b, d.clone().negate(), d, [0.09, 0.07], a / 2, "beam", white, X); }
    for (let k = 0; k < PEGS; k++) { const a = (k / PEGS) * Math.PI * 2, t = new THREE.Matrix4().makeRotationX(a).multiply(at(0, GEAR + 0.015, 0)); block(b, t, [0.05, 0.08, 0.034], 0.009, workSkin("wood", (k * 0.37) % 1), () => times(white, 0.85)); }
    // Ratchet outside the frame.
    const teeth = 16;
    for (let k = 0; k < teeth; k++) {
      const a0 = (k / teeth) * Math.PI * 2, a1 = ((k + 1) / teeth) * Math.PI * 2, ring = (a: number, r: number, x: number) => V(x, Math.cos(a) * r, Math.sin(a) * r), c = cell(atlases.works, "iron", 0), uv = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([s, t]) => uvIn(c, s, t)), x0 = ROLL + 0.17, x1 = ROLL + 0.215;
      b.face("works", [ring(a0, 0, x1), ring(a0, 0.24, x1), ring(a1, 0.18, x1)], uv);
      b.face("works", [ring(a0, 0, x0), ring(a1, 0.18, x0), ring(a0, 0.24, x0)], uv);
      b.face("works", [ring(a0, 0.24, x1), ring(a0, 0.24, x0), ring(a1, 0.18, x0), ring(a1, 0.18, x1)], uv);
      b.face("works", [ring(a1, 0.18, x1), ring(a1, 0.18, x0), ring(a1, 0.24, x0), ring(a1, 0.24, x1)], uv);
    }
  }, [0, drum[1], drum[0]]);

  const rp = GEAR / m.ratio, pinionAt: P2 = [drum[0] - GEAR - rp - 0.012, drum[1]];
  const pinion = part("crank", (b) => {
    for (const s of [-1, 1]) turned(b, s < 0 ? [[-0.075, 0], [-0.075, rp + 0.05], [-0.055, rp + 0.05], [-0.055, 0]] : [[0.055, 0], [0.055, rp + 0.05], [0.075, rp + 0.05], [0.075, 0]], 20, "wood");
    for (let k = 0; k < STAVES; k++) { const a = (k / STAVES) * Math.PI * 2; turned(b, [[-0.06, 0.012], [0.06, 0.012]], 8, "iron", at(0, Math.cos(a) * rp, Math.sin(a) * rp)); }
    // A shaft bent into two handles, a quarter turn apart so that the men never both stand at the dead point.
    const rod = 0.02, bar = (p: THREE.Vector3, q: THREE.Vector3) => beam(b, p, q, [rod * 2, rod * 2], 0.4, "iron", times(white, 0.85));
    bar(V(-0.24, 0, 0), V(0.24, 0, 0));
    for (const s of [-1, 1]) {
      const a = s > 0 ? 0 : Math.PI / 2, out = V(0, Math.cos(a), Math.sin(a)).multiplyScalar(m.crank), i = V(s * 0.22, 0, 0), o = V(s * 0.62, 0, 0);
      bar(i, i.clone().add(out)); bar(o, o.clone().add(out)); bar(i.clone().add(out), o.clone().add(out)); bar(o, V(s * (ROLL + 0.2), 0, 0));
      turned(b, s < 0 ? [[-0.58, 0.026], [-0.42, 0.034], [-0.26, 0.026]] : [[0.26, 0.026], [0.42, 0.034], [0.58, 0.026]], 10, "wood", new THREE.Matrix4().makeTranslation(0, out.y, out.z));
    }
  }, [0, pinionAt[1], pinionAt[0]]);

  const pawlAt: [number, number, number] = [ROLL + 0.19, drum[1] + 0.3, drum[0] - 0.2];
  const pawl = part("pawl", (b) => { iron(b, at(0, -0.045, 0.085), [0.03, 0.045, 0.2], 0.6, 0.008); turned(b, [[-0.09, 0], [-0.09, 0.018], [0.03, 0.018], [0.03, 0]], 8, "iron"); }, pawlAt);

  part("frame", (b) => {
    const { loft } = spec, y0 = loft, z0 = drum[0], z1 = pinionAt[0], top = drum[1] + 0.14;
    for (const s of [-1, 1]) {
      const x = s * (ROLL + 0.08);
      beam(b, V(x, y0 + 0.07, z0 + 0.62), V(x, y0 + 0.07, z1 - 0.42), [0.14, 0.14], 0.2);
      for (const z of [z0, z1]) beam(b, V(x, y0 + 0.12, z), V(x, top, z), [0.13, 0.17], 0.4 + z * 0.1, "beam", times(white, 0.9), X);
      beam(b, V(x, y0 + 0.14, z0 + 0.54), V(x, top - 0.25, z0 + 0.06), [0.1, 0.1], 0.7, "beam", white, X);
      beam(b, V(x, y0 + 0.14, z1 - 0.34), V(x, top - 0.25, z1 - 0.06), [0.1, 0.1], 0.1, "beam", white, X);
      beam(b, V(x, top + 0.05, z0 + 0.16), V(x, top + 0.05, z1 - 0.16), [0.12, 0.15], 0.8);
      for (const z of [z0, z1]) iron(b, at(x + s * 0.075, drum[1], z), [0.02, 0.2, 0.2], 0.4);
      // Posts and head beam that carry the sheaves.
      beam(b, V(s * 2.32, y0, m.C.at[0]), V(s * 2.32, head + 0.36, m.C.at[0]), [0.2, 0.2], 0.3 + s * 0.2, "beam", white, X);
      beam(b, V(s * 2.32, head - 0.35, m.C.at[0]), V(s * 1.9, head + 0.2, m.C.at[0]), [0.11, 0.11], 0.6);
      for (const x of [m.chainX, grille.eye]) for (const o of [-0.05, 0.05]) iron(b, at(s * x + o, head + 0.1, m.C.at[0]), [0.014, 0.34, 0.07], 0.4, 0.004);
      for (const c of [m.A, m.B]) turned(b, [[-0.16, 0.02], [0.16, 0.02]], 8, "iron", at(s * m.chainX, c.at[1], c.at[0]));
    }
    beam(b, V(-2.45, head + 0.34, m.C.at[0]), V(2.45, head + 0.34, m.C.at[0]), [0.22, 0.2], 0.55);
    turned(b, [[-2.4, 0], [-2.4, 0.024], [2.4, 0.024], [2.4, 0]], 10, "iron", at(0, m.C.at[1], m.C.at[0]));
    for (const o of [-0.05, 0.05]) iron(b, at(WEIGHT + o, head + 0.1, m.D.at[0]), [0.014, 0.34, 0.07], 0.4, 0.004);
    beam(b, V(WEIGHT, head + 0.31, m.C.at[0]), V(WEIGHT, head + 0.31, m.D.at[0] - 0.35), [0.14, 0.14], 0.9);
    turned(b, [[-0.09, 0.018], [0.09, 0.018]], 8, "iron", at(WEIGHT, m.D.at[1], m.D.at[0]));
  });
  const wheels: { g: THREE.Object3D; speed(phi: number): number }[] = [];
  const wheel = (name: string, x: number, c: Circle, speed: (phi: number) => number) => wheels.push({ g: part(name, (b) => { const r = c.r; turned(b, [[-0.036, 0], [-0.036, r + 0.028], [-0.026, r + 0.028], [0, r - 0.022], [0.026, r + 0.028], [0.036, r + 0.028], [0.036, 0]], 22, "wood", undefined, times(white, 0.8)); iron(b, at(0, r * 0.55, 0), [0.078, 0.04, 0.04], 0.2, 0.005); }, [x, c.at[1], c.at[0]]), speed });

  // ---- chains
  const chains: WorkingGate["chains"] = [], movers: { name: string; free: (phi: number) => ReturnType<typeof run>; total: number; x: number; lead: (wound: number) => number; r: number; centre: P2; way: 1 | -1; count: number; mesh?: THREE.InstancedMesh; nodes?: THREE.Object3D[]; links: THREE.Matrix4[] }[] = [];
  const link = linkGeometry(), linkMesh = link.build(finish, "link").children[0] as THREE.Mesh;
  const chain = (name: string, x: number, eye: (phi: number) => P2, circles: Circle[], start: number, inward: number) => {
    const end = circles.at(-1)!, free = (phi: number) => run(eye(phi), circles), most = Math.max(free(0).length, free(m.turns).length), total = most + Math.PI * end.r * 0.7, count = Math.floor(total / PITCH);
    const lead = (wound: number) => start - (inward * 0.052 * wound) / (2 * Math.PI * end.r);
    const entry: (typeof movers)[number] = { name, free, total, x, lead, r: end.r, centre: end.at, way: end.way, count, links: Array.from({ length: count }, () => new THREE.Matrix4()) };
    if (options.nodes) entry.nodes = Array.from({ length: count }, (_, i) => { const g = new THREE.Mesh(linkMesh.geometry, linkMesh.material); g.name = `${name}-${i}`; object.add(g); return g; });
    else { entry.mesh = new THREE.InstancedMesh(linkMesh.geometry, linkMesh.material, count); entry.mesh.name = name; entry.mesh.frustumCulled = false; object.add(entry.mesh); }
    movers.push(entry);
    chains.push({ name, total, free: (phi) => free(phi).length, links: entry.links });
  };
  const base = m.helps > 0 ? spec.loft + 1.75 : spec.loft + 0.4, weightEye = (phi: number): P2 => [m.D.at[0] + m.D.r, base + 0.36 + m.pose(phi).weight];
  for (const s of [-1, 1]) {
    const side = s < 0 ? "left" : "right";
    for (const [k, c] of [["a", m.A], ["b", m.B], ["c", m.C]] as const) wheel(`sheave-${k}-${side}`, s * m.chainX, c, (phi) => (c.way * m.rBridge * phi) / c.r);
    wheel(`sheave-d-${side}`, s * grille.eye, m.C, (phi) => (-m.rGrille * phi) / m.C.r);
    chain(`bridge-chain-${side}`, s * m.chainX, (phi) => m.tip(m.bridgeAngle(phi)), [m.A, m.B, m.C, { at: drum, r: m.rBridge, way: 1 }], s * (ROLL - 0.09), s);
    chain(`grille-chain-${side}`, s * grille.eye, (phi) => [grille.z, grille.height + 0.12 + m.rGrille * phi], [m.C, { at: drum, r: m.rGrille, way: -1 }], s * 1.2, s);
  }
  wheel("sheave-e", WEIGHT, m.D, (phi) => (m.helps * m.rWeight * phi) / m.D.r);
  chain("weight-chain", WEIGHT, weightEye, [m.D, { at: drum, r: m.rWeight, way: m.helps > 0 ? 1 : -1 }], WEIGHT + 0.12, 0.4);
  const size = Math.cbrt(m.mWeight / STONE / 0.62), weight = part("counterweight", (b) => {
    const h = size * 1.05, w = size * 0.95, d = size * 0.62;
    block(b, at(0, -h / 2 + 0.28, 0), [w, h, d], 0.03, stoneSkin(spec.stone, "trim", 0.4, 0.3), () => times(white, 0.9));
    for (const x of [-1, 1]) iron(b, at(x * (w / 2 + 0.008), -h / 2 + 0.28, 0), [0.016, h + 0.03, 0.07], 0.3, 0.004);
    iron(b, at(0, 0.29, 0), [w + 0.04, 0.02, 0.07], 0.3, 0.004); iron(b, at(0, 0.27 - h, 0), [w + 0.04, 0.02, 0.07], 0.3, 0.004);
    iron(b, at(0, 0.33, 0), [0.03, 0.09, 0.06], 0.5, 0.01);
  }, [WEIGHT, base, m.D.at[0] + m.D.r]);

  const p = V(0, 0, 0), q = new THREE.Quaternion(), r = new THREE.Quaternion(), one = V(1, 1, 1), basis = new THREE.Matrix4();
  function turn(phi: number) {
    const pose = m.pose(phi);
    bridge.rotation.x = -pose.angle;
    portcullis.position.y = pose.lift;
    drumGroup.rotation.x = phi;
    pinion.rotation.x = pose.pinion;
    weight.position.y = base + pose.weight;
    for (const w of wheels) w.g.rotation.x = w.speed(phi);
    // The pawl drops into the ratchet while the bridge is hauled up. Its nose rides on the teeth.
    const tooth = ((((-phi + 0.62) / (Math.PI * 2)) * 16) % 1 + 1) % 1;
    pawl.rotation.x = 0.16 - tooth * 0.2;
    for (const c of movers) {
      const path = c.free(phi), wound = c.total - path.length, last = c.lead(wound), lastLeg = path.legs.at(-1)!;
      for (let i = 0; i < c.count; i++) {
        let s = (i + 0.5) * PITCH, x = c.x, z: number, y: number, tz: number, ty: number;
        if (s <= path.length) {
          let k = 0;
          while (k < path.legs.length - 1 && s > path.legs[k].length) s -= path.legs[k++].length;
          const { p: at, t } = path.legs[k].at(s);
          [z, y] = at; [tz, ty] = t;
          if (path.legs[k] === lastLeg) x += (last - c.x) * (s / lastLeg.length);
        } else {
          const e = s - path.length, a = path.contact + (c.way * e) / c.r;
          z = c.centre[0] + Math.cos(a) * c.r; y = c.centre[1] + Math.sin(a) * c.r; tz = -Math.sin(a) * c.way; ty = Math.cos(a) * c.way; x = c.lead(wound - e);
        }
        const along = V(0, ty, tz), side = i % 2 ? X.clone() : V(0, tz, -ty);
        basis.makeBasis(along, side, along.clone().cross(side));
        q.setFromRotationMatrix(basis);
        if (r.dot(q) < 0) q.set(-q.x, -q.y, -q.z, -q.w);
        c.links[i].compose(p.set(x, y, z), q, one);
        if (c.nodes) { c.nodes[i].position.copy(p); c.nodes[i].quaternion.copy(q); } else c.mesh!.setMatrixAt(i, c.links[i]);
      }
      if (c.mesh) c.mesh.instanceMatrix.needsUpdate = true;
    }
  }
  const clip = (step = 0.25) => {
    const seconds = 10, n = Math.round(seconds / step), times_ = Array.from({ length: n + 1 }, (_, i) => (i * seconds) / n), moving = [bridge, portcullis, drumGroup, pinion, weight, pawl, ...wheels.map((w) => w.g), ...movers.flatMap((c) => c.nodes ?? [])];
    // The crank turns fast: keys must stay below half a turn, so spinning parts get their own finer track.
    const fine = 480, spun = new Set<THREE.Object3D>([drumGroup, pinion, pawl, ...wheels.map((w) => w.g)]), fineTimes = Array.from({ length: fine + 1 }, (_, i) => (i * seconds) / fine);
    const positions = new Map(moving.map((o) => [o, [] as number[]])), turns = new Map(moving.map((o) => [o, [] as number[]]));
    const record = (o: THREE.Object3D) => { const list = turns.get(o)!, l = list.length, k = o.quaternion; const flip = l && list[l - 4] * k.x + list[l - 3] * k.y + list[l - 2] * k.z + list[l - 1] * k.w < 0 ? -1 : 1; list.push(k.x * flip, k.y * flip, k.z * flip, k.w * flip); };
    for (const t of times_) { turn(m.turns * smoothTurn(t / seconds)); for (const o of moving) { positions.get(o)!.push(...o.position.toArray()); if (!spun.has(o)) record(o); } }
    for (const t of fineTimes) { const pose = m.pose(m.turns * smoothTurn(t / seconds)); drumGroup.rotation.x = pose.phi; pinion.rotation.x = pose.pinion; for (const w of wheels) w.g.rotation.x = w.speed(pose.phi); for (const o of spun) record(o); }
    const tracks: THREE.KeyframeTrack[] = [];
    for (const o of moving) {
      const at = positions.get(o)!, q = turns.get(o)!, still = (list: number[], k: number) => list.every((v, i) => Math.abs(v - list[i % k]) < 1e-6);
      if (!still(at, 3)) tracks.push(new THREE.VectorKeyframeTrack(`${o.name}.position`, times_, at));
      if (!still(q, 4)) tracks.push(new THREE.QuaternionKeyframeTrack(`${o.name}.quaternion`, spun.has(o) ? fineTimes : times_, q));
    }
    turn(0);
    return new THREE.AnimationClip("open", seconds, tracks);
  };
  turn(0);
  return { object, mechanism: m, period: m.period, sample: (time) => turn(m.angleAt(time)), turn, clip, chains };
}

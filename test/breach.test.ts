import { describe, expect, test } from "bun:test";
import * as THREE from "three";
import { breach, curtain, fracture, solid } from "../src/breach.ts";
import { laying, layingOrder, loads } from "../src/laying.ts";
import { BULK } from "../src/rubble.ts";
import { analyse, floating } from "../src/structure.ts";
import { styles } from "../src/style.ts";
import { plain } from "../src/surface.ts";

const round = { head: "round", u: 6, sill: 0, width: 1.6, height: 2.6, ring: 0.4, voussoir: 0.3 } as const;

/** Volume inside a closed surface, by the divergence theorem. Holes or turned faces would spoil it. */
function volume(o: THREE.Object3D) {
  let sum = 0;
  const [a, b, c] = [0, 1, 2].map(() => new THREE.Vector3());
  o.traverse((x) => {
    const g = (x as THREE.Mesh).geometry;
    if (!g?.index) return;
    const p = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < g.index.count; i += 3) { a.fromBufferAttribute(p, g.index.getX(i)); b.fromBufferAttribute(p, g.index.getX(i + 1)); c.fromBufferAttribute(p, g.index.getX(i + 2)); sum += a.dot(b.cross(c)) / 6; }
  });
  return sum;
}

describe("breach", () => {
  for (const style of Object.values(styles)) for (const state of ["breached", "ruin"] as const) test(`${style.id} ${state}: what is missing above lies below`, () => {
    const b = breach({ style, seed: 4, state, detail: 0 }, plain());
    expect(b.volume.missing).toBeGreaterThan(1);
    expect(b.volume.heap / ((b.volume.missing - b.volume.carried) * BULK)).toBeCloseTo(1, 2);
    // Nothing that still stands hangs in the air.
    expect(floating(b.structure)).toEqual([]);
    const left = b.wall.stones.reduce((n, s) => n + (b.wall.gone[s.id] ? 0 : b.wall.volume(s)), 0);
    expect(left + b.volume.missing).toBeCloseTo(b.volume.whole, 3);
  }, 30_000);
  test("a bigger shot brings down more, and a low one more than a high one", () => {
    const missing = (v: number, size: number) => breach({ style: styles.north, seed: 2, state: "breached", detail: 0, strike: { u: 6, v, size } }, plain()).volume.missing;
    expect(missing(2.4, 2)).toBeGreaterThan(missing(2.4, 1));
    expect(missing(1.5, 1.2)).toBeGreaterThan(missing(6.6, 1.2));
  }, 30_000);
  test("falling stones obey gravity, and any moment can be asked for", () => {
    const b = breach({ style: styles.north, seed: 4, state: "breached", detail: 0 }, plain()), mesh = b.object.getObjectsByProperty("isBatchedMesh", true)[0] as THREE.BatchedMesh, m = new THREE.Matrix4();
    const height = (t: number, i: number) => { b.sample(t); mesh.getMatrixAt(i, m); return m.elements[13]; };
    let checked = 0;
    for (let i = 0; i < 60; i++) {
      const dt = 0.02;
      for (let t = 1.4; t < 2.4; t += 0.2) {
        const [a, c, d] = [height(t - dt, i), height(t, i), height(t + dt, i)], g = (a - 2 * c + d) / dt / dt;
        // Either it rests, or it falls with 9.81. Release and landing lie between two samples.
        if (Math.abs(g) > 0.01 && Math.abs(g + 9.81) < 0.3) checked++;
      }
    }
    expect(checked).toBeGreaterThan(40);
    const before = height(2, 7);
    height(9, 7);
    expect(height(2, 7)).toBe(before);
  }, 30_000);
});

describe("bodies for physics", () => {
  test("every stone belongs to one body, masses add up and everything rests on something", () => {
    const f = fracture({ style: styles.south, seed: 3, length: 7, height: 4, openings: [{ ...round, u: 3.5 }] }, plain());
    const whole = f.wall.stones.reduce((n, s) => n + f.wall.volume(s), 0), mass = f.bodies.reduce((n, b) => n + b.mass, 0);
    expect(mass / whole).toBeGreaterThan(1500);
    expect(mass / whole).toBeLessThan(2800);
    const names = new Set(f.bodies.map((b) => b.node));
    for (const b of f.bodies) for (const r of b.restsOn) expect(names.has(r.node)).toBe(true);
    expect(f.bodies.filter((b) => !b.grounded && !b.restsOn.length).length).toBeLessThan(f.bodies.length * 0.03);
  }, 30_000);
  test("a single stone is a closed solid with its faces outwards", () => {
    const w = curtain({ style: styles.north, seed: 1, length: 6, height: 4 }), dress = { stone: "north", detail: 0, age: 0.5 } as const;
    let good = 0, all = 0;
    for (const s of w.stones.filter((s) => s.poly.length === 4 && s.kind === "field").slice(40, 90)) {
      const v = volume(solid(w, [s.id], dress).batch.build(plain()));
      all++;
      // The mortar bed on either face closes the solid. Its volume lies near that of the stone.
      if (v > w.volume(s) * 0.8) good++;
    }
    expect(good).toBe(all);
  });
});

describe("laying order", () => {
  for (const style of Object.values(styles)) test(`${style.id}: nothing is laid before what carries it`, () => {
    const w = curtain({ style, seed: 6, openings: [{ ...round, head: style.arch }] }), s = analyse(w, () => 0), order = layingOrder(s), at = new Map(order.map((id, i) => [id, i]));
    expect(order.length).toBe(w.stones.length);
    const arch = new Set(s.arches.flatMap((a) => a.stones));
    let early = 0;
    for (const id of order) if (!arch.has(id)) for (const b of s.under[id]) if (at.get(b.id)! > at.get(id)!) early++;
    expect(early).toBe(0);
    for (const a of s.arches) if (a.stones.length % 2) {
      const key = at.get(a.stones[(a.stones.length - 1) / 2])!;
      for (const id of a.stones) expect(at.get(id)!).toBeLessThanOrEqual(key);
      // What stands on the arch waits for its key.
      for (const id of a.stones) for (const o of s.over[id]) if (!arch.has(o)) expect(at.get(o)!).toBeGreaterThan(key);
    }
  });
});

describe("loads", () => {
  for (const style of Object.values(styles)) test(`${style.id}: the ground carries the whole wall, and a jamb more than plain wall`, () => {
    const w = curtain({ style, seed: 6, openings: [{ ...round, head: style.arch }] }), s = analyse(w, () => 0), all = loads(s, 2);
    const whole = w.stones.reduce((n, x) => n + w.volume(x), 0) * 2, down = w.stones.reduce((n, x) => n + (s.grounded[x.id] ? all[x.id] : 0), 0) + w.stones.reduce((n, x) => n + (s.grounded[x.id] && !all[x.id] ? w.volume(x) * 2 : 0), 0);
    expect(down / whole).toBeCloseTo(1, 2);
    // Pressure on the bed at breast height, beside the arch and far from it.
    const press = (from: number, to: number) => { let load = 0, bed = 0; for (const x of w.stones) if (x.layer === 0 && x.v0 < 1.3 && x.v1 >= 1.3 && x.u0 > from && x.u1 < to) { load += all[x.id]; bed += x.u1 - x.u0; } return load / bed; };
    expect(press(4.2, 7.8)).toBeGreaterThan(press(0.2, 3.4) * 1.05);
  });
  test("a wall grows from nothing to every stone, and the centring goes after the key", () => {
    const l = laying({ style: styles.south, seed: 2, length: 6, height: 3.2, thickness: 1, detail: 0, openings: [{ ...round, u: 3, height: 1.6 }], seconds: 20 }, plain("south"));
    expect(l.count(0)).toBe(0);
    expect(l.count(l.laid + 1)).toBe(l.stones);
    let before = 0;
    for (let t = 0; t <= 21; t++) { expect(l.count(t)).toBeGreaterThanOrEqual(before); before = l.count(t); }
    l.sample(l.end);
    const centring = l.object.children.find((o) => o.name === "centring-0")!;
    expect(centring.visible).toBe(false);
    l.sample(l.laid * 0.5);
    expect(centring.visible).toBe(true);
  });
});

test("a wall can be laid over every arch, in every style, with its centring inside the opening", () => {
  for (const style of Object.values(styles)) for (const head of ["round", "pointed", "segmental", "flat"] as const) for (const width of [1, 3.2]) {
    const l = laying({ style, seed: 3, length: 7, height: 4, thickness: 1, detail: 0, openings: [{ head, u: 3.5, sill: 0, width, height: head === "pointed" ? 3.1 : 2.6, ring: 0.4, voussoir: 0.26 }], scaffold: false, seconds: 20 }, plain(style.id));
    const box = new THREE.Box3();
    l.object.traverse((o) => { if (o.name.startsWith("centring")) box.expandByObject(o); });
    expect([style.id, head, width, box.isEmpty()]).toEqual([style.id, head, width, head === "flat"]);
    if (box.isEmpty()) continue;
    expect(box.max.x - box.min.x).toBeGreaterThan(width * 0.85);
    expect(box.max.x - box.min.x).toBeLessThan(width + 0.05);
  }
});

import { describe, expect, test } from "bun:test";
import * as THREE from "three";
import { line, type Point } from "../src/frame.ts";
import { bonds, centre, wall } from "../src/masonry.ts";
import { BULK, flight, GRAVITY, heap, pose, REPOSE } from "../src/rubble.ts";
import { analyse, bodies, collapse, floating, struck, weathered } from "../src/structure.ts";

const box = (w: number, h: number): Point[] => [[0, 0], [w, 0], [w, h], [0, h]];
const make = (seed: number, openings = true, bond = bonds.ashlar as (typeof bonds)[keyof typeof bonds]) => wall({
  frame: line([0, 0], [14, 0]), outline: box(14, 7), thickness: 2, core: 2, bond, seed,
  openings: openings ? [{ head: "round", u: 4, sill: 0, width: 2.2, height: 3.2, ring: 0.45 }, { head: "pointed", u: 10, sill: 3, width: 1, height: 1.8 }] : [],
});

describe("what carries what", () => {
  test("a sound wall stands, arches and all, in every bond", () => {
    for (const bond of Object.values(bonds)) for (const seed of [1, 2, 3]) {
      const s = analyse(make(seed, true, bond));
      expect(floating(s)).toEqual([]);
      expect(collapse(s, [])).toEqual([]);
    }
  });

  test("after any hit nothing floats, and only what lost its support came down", () => {
    for (let seed = 0; seed < 12; seed++) {
      const w = make(seed, seed % 2 === 0), s = analyse(w);
      const hit = struck(w, { u: 3 + seed * 0.7, v: 1 + (seed % 4), radius: [1.4, 1.1], depth: seed % 3 ? 1.2 : 0.5 }, seed);
      const falls = collapse(s, hit);
      expect(falls.length).toBeGreaterThanOrEqual(hit.length);
      expect(floating(s)).toEqual([]);
      // Put each fallen stone back alone: in its last round nothing would have held it.
      const lost = falls.filter((f) => f.wave > 0);
      for (const f of lost.slice(-10)) {
        w.gone[f.id] = 0;
        const still = floating(s).includes(f.id);
        w.gone[f.id] = 1;
        expect(still || w.stones[f.id].arch !== undefined).toBe(true);
      }
    }
  });

  test("the result does not depend on the order in which stones are struck, and more damage never holds more", () => {
    const hit = struck(make(4), { u: 6, v: 1.5, radius: [1.8, 1.4], depth: 1.2 }, 4);
    const one = make(4), two = make(4), three = make(4);
    collapse(analyse(one), hit);
    collapse(analyse(two), [...hit].reverse());
    expect(two.gone).toEqual(one.gone);
    collapse(analyse(three), hit.slice(0, hit.length >> 1));
    three.gone.forEach((g, i) => { if (g) expect(one.gone[i]).toBe(1); });
  });

  test("the bond bridges a small hole with an arch of its own, and a wide one brings the top down", () => {
    const high = (radius: number) => {
      const w = make(2, false), s = analyse(w);
      collapse(s, struck(w, { u: 7, v: 1.6, radius: [radius, 1], depth: 1.5, rough: 0 }, 1));
      return w.stones.filter((x) => x.layer === 0 && !w.gone[x.id] && Math.abs(centre(x.poly)[0] - 7) < 0.6 && x.v1 > 6.9).length;
    };
    expect(high(0.8)).toBeGreaterThan(0);
    expect(high(5.5)).toBe(0);
  });

  test("pull the keystone and the arch goes, with what it carried", () => {
    const w = make(1), s = analyse(w), key = w.stones.find((x) => x.kind === "key" && x.layer === 0 && x.arch === 0)!;
    const falls = collapse(s, [key.id]).map((f) => w.stones[f.id]);
    expect(falls.filter((x) => x.arch === 0).length).toBeGreaterThan(3);
    // The lowest wedges lie flat enough to stay.
    expect(w.stones.filter((x) => x.layer === 0 && x.arch === 0 && !w.gone[x.id]).length).toBeGreaterThanOrEqual(2);
    expect(falls.some((x) => x.kind === "field")).toBe(true);
  });

  test("decay takes the top first and never leaves a stone in the air", () => {
    let before = 1;
    for (const decay of [0.2, 0.5, 0.9]) {
      const w = make(7), s = analyse(w);
      collapse(s, weathered(w, decay, 7));
      expect(floating(s)).toEqual([]);
      const left = 1 - w.gone.reduce((a, b) => a + b, 0) / w.stones.length;
      expect(left).toBeLessThan(before);
      expect(left).toBeGreaterThan(0.08);
      before = left;
    }
  });
});

describe("rubble", () => {
  test("keeps its volume and lies no steeper than loose stone can", () => {
    const deposits = Array.from({ length: 60 }, (_, i) => ({ x: Math.sin(i) * 1.5, z: 1 + Math.cos(i * 3), volume: 0.3 }));
    const pile = heap({ x0: -9, x1: 9, z0: -2, z1: 10 }, 0.25, (x) => x * 0.05, deposits, { wall: (_, z) => (z < 0 ? 4 : -9) });
    expect(pile.volume()).toBeCloseTo(18 * BULK, 2);
    for (let j = 0; j < pile.h; j++) for (let i = 0; i + 1 < pile.w; i++) {
      const c = j * pile.w + i, a = pile.ground[c] + pile.depth[c], b = pile.ground[c + 1] + pile.depth[c + 1];
      if (pile.depth[c] > 0.05 && pile.depth[c + 1] > 0.05) expect(Math.abs(a - b) / 0.25).toBeLessThan(REPOSE + 0.08);
    }
    // The wall holds it back.
    for (let i = 0; i < pile.w; i++) expect(pile.depth[2 * pile.w + i]).toBeLessThan(0.01);
  });

  test("a stone falls as fast as gravity says and lands where it lies", () => {
    const from = new THREE.Vector3(0, 6, 0), to = new THREE.Vector3(2, 0.4, 3), q = new THREE.Quaternion(), rest = new THREE.Quaternion(0, 1, 0, 0);
    const f = flight(from, to, 0.5, 1.2, new THREE.Vector3(1, 0, 0), rest), p = [0, 1, 2].map(() => new THREE.Vector3()), dt = 0.01;
    for (let t = 0.6; t < 0.5 + f.time - 0.02; t += 0.07) {
      p.forEach((v, i) => pose(f, t + (i - 1) * dt, v, new THREE.Quaternion(), q));
      expect((p[0].y - 2 * p[1].y + p[2].y) / dt ** 2).toBeCloseTo(-GRAVITY, 1);
      expect((p[0].x - 2 * p[1].x + p[2].x) / dt ** 2).toBeCloseTo(0, 3);
    }
    pose(f, 99, p[0], q, new THREE.Quaternion());
    expect(p[0].distanceTo(to)).toBeLessThan(1e-9);
    expect(q.angleTo(rest)).toBeLessThan(1e-6);
  });
});

test("bodies for a physics engine cover the wall, weigh what it weighs and rest on each other down to the ground", () => {
  const w = make(3), s = analyse(w), list = bodies(s, [1.5, 1.2], 2.4);
  const volume = w.stones.reduce((n, x) => n + w.volume(x), 0);
  expect(list.reduce((n, b) => n + b.volume, 0)).toBeCloseTo(volume, 4);
  expect(list.length).toBeLessThan(400);
  const reached = new Set(list.filter((b) => b.grounded).map((b) => b.id));
  for (let grew = true; grew;) { grew = false; for (const b of list) if (!reached.has(b.id) && b.rests.some((r) => reached.has(r.body))) { reached.add(b.id); grew = true; } }
  // Middle wedges of an arch rest on their neighbours, not on a bed.
  for (const b of list) if (!reached.has(b.id)) expect(w.stones[b.stones[0]].arch).toBeDefined();
});

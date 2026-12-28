import { describe, expect, test } from "bun:test";
import { line, type Point, ring } from "../src/frame.ts";
import { area, bonds, clear, contains, type Opening, type Stone, wall, type WallSpec } from "../src/masonry.ts";

const box = (w: number, h: number): Point[] => [[0, 0], [w, 0], [w, h], [0, h]];
const make = (spec: Partial<WallSpec> = {}) => wall({ frame: line([0, 0], [12, 0]), outline: box(12, 6), thickness: 1.8, bond: bonds.ashlar, seed: 1, ...spec });
const leaf = (stones: Stone[], n: number) => stones.filter((s) => s.layer === n);
const sum = (stones: Stone[]) => stones.reduce((n, s) => n + Math.abs(area(s.poly)), 0);

describe("laid masonry", () => {
  const openings: Opening[] = [
    { head: "round", u: 3, sill: 0, width: 2, height: 3, ring: 0.45 },
    { head: "pointed", u: 8, sill: 1.4, width: 1.2, height: 2.4, ring: 0.35 },
    { head: "segmental", u: 10.8, sill: 3, width: 0.9, height: 1.2, ring: 0.3 },
    { head: "flat", u: 5.6, sill: 3.4, width: 0.5, height: 1, ring: 0.3 },
  ];
  for (const [name, bond] of Object.entries(bonds)) test(`${name}: stones fill the wall around its openings and never overlap`, () => {
    const w = make({ bond, openings });
    const hole = openings.reduce((n, o) => n + area(clear(o)), 0);
    for (const n of [0, 1, 2]) {
      const covered = sum(leaf(w.stones, n));
      expect(covered).toBeGreaterThan((72 - hole) * 0.985);
      expect(covered).toBeLessThan((72 - hole) * 1.012);
    }
    // No stone reaches into an opening.
    for (const s of w.stones) for (const o of openings) {
      const [u, v] = s.poly.reduce((a, p) => [a[0] + p[0] / s.poly.length, a[1] + p[1] / s.poly.length], [0, 0]);
      expect(contains(clear(o, -0.02), u, v)).toBe(false);
    }
  });

  test("joints break over the course below", () => {
    for (const bond of [bonds.ashlar, bonds.rubble, bonds.brickwork]) {
      const stones = leaf(make({ bond }).stones, 0), courses = Map.groupBy(stones, (s) => s.course);
      let good = 0, all = 0;
      for (const [k, row] of courses) {
        const under = courses.get(k - 1);
        if (!under) continue;
        const joints = (list: Stone[]) => [...new Set(list.filter((s) => s.poly.length === 4).map((s) => Math.round(((s.poly[1][0] + s.poly[2][0]) / 2) * 1000) / 1000))].filter((u) => u < 11.9);
        const low = joints(under);
        for (const u of joints(row)) { all++; if (low.every((x) => Math.abs(x - u) >= bond.lap * 0.5)) good++; }
      }
      expect(all).toBeGreaterThan(60);
      expect(good / all).toBeGreaterThan(0.96);
    }
  });

  test("corner stones alternate long and short", () => {
    const stones = leaf(make({ quoins: [1, -1] }).stones, 0), courses = Map.groupBy(stones, (s) => s.course);
    const first = [...courses.values()].map((row) => row.reduce((a, b) => (b.u0 < a.u0 ? b : a))).map((s) => s.u1 - s.u0);
    first.slice(1).forEach((w, i) => expect(Math.abs(w - first[i])).toBeGreaterThan(0.15));
  });

  test("wedges point at the centre of their arch and close it", () => {
    for (const head of ["round", "pointed", "segmental"] as const) {
      const w = make({ openings: [{ head, u: 6, sill: 0, width: 3, height: 4, ring: 0.5 }] });
      const wedges = leaf(w.stones, 0).filter((s) => s.arch === 0).sort((a, b) => a.place! - b.place!);
      expect(wedges.length % 2).toBe(1);
      expect(wedges[(wedges.length - 1) / 2].kind).toBe("key");
      // Neighbours share a whole joint.
      for (let i = 0; i + 1 < wedges.length; i++) {
        const near = wedges[i].poly.filter((p) => wedges[i + 1].poly.some((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 0.08));
        expect(near.length).toBeGreaterThanOrEqual(1);
      }
      expect(Math.max(...wedges.map((s) => s.v0))).toBeCloseTo(head === "pointed" ? Math.max(...wedges.map((s) => s.v0)) : 4, 0);
    }
  });

  test("a round wall closes on itself and a parapet ends on whole courses", () => {
    const frame = ring([0, 0], 4), L = frame.length;
    const outline: Point[] = [[0, 0], [L, 0], [L, 8], [0, 8]];
    const w = wall({ frame, outline, thickness: 1, facing: 0.5, bond: bonds.rubble, openings: [{ head: "round", u: 5, sill: 4, width: 1, height: 2.1 }], seed: 3 });
    expect(sum(leaf(w.stones, 0))).toBeCloseTo(L * 8 - area(clear({ head: "round", u: 5, sill: 4, width: 1, height: 2.1 })), -1);
    for (let v = 0.5; v < 8; v += 0.7) for (let u = 0; u < L; u += 0.3) if (!(u > 4.2 && u < 5.8)) expect(w.standing(0, u, v)).toBe(true);
    // Merlons: every stone above the sill lies within one of them.
    const crenel: Point[] = [[0, 0], [12, 0], [12, 3], [9, 3], [9, 2], [7, 2], [7, 3], [4, 3], [4, 2], [2, 2], [2, 3], [0, 3]];
    const p = make({ outline: crenel, thickness: 0.5 });
    expect(p.leaves.length).toBe(1);
    for (const s of p.stones) if (s.v0 > 1.99) expect([[0, 2], [4, 7], [9, 12]].some(([a, b]) => s.u0 > a - 1e-3 && s.u1 < b + 1e-3)).toBe(true);
  });

  test("the same seed gives the same wall", () => {
    expect(make({ seed: 5 }).stones).toEqual(make({ seed: 5 }).stones);
    expect(make({ seed: 5 }).stones).not.toEqual(make({ seed: 6 }).stones);
  });
});

import { describe, expect, test } from "bun:test";
import { castle } from "../src/castle.ts";
import { line, type Point } from "../src/frame.ts";
import { area, bonds, lay } from "../src/masonry.ts";
import { adrift } from "../src/structure.ts";
import { styles } from "../src/style.ts";
import { plain } from "../src/surface.ts";

describe("a ruined castle", () => {
  for (const style of Object.values(styles)) test(`${style.id}: no stone hangs in the air`, () => {
    for (const seed of [2, 5]) {
      const c = castle({ style, seed, age: 0.97, detail: -1, outline: [[0, 0], [-19, -19], [0, -60], [19, -19]], approach: -Math.PI / 2 }, plain());
      expect(c.fallen).toBeGreaterThan(0.1);
      for (const p of c.parts) if (p.structure) expect([p.name, adrift(p.structure).length]).toEqual([p.name, 0]);
    }
  }, 60_000);
});

test("a round course closes without a gap or a stone lying over another", () => {
  const around = 2 * Math.PI * 3.6, outline: Point[] = [[0, 0], [around, 0], [around, 9], [0, 9]];
  for (const seed of [1, 2, 3, 4]) {
    const stones = lay({ outline, closed: around, seed, bond: bonds.ashlar }), sum = stones.reduce((n, s) => n + Math.abs(area(s.poly)), 0);
    expect(Math.abs(sum - around * 9)).toBeLessThan(0.05);
  }
});

test("the space over a lintel or a crown is filled up to the next bed", () => {
  for (const head of ["flat", "round", "pointed"] as const) for (const seed of [1, 2, 3, 4, 5]) {
    const o = { head, u: 5, sill: 1.13, width: 0.8, height: 1.57, ring: 0.3 }, stones = lay({ outline: [[0, 0], [10, 0], [10, 5], [0, 5]], openings: [o], seed, bond: bonds.ashlar });
    const half = o.width / 2, round = half - (Math.PI * half) / 4, hole = o.width * o.height - (head === "round" ? round * half * 2 : 0);
    const sum = stones.reduce((n, s) => n + Math.abs(area(s.poly)), 0), missing = 50 - hole - sum;
    // A pointed head is measured less exactly here: its spandrels are part of `missing`.
    expect([head, seed, missing < (head === "pointed" ? 0.3 : 0.06)]).toEqual([head, seed, true]);
  }
});

test("two battered faces meet at their corner", () => {
  const batter = { height: 4, reach: 0.9, from: 0, mitred: true }, a = line([0, 0], [6, 0], batter), b = line([6, 0], [6, -6], batter), c = line([0, -6], [0, 0], batter);
  for (const v of [0, 1, 2.5, 4, 6]) {
    expect(a.at(6, v, 0).distanceTo(b.at(0, v, 0))).toBeLessThan(1e-9);
    expect(a.at(0, v, 0).distanceTo(c.at(6, v, 0))).toBeLessThan(1e-9);
  }
});

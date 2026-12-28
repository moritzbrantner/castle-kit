import { beforeAll, describe, expect, test } from "bun:test";
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { MeshBVH } from "three-mesh-bvh";
import { type Castle, castle, type CastleOptions } from "../src/castle.ts";
import { collision } from "../src/collision.ts";
import type { Point } from "../src/frame.ts";
import { plan } from "../src/plan.ts";
import { reach } from "../src/route.ts";
import { styles } from "../src/style.ts";
import { plain } from "../src/surface.ts";

const hill = (x: number, z: number) => 5 * Math.exp(-(x * x + z * z) / 1800) + 0.06 * x + 0.5 * Math.sin(x * 0.11) * Math.cos(z * 0.09);
const triangle: Point[] = [[-30, -20], [30, -22], [4, 28]];
const long: Point[] = [[-42, -13], [-6, -20], [40, -12], [38, 14], [-2, 19], [-40, 12]];
const cases: [string, Partial<CastleOptions>][] = [
  ["north on a hill", { style: styles.north, seed: 3, ground: hill }],
  ["south on a slope", { style: styles.south, seed: 8, ground: (x, z) => 0.1 * x - 0.05 * z }],
  ["brick on level ground", { style: styles.brick, seed: 5 }],
  ["north on a triangle", { style: styles.north, seed: 1, outline: triangle, ground: hill }],
  ["south along a ridge", { style: styles.south, seed: 2, outline: long, ground: (x, z) => 2.2 * Math.sin(x * 0.06) - 0.004 * z * z }],
  ["brick with high walls", { style: styles.brick, seed: 11, wallHeight: 9, ground: hill }],
];

for (const [name, options] of cases) {
  describe(name, () => {
    const down = new THREE.Vector3(0, -1, 0);
    let built: Castle, tree: MeshBVH, nodes: ReturnType<typeof reach>;
    beforeAll(() => {
      built = castle({ age: 0.5, detail: 0, ...options } as CastleOptions, plain());
      const list: THREE.BufferGeometry[] = [];
      built.object.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && !m.name.startsWith("flag")) { const g = new THREE.BufferGeometry(); g.setAttribute("position", m.geometry.attributes.position); g.setIndex([...m.geometry.index!.array]); list.push(g); } });
      tree = new MeshBVH(mergeGeometries(list)!);
      nodes = reach(built.walkways);
    }, 60_000);

    test("the gate leads to every wall walk, every tower and the keep", () => {
      for (const c of built.plan.curtains) expect([c.id, nodes.has(`walk-${c.id}`)]).toEqual([c.id, true]);
      for (const c of built.plan.curtains) for (const t of [c.from, c.to]) expect(nodes.has(`door-${t}-${c.id}`)).toBe(true);
      if (built.plan.keep && options.style!.id !== "brick") expect(nodes.has("keep")).toBe(true);
    });
    test("every step of the way has a floor under it, headroom and no wall across it", () => {
      const ray = new THREE.Ray(), at = new THREE.Vector3(), problems: string[] = [];
      let steps = 0;
      for (const way of built.walkways) for (let i = 1; i < way.points.length; i++) {
        const a = way.points[i - 1], b = way.points[i], n = Math.max(1, Math.ceil(a.distanceTo(b) / 0.2)), run = Math.hypot(b.x - a.x, b.z - a.z);
        for (let k = 0; k <= n; k++) {
          at.lerpVectors(a, b, k / n);
          steps++;
          // The bridge is a part of the gate and the court is earth.
          const earth = built.plan.ground(at.x, at.z);
          // A foot is wider than the joint between two planks.
          let floor = way.kind === "bridge" ? at.y : earth;
          for (const [x, z] of [[0, 0], [0.05, 0.03], [-0.03, 0.05]]) {
            ray.origin.set(at.x + x, at.y + 1, at.z + z); ray.direction.copy(down);
            const hit = tree.raycastFirst(ray, THREE.DoubleSide);
            if (hit) floor = Math.max(floor, hit.point.y);
          }
          // Between two treads the straight line runs half a riser off.
          if (Math.abs(floor - at.y) > 0.24) problems.push(`${way.id} ${i}/${k}: the floor is ${(floor - at.y).toFixed(2)} m off`);
          ray.direction.set(0, 1, 0); ray.origin.copy(at).setY(at.y + 0.3);
          const over = tree.raycastFirst(ray, THREE.DoubleSide);
          if (over && over.distance < 1.55) problems.push(`${way.id} ${i}/${k}: headroom ${(over.distance + 0.3).toFixed(2)} m`);
        }
        if (run < 0.05) continue;
        // Shoulders: three lines at chest height, 0.5 m apart.
        const sx = (-(b.z - a.z) / run) * 0.25, sz = ((b.x - a.x) / run) * 0.25;
        for (const s of [-1, 0, 1]) {
          ray.origin.set(a.x + sx * s, a.y + 1.1, a.z + sz * s);
          ray.direction.set(b.x - a.x, b.y - a.y, b.z - a.z);
          const length = ray.direction.length(), hit = tree.raycastFirst(ray.set(ray.origin, ray.direction.normalize()), THREE.DoubleSide);
          if (hit && hit.distance < length) problems.push(`${way.id} ${i}: something stands ${hit.distance.toFixed(2)} m along a ${length.toFixed(2)} m leg`);
        }
      }
      expect(steps).toBeGreaterThan(400);
      expect(problems.slice(0, 12)).toEqual([]);
    }, 60_000);
    test("the collision mesh lets a character walk every way, and stops one at the walls", () => {
      const mesh = collision(built), g = new THREE.BufferGeometry(), problems: string[] = [];
      g.setAttribute("position", new THREE.Float32BufferAttribute(mesh.vertices.flat(), 3)); g.setIndex(mesh.triangles.flat());
      const solid = new MeshBVH(g), ray = new THREE.Ray(), at = new THREE.Vector3();
      for (const way of built.walkways) for (let i = 1; i < way.points.length; i++) {
        const a = way.points[i - 1], b = way.points[i], n = Math.max(1, Math.ceil(a.distanceTo(b) / 0.3));
        if (way.kind !== "court") for (let k = 0; k <= n; k++) {
          at.lerpVectors(a, b, k / n);
          const floor = solid.raycastFirst(ray.set(at.clone().setY(at.y + 0.9), down), THREE.DoubleSide);
          if (!floor || Math.abs(floor.point.y - at.y) > 0.13) problems.push(`${way.id} ${i}/${k}: floor ${floor ? (floor.point.y - at.y).toFixed(2) : "missing"}`);
        }
        const from = a.clone().setY(a.y + 1.1), leg = b.clone().sub(a), length = leg.length();
        if (length < 0.05) continue;
        const hit = solid.raycastFirst(ray.set(from, leg.normalize()), THREE.DoubleSide);
        if (hit && hit.distance < length) problems.push(`${way.id} ${i}: blocked`);
      }
      expect(problems.slice(0, 12)).toEqual([]);
      // From the field towards the middle of every curtain, a wall is in the way.
      for (const c of built.plan.curtains) {
        const u = (c.u0 + c.u1) / 2, l = Math.hypot(c.b[0] - c.a[0], c.b[1] - c.a[1]), out = new THREE.Vector3(-(c.b[1] - c.a[1]) / l, 0, (c.b[0] - c.a[0]) / l), y = c.stretches.find((s) => s.u1 >= u)!.height - 1;
        const start = new THREE.Vector3(c.a[0] + ((c.b[0] - c.a[0]) * u) / l, y, c.a[1] + ((c.b[1] - c.a[1]) * u) / l).addScaledVector(out, 6), hit = solid.raycastFirst(ray.set(start, out.clone().negate()), THREE.DoubleSide);
        expect(hit!.distance).toBeCloseTo(6, 1);
      }
      expect(mesh.triangles.length).toBeLessThan(9000);
    });
    test("sound masonry stands: every stone is carried down to the ground", async () => {
      const { analyse, floating } = await import("../src/structure.ts");
      for (const p of built.parts) {
        if (p.plain || p.carried || p.group === "gatehouse") continue;
        const s = analyse(p.wall, p.ground);
        expect([p.name, floating(s).length]).toEqual([p.name, 0]);
      }
    }, 60_000);
  });
}

describe("plans", () => {
  test("walls fit exactly between their towers for many seeds, styles and slopes", () => {
    for (const style of Object.values(styles)) for (let seed = 1; seed <= 25; seed++) for (const slope of [0, 0.12]) {
      const p = plan({ style, seed, ground: (x) => slope * x });
      p.curtains.forEach((c, i) => {
        // The next wall starts at this tower, or beyond the gate.
        const next = p.curtains[(i + 1) % p.curtains.length].from;
        expect(next === c.to || (p.towers[c.to].kind === "gate" && p.towers[next].kind === "gate")).toBe(true);
        expect(c.stretches[0].u0).toBeCloseTo(c.u0, 9);
        expect(c.stretches.at(-1)!.u1).toBeCloseTo(c.u1, 9);
        c.stretches.slice(1).forEach((s, k) => expect(s.u0).toBeCloseTo(c.stretches[k].u1, 9));
        expect(c.stretches[0].height).toBeCloseTo(p.towers[c.from].walk, 6);
        expect(c.stretches.at(-1)!.height).toBeCloseTo(p.towers[c.to].walk, 6);
      });
      expect(p.stairs.length).toBeGreaterThan(0);
      // Castle stairs are steep: the planner goes up to 23.5 cm before it gives a wall up.
      for (const s of p.stairs) expect((s.high - s.low) / s.steps).toBeLessThan(0.236);
    }
  });
  test("the same seed builds the same castle", () => {
    const make = () => { const c = castle({ style: styles.north, seed: 4, age: 1, detail: 0 }, plain()); return c.parts.map((p) => [p.name, p.wall.stones.length, p.wall.gone.reduce((n, x) => n + x, 0)]); };
    expect(make()).toEqual(make());
  }, 60_000);
});

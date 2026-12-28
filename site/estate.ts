// A castle with the land it stands on: road, ditch, trodden court, rocks, trees and grass.
import { random } from "@moritzbrantner/asset-kit-core";
import type { Stage, View } from "@moritzbrantner/asset-kit-core/stage";
import * as THREE from "three";
import { type Castle, castle, type CastleOptions } from "../src/castle.ts";
import type { Point } from "../src/frame.ts";
import { type WorkingGate, gate } from "../src/gate.ts";
import { road, toPath } from "../src/ground.ts";
import { noise3, smooth } from "../src/noise.ts";
import { type Plan, plan } from "../src/plan.ts";
import type { Finish } from "../src/surface.ts";
import { Batch, times } from "../src/batch.ts";
import { weatherOf } from "../src/breach.ts";
import { lump } from "../src/rubble.ts";
import { type Cover, grass, haze, scatter, type Spot, terrain, type Tree, woods } from "./terrain.ts";

export type Estate = { object: THREE.Group; castle: Castle; gate?: WorkingGate; road: Point[]; /** Call it for every picture. */ sample(camera?: THREE.Camera): void; dispose(): void };
export type EstateOptions = CastleOptions & { /** Where it is seen from. Trees stay out of that line, and grass grows there. */ view(c: Castle): View; /** Told the plan before anything is laid. */ planned?(p: Plan): void; trees?: number; /** Clumps of grass near the viewer, and pictures of grass further out. */ blades?: number; cards?: number };

const toSegment = (x: number, z: number, [ax, az]: Point, [bx, bz]: Point) => { const l = (bx - ax) ** 2 + (bz - az) ** 2, t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / l)); return Math.hypot(x - ax - (bx - ax) * t, z - az - (bz - az) * t); };

export async function estate(stage: Stage, finish: Finish, options: EstateOptions): Promise<Estate> {
  options.planned?.(plan(options));
  const built = castle(options, finish), p = built.plan, { ground } = p, g = p.gate, object = new THREE.Group(), n = p.outline.length;
  const start: Point = [g.centre[0] + g.out[0] * (g.bridge + 1), g.centre[1] + g.out[1] * (g.bridge + 1)], way = road(p.natural, start, g.out, 330);
  // Inside, the way leads from the gate to the keep.
  const middle: Point = p.keep ? p.keep.centre : [p.outline.reduce((s, q) => s + q[0], 0) / n, p.outline.reduce((s, q) => s + q[1], 0) / n], inner: Point[] = [[g.centre[0] + g.out[0] * 3, g.centre[1] + g.out[1] * 3], [g.centre[0] - g.out[0] * 9, g.centre[1] - g.out[1] * 9], middle];
  /** Metres from the outer face of the masonry. */
  const toWall = (x: number, z: number) => {
    let wall = Infinity;
    for (let i = 0; i < n; i++) wall = Math.min(wall, toSegment(x, z, p.outline[i], p.outline[(i + 1) % n]));
    for (const t of p.towers) wall = Math.min(wall, Math.max(0, Math.hypot(x - t.centre[0], z - t.centre[1]) - t.radius - (options.style.batter[1] ?? 0)));
    return wall;
  };
  const cover: Cover = (x, z, steep) => {
    const wide = noise3(x * 0.11, 3, z * 0.11, 21), fine = noise3(x * 0.7, 5, z * 0.7, 22);
    const wall = toWall(x, z);
    const court = p.inside(x, z), far = Math.hypot(x, z);
    const track = far < 330 ? toPath(way, x, z) : 99, ruts = Math.abs(track - 0.75);
    let dirt = smooth(2.2 + wide * 2.6 + fine * 1.2, 1.0, track) * (0.72 + 0.28 * smooth(0.5, 0.1, ruts)), cobbles = 0, forest = 0;
    // Bare earth where feet, goats and falling water keep the grass down.
    dirt = Math.max(dirt, smooth(0.8 + 5.5 * wide * fine + 1.6 * wide, 0.2, wall) * 0.85, smooth(0.6, 0.74, noise3(x * 0.07, 9, z * 0.07, 24) * 0.6 + fine * 0.4) * smooth(95, 40, far) * 0.75);
    if (court) {
      dirt = Math.max(dirt, 0.35 + 0.65 * smooth(0.36, 0.56, wide * 0.7 + fine * 0.3));
      cobbles = smooth(3.4 + fine * 1.4, 2.2, toPath(inner, x, z));
      if (p.keep) cobbles = Math.max(cobbles, smooth(p.keep.half[0] + 4 + fine * 2, p.keep.half[0] + 2, Math.hypot(x - middle[0], z - middle[1])));
      dirt *= 1 - cobbles;
    } else forest = smooth(0.5, 0.62, wood(x, z)) * smooth(84, 112, far) + smooth(0.55, 0.75, wide) * 0.25 * smooth(20, 60, far);
    const gx = x - g.centre[0], gz = z - g.centre[1], ditch = Math.abs(gx * g.along[0] + gz * g.along[1]) < 18 && gx * g.out[0] + gz * g.out[1] < 11 ? 0.2 : 1, rock = Math.max(ditch * smooth(0.7, 1.15, steep + (fine - 0.5) * 0.4), smooth(1.2, 1.9, steep)) * (track < 4 ? smooth(2, 4, track) : 1);
    dirt = Math.max(dirt, smooth(0.36, 0.6, steep + (wide - 0.5) * 0.3) * 0.6);
    const left = 1 - rock;
    forest *= 1 - dirt;
    return [forest * left, dirt * left, rock, cobbles * left];
  };
  const seed = options.seed;
  function wood(x: number, z: number) { return noise3(x * 0.017, seed, z * 0.017, 31) * 0.72 + noise3(x * 0.055, 2, z * 0.055, 32) * 0.28; }

  object.add(built.object);
  let working: WorkingGate | undefined;
  if ((options.age ?? 0.6) < 0.9) {
    working = gate({ stone: options.style.id, width: g.width, height: g.height, bridge: g.bridge, loft: g.walk - g.floor }, finish);
    working.object.position.copy(built.gate.position);
    working.object.rotation.y = built.gate.turn;
    object.add(working.object);
  }
  object.add(await terrain(ground, { cover }));
  const r = random(`${seed}/land`), seen = options.view(built), [vx, , vz] = seen.position, [lx, , lz] = seen.target, ll = Math.hypot(lx - vx, lz - vz) || 1;
  // Nothing may stand between the viewer and the castle.
  const open = (x: number, z: number, room: number) => { const t = ((x - vx) * (lx - vx) + (z - vz) * (lz - vz)) / ll, s = Math.abs((x - vx) * (lz - vz) - (z - vz) * (lx - vx)) / ll; return t > -4 && t < ll + 10 && s < room + t * 0.62; };
  const clear = (x: number, z: number, room: number) => !p.inside(x, z) && p.outline.every((a, i) => toSegment(x, z, a, p.outline[(i + 1) % n]) > room + 6) && toPath(way, x, z) > room;
  if (options.trees !== 0) {
    // Woods stand on the far slopes. Close to the walls the garrison keeps the field open, but for some scrub.
    const far: Tree[] = [], spots: Spot[] = [], cells = new Map<string, { x: number; z: number }[]>(), north = options.style.id === "north", want = options.trees ?? 4200;
    const near = north ? ["greyhaven-pines.kit.spruce", "greyhaven-pines.kit.scots-pine", "greyhaven-trees.kit.birch"] : ["greyhaven-trees.kit.oak", "greyhaven-trees.kit.beech", "greyhaven-trees.kit.beech-2"], bushes = ["woodland-bushes.kit.hawthorn-1", "woodland-bushes.kit.hazel-1", "woodland-bushes.kit.juniper-1", "woodland-bushes.kit.bramble-1"];
    for (let i = 0; i < 60_000 && far.length < want; i++) {
      const a = r() * Math.PI * 2, d = 44 + 450 * Math.sqrt(r()), x = Math.cos(a) * d, z = Math.sin(a) * d, edge = smooth(0.47, 0.56, wood(x, z)) * smooth(100, 128, d), from = Math.hypot(x - vx, z - vz), scrub = d < 128;
      if (r() > (scrub ? 0.01 : 0.004) + edge || !clear(x, z, scrub ? 4 : 8) || (open(x, z, scrub ? 4 : 12) && d < 190) || from < 14) continue;
      const cx = Math.floor(x / 5), cz = Math.floor(z / 5);
      let tight = false;
      for (let q = -1; q < 2 && !tight; q++) for (let w = -1; w < 2 && !tight; w++) tight = !!cells.get(`${cx + q}/${cz + w}`)?.some((s) => Math.hypot(s.x - x, s.z - z) < (scrub ? 2 : 4));
      if (tight) continue;
      cells.set(`${cx}/${cz}`, [...(cells.get(`${cx}/${cz}`) ?? []), { x, z }]);
      const conifer = noise3(x * 0.02, 8, z * 0.02, 33) * 0.7 + r() * 0.3 < (north ? 0.62 : 0.3);
      if (scrub) spots.push({ x, z, size: r.range(0.7, 1.4), turn: r() * 7, key: r.pick(bushes), level: from < 60 ? "lod0" : "lod1" });
      else if (from < 105) spots.push({ x, z, size: r.range(0.75, 1.2), turn: r() * 7, key: r.pick(near), level: "lod1" });
      else far.push({ x, z, size: conifer ? r.range(12, 21) : r.range(9, 15), conifer });
    }
    object.add(woods(ground, far, seed), await scatter(stage, ground, spots, { shadow: true }));
  }
  object.add(litter());
  if (options.blades !== 0) {
    const passage = (x: number, z: number) => { const dx = x - g.centre[0], dz = z - g.centre[1], d = dx * g.out[0] + dz * g.out[1]; return Math.abs(dx * g.along[0] + dz * g.along[1]) < g.width / 2 + 0.7 && d > -g.depth - 1.5 && d < g.bridge + 0.6; };
    const off = (x: number, z: number) => passage(x, z) || p.inside(x, z) && [...p.halls, ...(p.keep ? [p.keep] : [])].some((h) => Math.hypot(x - h.centre[0], z - h.centre[1]) < Math.max(...h.half)) || toWall(x, z) < 0.12;
    const rank = (x: number, z: number) => { const d = toWall(x, z); return d < 1.3 ? smooth(1.3, 0.35, d) * smooth(0.36, 0.56, noise3(x * 0.4, 2, z * 0.4, 25)) * smooth(1.6, 3, toPath(way, x, z)) : 0; };
    const ahead = Math.min(11, ll * 0.4);
    object.add(grass(ground, cover, [vx + ((lx - vx) / ll) * ahead, vz + ((lz - vz) / ll) * ahead], { count: options.blades ?? 6500, cards: options.cards ?? 72_000, reach: 14, far: 94, seed: 1, keepOff: off, rank, tall: (x, z) => 0.68 + 0.42 * smooth(6, 46, toWall(x, z)) }));
  }
  const air = haze(object);
  return { object, castle: built, gate: working, road: way, sample: air.sample, dispose: air.dispose };

  /** Stones that came down the hill, that the plough turned up or that the masons left lying at the foot of the wall. */
  function litter() {
    const shapes = 7, group = new THREE.Group(), weather = weatherOf(0.35), q = random(`${seed}/litter`), places: THREE.Matrix4[][] = Array.from({ length: shapes }, () => []);
    for (let i = 0; i < 9000; i++) {
      const a = q() * Math.PI * 2, d = 14 + 78 * q(), x = Math.cos(a) * d, z = Math.sin(a) * d, wall = toWall(x, z), track = toPath(way, x, z), patch = noise3(x * 0.13, 1, z * 0.13, 26);
      if (p.inside(x, z) || wall < 0.3) continue;
      const want = 0.5 * smooth(5, 0.5, wall) * smooth(0.4, 0.6, patch) + 0.35 * smooth(4.5, 2.4, track) * smooth(1.3, 2.2, track) * smooth(0.4, 0.6, patch) + 0.3 * smooth(0.62, 0.72, patch);
      if (q() > want) continue;
      const s = 0.06 + 0.3 * q() ** 4 + (wall < 4 ? 0.08 * q() : 0), y = ground(x, z);
      places[q.int(0, shapes - 1)].push(new THREE.Matrix4().compose(new THREE.Vector3(x, y + s * 0.04, z), new THREE.Quaternion().setFromEuler(new THREE.Euler((q() - 0.5) * 0.7, q() * 7, (q() - 0.5) * 0.7)), new THREE.Vector3(s, s, s)));
    }
    places.forEach((list, k) => {
      if (!list.length) return;
      const b = new Batch(), size: [number, number, number] = [1 + (k % 3) * 0.25, 0.55 + (k % 2) * 0.2, 0.75 + (k % 4) * 0.12];
      lump(b, new THREE.Matrix4(), size, options.style.id === "south" ? "south" : "north", k * 5 + 1, (v, up) => times(weather(v, up, 0.5), 1.1), 0.16);
      b.build(finish, "stone").traverse((o) => {
        const from = o as THREE.Mesh;
        if (!from.isMesh) return;
        const mesh = new THREE.InstancedMesh(from.geometry, from.material, list.length);
        list.forEach((m, i) => mesh.setMatrixAt(i, m));
        mesh.userData.guide = mesh.castShadow = mesh.receiveShadow = true;
        group.add(mesh);
      });
    });
    group.name = "litter";
    return group;
  }
}

// What the kit writes to files: walls, towers, gates and whole castles in every style, with what a game needs beside the mesh.
import type { Collision, MadePiece } from "@moritzbrantner/asset-kit-core";
import * as THREE from "three";
import { Batch, times } from "./batch.ts";
import { breach, curtain, fracture, type WallOptions, weatherOf } from "./breach.ts";
import { type Castle, castle, type CastleOptions } from "./castle.ts";
import { collision } from "./collision.ts";
import { block, dressWall, workSkin } from "./dress.ts";
import { readFinish } from "./finish.ts";
import { gate } from "./gate.ts";
import { land } from "./ground.ts";
import { reach } from "./route.ts";
import { lump } from "./rubble.ts";
import { ages, type Style, styles } from "./style.ts";
import type { Finish } from "./surface.ts";

type Rest = Omit<MadePiece, "key" | "title" | "family">;
const round = (n: number) => Math.round(n * 1000) / 1000, flat = (p: THREE.Vector3) => p.toArray().map(round);
const boxOf = (o: THREE.Object3D): Collision => { const b = new THREE.Box3().setFromObject(o); return { boxes: [{ min: flat(b.min), max: flat(b.max) }] }; };

/** A short wall that wears all three materials. The showcase takes its materials from here. */
function sample(style: Style, finish: Finish): Rest {
  const w = curtain({ style, seed: 1, length: 3.2, height: 2.2, thickness: 0.9 }), weather = weatherOf(0.5), b = new Batch(), far = new Batch();
  dressWall(b, w, { stone: style.id, detail: 1, age: 0.4, weather, striped: style.striped, back: true });
  block(b, new THREE.Matrix4().makeTranslation(0, 0.09, 0.5), [2.6, 0.18, 0.2], 0.012, workSkin("beam", 0.3));
  dressWall(far, w, { stone: style.id, detail: -1, age: 0.4, weather, striped: style.striped, back: true });
  const model = b.build(finish, "sample"), distant = far.build(finish, "far");
  distant.position.z = -2.4;
  model.add(distant);
  return { model, collision: { boxes: [{ min: [-1.6, 0, -0.9], max: [1.6, 4.4, 0.6] }, { min: [-1.6, 0, -3.3], max: [1.6, 4.4, -2.4] }] }, data: { about: "The near wall is laid stone by stone. The one behind it is what the same wall looks like at its farthest level." } };
}

/** The castle the single parts are taken from: a square on level ground, so that they fit each other. */
const square = (style: Style, detail: CastleOptions["detail"], age: number, only: CastleOptions["only"], finish: Finish): Castle =>
  castle({ style, seed: 21, age, detail, keep: true, wallHeight: 7, approach: Math.PI / 2, outline: [[-26, 24], [26, 24], [26, -28], [-26, -28]], only }, finish);
/** Move a part so that its own middle is at the origin and it looks towards +Z. */
function centred(object: THREE.Object3D, at: readonly [number, number], turn: number, y = 0) {
  const out = new THREE.Group();
  object.updateMatrixWorld(true);
  const m = new THREE.Matrix4().makeRotationY(-turn).multiply(new THREE.Matrix4().makeTranslation(-at[0], -y, -at[1]));
  object.traverse((o) => { const mesh = o as THREE.Mesh; if (mesh.isMesh) { const g = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld).applyMatrix4(m); const copy = new THREE.Mesh(g, mesh.material); copy.name = mesh.name; out.add(copy); } });
  return out;
}
type Cut = { groups(c: Castle): string[]; place(c: Castle): { at: readonly [number, number]; turn: number; y?: number }; data?(c: Castle): Record<string, unknown> };
const facing = (out: readonly [number, number]) => Math.atan2(out[0], out[1]);
const cuts: Record<string, Cut> = {
  "corner-tower": { groups: (c) => [`tower-${c.plan.towers.find((t) => t.kind === "corner")!.id}`], place: (c) => { const t = c.plan.towers.find((q) => q.kind === "corner")!; return { at: t.centre, turn: 0 }; }, data: (c) => { const t = c.plan.towers.find((q) => q.kind === "corner")!; return { radius: t.radius, walkHeight: round(t.walk), deckHeight: round(t.deck), doors: doorsOf(c, t.id, t.centre) }; } },
  "stretch-with-stair": { groups: (c) => [`curtain-${c.plan.stairs[0].curtain}`, `stair-${c.plan.stairs[0].curtain}`], place: (c) => { const w = c.plan.curtains[c.plan.stairs[0].curtain], l = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]); return { at: [(w.a[0] + w.b[0]) / 2, (w.a[1] + w.b[1]) / 2], turn: facing([-(w.b[1] - w.a[1]) / l, (w.b[0] - w.a[0]) / l]) }; }, data: (c) => { const s = c.plan.stairs[0], w = c.plan.curtains[s.curtain]; return { builtLength: round(w.u1 - w.u0), walkHeight: round(w.stretches[0].height), stair: { steps: s.steps, riser: round((s.high - s.low) / s.steps), width: s.width } }; } },
  gatehouse: { groups: (c) => ["gatehouse", ...c.plan.gate.towers.map((t) => `tower-${t}`)], place: (c) => ({ at: c.plan.gate.centre, turn: facing(c.plan.gate.out), y: c.plan.gate.floor }), data: (c) => { const g = c.plan.gate; return { passage: { width: g.width, height: g.height, depth: g.depth }, walkHeight: round(g.walk - g.floor), workingGate: "Put the piece working-gate of the same style at this origin.", ditch: { length: g.bridge, depth: 3.1 } }; } },
  keep: { groups: () => ["keep"], place: (c) => ({ at: c.plan.keep!.centre, turn: -c.plan.keep!.turn }), data: (c) => ({ size: c.plan.keep!.half.map((h) => round(h * 2)), floor: round(c.plan.keep!.floor), height: round(c.plan.keep!.height) }) },
  hall: { groups: () => ["hall-0"], place: (c) => ({ at: c.plan.halls[0].centre, turn: -c.plan.halls[0].turn }) },
};
/** Where the doors of a tower are, as seen from its middle. */
function doorsOf(c: Castle, tower: number, centre: readonly [number, number]) {
  return c.walkways.filter((w) => w.kind === "tower" && w.from.startsWith(`door-${tower}-`)).flatMap((w) => [w.points[0], w.points.at(-1)!]).map((p) => [round(p.x - centre[0]), round(p.y), round(p.z - centre[1])]);
}
/** The collision of the whole castle, cut down to what lies near one part of it. */
function near(c: Castle, box: THREE.Box3, at: readonly [number, number], turn: number, y: number): Collision {
  const mesh = collision(c), m = new THREE.Matrix4().makeRotationY(-turn).multiply(new THREE.Matrix4().makeTranslation(-at[0], -y, -at[1])), room = box.clone().expandByScalar(0.05), p = new THREE.Vector3();
  const moved = mesh.vertices.map((v) => p.set(...(v as [number, number, number])).applyMatrix4(m).clone()), keep = mesh.triangles.filter((t) => t.every((i) => { const q = moved[i]; return q.x > room.min.x && q.x < room.max.x && q.z > room.min.z && q.z < room.max.z; }));
  const used = new Map<number, number>(), vertices: number[][] = [], triangles = keep.map((t) => t.map((i) => { let k = used.get(i); if (k === undefined) { used.set(i, k = vertices.length); vertices.push(flat(moved[i])); } return k; }));
  return triangles.length ? { mesh: { vertices, triangles } } : { boxes: [{ min: flat(box.min), max: flat(box.max) }] };
}
function part(style: Style, finish: Finish, name: string, age: number): Rest {
  const { groups, place, data } = cuts[name], plan = square(style, -1, age, () => false, finish), names = new Set(groups(plan)), only = (g: string) => names.has(g);
  const make = (detail: 1 | 0 | -1) => { const c = square(style, detail, age, only, finish), { at, turn, y = 0 } = place(c); return centred(c.object, at, turn, y); };
  // The keep is large, and its stones are seen from the court or from the field.
  const model = make(name === "keep" ? 0 : 1), box = new THREE.Box3().setFromObject(model), { at, turn, y = 0 } = place(plan);
  return { model, levels: [{ model: make(-1), distance: 45 }], collision: near(plan, box, at, turn, y), data: data?.(plan) };
}

function machine(style: Style, finish: Finish): Rest {
  const made = gate({ stone: style.id, width: 3, height: 4.1, bridge: 4.8, loft: 7 }, finish, { nodes: true }), m = made.mechanism, clip = made.clip();
  // The mesh is written with the gate closed, which is where the clip begins.
  made.turn(0);
  return {
    model: made.object, clips: [clip], reduce: [{ share: 0.2, distance: 30 }],
    collision: { boxes: [{ id: "grille", min: [-1.64, 0, -1.8], max: [1.64, 4.25, -1.7] }, { id: "bridge", min: [-2, -0.2, 0.1], max: [2, 0.1, 4.8] }] },
    data: { clip: "open", drumTurns: round(m.turns / Math.PI / 2), crankTurnsPerDrumTurn: m.ratio, liftMetres: round(m.lift), kilograms: { bridge: Math.round(m.mBridge), portcullis: Math.round(m.mGrille), counterweight: Math.round(m.mWeight) }, bridgeDrumRadius: round(m.rBridge), grilleDrumRadius: m.rGrille, collisionMoves: "The box grille goes up with the node portcullis. The box bridge turns with the node bridge about its hinge." },
  };
}
/** A whole castle on its hill. It is laid coarsely: single stones up close belong to the parts. */
function whole(style: Style, finish: Finish, seed: number, age: number): Rest {
  const c = castle({ style, seed, age, detail: -1, size: 30, ground: land("hill", seed, 9) }, finish), p = c.plan, found = reach(c.walkways);
  const line = (points: THREE.Vector3[]) => points.map(flat);
  return {
    model: c.object, collision: { mesh: collision(c) },
    data: {
      seed, land: { kind: "hill", rise: 9, about: "Call land() and the plan's ground() for the earth it stands on. heights is a coarse copy, in rows along +X.", heights: heights(p.ground, 56, 4) },
      gate: { position: flat(c.gate.position), turn: round(c.gate.turn), piece: `${style.id}-working-gate` },
      towers: p.towers.map((t) => ({ kind: t.kind, centre: t.centre.map(round), radius: t.radius, walk: round(t.walk), deck: round(t.deck) })),
      ways: c.walkways.map((w) => ({ from: w.from, to: w.to, kind: w.kind, width: w.width, points: line(w.points) })), reachedFromTheField: [...found.keys()],
      ...(c.fallen ? { fallenShare: round(c.fallen) } : {}),
    },
  };
}
function heights(ground: (x: number, z: number) => number, reach: number, step: number) {
  const n = (reach * 2) / step + 1;
  return { from: [-reach, -reach], step, columns: n, rows: n, metres: Array.from({ length: n * n }, (_, i) => Math.round(ground(-reach + (i % n) * step, -reach + Math.floor(i / n) * step) * 100) / 100) };
}
function broken(style: Style, finish: Finish, state: "breached" | "ruin"): Rest {
  const options: WallOptions = { style, seed: 5, length: 12, height: 6, thickness: 1.9 }, make = (detail: 1 | -1) => breach({ ...options, state, detail, strike: { u: 6.2, v: 2.4, size: 1.4 } }, finish), made = make(1);
  made.sample(made.end + 1);
  const { volume } = made;
  return { model: still(made.object), levels: [{ model: settled(make(-1)), distance: 45 }], collision: wallBoxes(made), data: { cubicMetres: { wall: round(volume.whole), missing: round(volume.missing), heap: round(volume.heap), carriedOff: round(volume.carried) } } };
}
const settled = (b: ReturnType<typeof breach>) => { b.sample(b.end + 1); return still(b.object); };
/** A BatchedMesh cannot be written to a file. Turn it into plain meshes in the pose it has now. */
function still(object: THREE.Object3D) {
  const out = new THREE.Group();
  object.updateMatrixWorld(true);
  object.traverse((o) => {
    if (!(o as THREE.BatchedMesh).isBatchedMesh) { if ((o as THREE.Mesh).isMesh && o.visible) { const m = o as THREE.Mesh, copy = new THREE.Mesh(m.geometry, m.material); copy.matrixAutoUpdate = false; copy.matrix.copy(m.matrixWorld); copy.matrix.decompose(copy.position, copy.quaternion, copy.scale); copy.name = m.name; out.add(copy); } return; }
    const b = o as THREE.BatchedMesh, g = b.geometry, matrix = new THREE.Matrix4(), position: number[] = [], normal: number[] = [], uv: number[] = [], color: number[] = [], index: number[] = [], p = new THREE.Vector3(), n = new THREE.Vector3(), rot = new THREE.Matrix3();
    for (let i = 0; i < b.instanceCount; i++) {
      const { vertexStart, vertexCount, start, count } = b.getGeometryRangeAt(b.getGeometryIdAt(i))!, first = position.length / 3;
      b.getMatrixAt(i, matrix);
      rot.getNormalMatrix(matrix);
      for (let k = vertexStart; k < vertexStart + vertexCount; k++) {
        p.fromBufferAttribute(g.attributes.position as THREE.BufferAttribute, k).applyMatrix4(matrix); n.fromBufferAttribute(g.attributes.normal as THREE.BufferAttribute, k).applyMatrix3(rot).normalize();
        position.push(p.x, p.y, p.z); normal.push(n.x, n.y, n.z);
        uv.push(g.attributes.uv.getX(k), g.attributes.uv.getY(k));
        const c = g.attributes.color as THREE.BufferAttribute;
        color.push(...[c.getX(k), c.getY(k), c.getZ(k), 1].map((x) => Math.round(x * 255)));
      }
      for (let k = start; k < start + count; k++) index.push(g.index!.getX(k) - vertexStart + first);
    }
    const plain = new THREE.BufferGeometry();
    plain.setAttribute("position", new THREE.Float32BufferAttribute(position, 3)); plain.setAttribute("normal", new THREE.Float32BufferAttribute(normal, 3)); plain.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    plain.setAttribute("color", new THREE.BufferAttribute(new Uint8Array(color), 4, true));
    plain.setIndex(position.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(index, 1) : new THREE.Uint16BufferAttribute(index, 1));
    out.add(new THREE.Mesh(plain, b.material as THREE.Material));
  });
  return out;
}
/** Boxes for what still stands, in cells of half a metre, and low ones for the heap. */
function wallBoxes(b: ReturnType<typeof breach>): Collision {
  const { wall: w } = b, L = w.frame.length, thick = w.spec.thickness, boxes: { min: number[]; max: number[] }[] = [], step = 0.5;
  for (let u = 0; u < L; u += step) {
    let from: number | undefined;
    for (let v = 0; v <= 9; v += step) {
      const there = [0, 1, 2].filter((l) => w.standing(l, u + step / 2, v + step / 2)).length > 1;
      if (there && from === undefined) from = v;
      if (!there && from !== undefined) { boxes.push({ min: [u - L / 2, from, -thick].map(round), max: [u - L / 2 + step, v, 0].map(round) }); from = undefined; }
    }
  }
  if (b.pile) for (let x = -L / 2 - 4; x < L / 2 + 4; x += 1) for (let z = -7; z < 5; z += 1) { const y = b.pile.top(x + 0.5, z + 0.5); if (b.pile.rubble(x + 0.5, z + 0.5) > 0.15) boxes.push({ min: [x, 0, z].map(round), max: [x + 1, round(y), z + 1] }); }
  return { boxes };
}
function bodies(style: Style, finish: Finish): Rest {
  const f = fracture({ style, seed: 5, length: 8, height: 5, thickness: 1.9, detail: 0 }, finish), box = new THREE.Box3().setFromObject(f.object);
  return { model: f.object, separate: true, collision: { boxes: f.bodies.map((b) => ({ id: b.node, min: b.centre.map((c, i) => round(c - b.half[i])), max: b.centre.map((c, i) => round(c + b.half[i])) })) }, data: { about: "Remove a body, then every body that no longer rests on enough of its beds. area is in square metres, mass in tonnes.", size: flat(box.getSize(new THREE.Vector3())), bodies: f.bodies } };
}
function stones(style: Style, finish: Finish): Rest {
  const b = new Batch(), weather = weatherOf(0.5);
  [[0, 0, 0.62], [0.95, 0.1, 0.5], [-0.85, 0.2, 0.44], [0.3, 0.85, 0.36], [-0.4, 0.9, 0.28], [1.3, 0.8, 0.22]].forEach(([x, z, s], i) => lump(b, new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0.14 * (i % 3), i * 1.3, 0.12 * (i % 2))).setPosition(x, s * 0.3, z), [s, s * 0.66, s * 0.78], style.id, i + 3, (p, up) => times(weather(p, up, 0.5), 1), 0.4));
  const model = b.build(finish, "stones");
  return { model, collision: boxOf(model) };
}

type Entry = Pick<MadePiece, "key" | "title" | "family"> & { style: Style; make(finish: Finish): Rest | Promise<Rest> };
export function entries(): Entry[] {
  return Object.values(styles).flatMap((style) => {
    const one = (key: string, title: string, family: string, make: Entry["make"]): Entry => ({ key: `${style.id}-${key}`, title: `${style.title}, ${title}`, family, style, make });
    const straight = (length: number) => one(`wall-${length}m`, `wall, ${length} m`, "Walls", (finish) => {
      const make = (detail: 1 | -1) => { const w = curtain({ style, seed: length, length, height: 6, thickness: 1.9 }), b = new Batch(); b.coarse = detail < 0; dressWall(b, w, { stone: style.id, detail, age: 0.45, weather: weatherOf(0.55), striped: style.striped, hidden: (_, v) => v < -0.35 }); return b.build(finish, "wall"); };
      return { model: make(1), levels: [{ model: make(-1), distance: 45 }], collision: { boxes: [{ min: [-length / 2, -0.35, -1.9], max: [length / 2, 6, style.batter[1]] }, { min: [-length / 2, 6, -0.45], max: [length / 2, 6 + style.merlon.sill + style.merlon.height, 0] }] }, data: { walkHeight: 6, thickness: 1.9, tonnes: Math.round(length * 6 * 1.9 * 2.3) } };
    });
    return [
      one("masonry-sample", "masonry sample", "Walls", (f) => sample(style, f)),
      straight(4), straight(8), straight(12),
      one("wall-breached", "wall, breached", "Ruins", (f) => broken(style, f, "breached")),
      one("wall-ruin", "wall, old ruin", "Ruins", (f) => broken(style, f, "ruin")),
      one("fracture-wall", "wall in bodies for physics", "Ruins", (f) => bodies(style, f)),
      one("fallen-stones", "fallen stones", "Ruins", (f) => stones(style, f)),
      one("corner-tower", "corner tower", "Towers and gates", (f) => part(style, f, "corner-tower", ages.weathered)),
      one("stretch-with-stair", "curtain wall with its stair", "Walls", (f) => part(style, f, "stretch-with-stair", ages.weathered)),
      one("gatehouse", "gatehouse", "Towers and gates", (f) => part(style, f, "gatehouse", ages.weathered)),
      one("working-gate", "drawbridge and portcullis on one windlass", "Towers and gates", (f) => machine(style, f)),
      one("keep", "keep", "Buildings", (f) => part(style, f, "keep", ages.weathered)),
      one("hall", "hall", "Buildings", (f) => part(style, f, "hall", ages.weathered)),
      one("castle", "castle on a hill", "Castles", (f) => whole(style, f, 4, ages.weathered)),
      // Ruins of whole castles are large files. One is enough to look at, and the code makes the others.
      ...(style.id === "north" ? [one("castle-ruin", "ruined castle on a hill", "Castles", (f) => whole(style, f, 4, ages.ruined))] : []),
    ];
  });
}
/** Every piece in turn. `only` keeps the build short while working on one of them. */
export async function* pieces(only?: RegExp): AsyncGenerator<MadePiece> {
  for (const { style, make, ...rest } of entries()) if (!only || only.test(rest.key)) yield { ...rest, tags: [style.id], ...await make(await readFinish(style.id)) };
}

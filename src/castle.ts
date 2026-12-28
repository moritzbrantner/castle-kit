// Build a plan: lay every wall, carry the parapets out on corbels, floor the walks, roof the towers, and if the
// castle is old enough, let part of it fall and lie where it fell.
import { random } from "@moritzbrantner/asset-kit-core";
import * as THREE from "three";
import { Batch, blend, times, type Tint, white } from "./batch.ts";
import { block, dressWall, type Dress, stoneSkin, uvIn, workSkin } from "./dress.ts";
import { type Frame, floor as floorFrame, line, type Point, ring, ringU } from "./frame.ts";
import { type Bond, bonds, centre, type Opening, type Wall, wall, type WallSpec } from "./masonry.ts";
import { noise3, smooth } from "./noise.ts";
import { along, type CastleSpec, type Curtain, inTower, local, PARAPET, type Plan, plan, type Rect, SHELL, spot, type Stair, STAIR, WALK, WALL } from "./plan.ts";
import { beam, coneRoof, hipRoof, plane, cover, ridge, saddleRoof } from "./roof.ts";
import { debris, type Heap, heap, heapMesh, lump } from "./rubble.ts";
import { type Walkway, walkways } from "./route.ts";
import { analyse, collapse, type Structure, struck, weathered } from "./structure.ts";
import { battlement, merlons } from "./style.ts";
import { atlases, cell, type Finish } from "./surface.ts";

export type CastleOptions = CastleSpec & {
  /** 0 just built, about 0.6 weathered, 1 a ruin. Walls begin to fall above 0.75. */
  age?: number;
  detail?: Dress["detail"];
  /** Cut the masonry open: stones whose middle lies here are left out, and the cut shows how the wall is laid. */
  section?(x: number, z: number, part?: string): boolean;
  /** Draw only these groups. All walls are still laid, so what is drawn stays the same. */
  only?(group: string): boolean;
};
/** One laid wall of the castle, with what it stands on. */
export type Part = {
  name: string; group: string; wall: Wall; structure?: Structure;
  ground(u: number): number;
  /** Something other than earth carries it: the wall below a parapet, a floor under a gable. */
  carried?(u: number): boolean;
  hidden?(u: number, v: number, leaf: number): boolean;
  back?: boolean; plain?: boolean;
};
export type Castle = {
  object: THREE.Group; plan: Plan; parts: Part[]; walkways: Walkway[]; pile?: Heap;
  /** Share of the castle's stone that has fallen. */
  fallen: number;
  stones: number; volume: number;
  flags: { mesh: THREE.Mesh; length: number; group: string }[];
  gate: { position: THREE.Vector3; turn: number };
};

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const on = (p: Point, y: number) => V(p[0], y, p[1]);
/** A place on a wall, facing out of it. */
export function placeOn(frame: Frame, u: number, v: number, d: number) {
  const p = frame.at(u, v, d), x = frame.at(u + 0.05, v, d).sub(frame.at(u - 0.05, v, d)).normalize(), z = frame.at(u, v, d + 0.05).sub(p).normalize(), y = z.clone().cross(x).normalize();
  return new THREE.Matrix4().makeBasis(x, y, x.clone().cross(y)).setPosition(p);
}

export function castle(options: CastleOptions, finish: Finish): Castle {
  const p = plan(options), { style } = options, { ground } = p, age = options.age ?? 0.6, ruin = Math.max(0, (age - 0.75) / 0.25), detail = options.detail ?? 1;
  const r = random(`${options.seed}/build`), round = style.towers === "round", stone = style.id;
  const parts: Part[] = [], flags: Castle["flags"] = [], { only = () => true } = options;
  const batches = new Map<string, Batch>(), of = (group: string) => { let b = batches.get(group); if (!b) { batches.set(group, b = new Batch()); b.coarse = detail < 0; } return b; };

  // ---- how weather marks the stone
  const damp: Tint = [0.62, 0.66, 0.5], moss: Tint = [0.5, 0.58, 0.32], soot: Tint = [0.6, 0.58, 0.55];
  const weather = (q: THREE.Vector3, up: number, tone: number): Tint => {
    const { x, y, z } = q;
    let t = times(white, 0.9 + 0.1 * noise3(x * 0.33, y * 0.4, z * 0.33, 1));
    if (age > 0.12) {
      const streak = noise3(x * 1.7, y * 0.16, z * 1.7, 2), foot = 1 - smooth(0.1, 1.7 + noise3(x * 0.6, 0, z * 0.6, 4) * 1.6, y - ground(x, z));
      t = blend(t, [t[0] * soot[0], t[1] * soot[1], t[2] * soot[2]], smooth(0.52, 0.9, streak) * 0.75 * age);
      t = blend(t, [t[0] * damp[0], t[1] * damp[1], t[2] * damp[2]], foot * 0.85 * age);
      if (up > 0.5) t = blend(t, [t[0] * moss[0], t[1] * moss[1], t[2] * moss[2]], smooth(0.35, 0.75, noise3(x * 0.9, y, z * 0.9, 5)) * 0.8 * age);
    }
    return times(t, 0.95 + tone * 0.05);
  };
  const dress = (part: Part): Dress => ({ stone, detail, age: age * 0.8, weather, striped: style.striped, hidden: part.hidden, back: detail < 0 && !ruin && /^(tower|keep|hall)/.test(part.group) && !part.carried ? false : part.back });
  const lay = (name: string, group: string, spec: Omit<WallSpec, "seed" | "bond"> & { bond?: Bond }, rest: Partial<Part> = {}): Wall => {
    const built = wall({ bond: style.bond, ...spec, seed: `${options.seed}/${name}` });
    parts.push({ name, group, wall: built, ground: () => built.sheets[0].v0 + 0.2, ...rest });
    return built;
  };
  const plinthAt = (y: number) => (style.plinth ? { top: y + style.plinth.height, bond: style.plinth.bond } : undefined);
  const underground = (frame: Frame, thick: number) => (u: number, v: number) => { const a = frame.at(u, v, 0), b = frame.at(u, v, -thick); return v < Math.min(ground(a.x, a.z), ground(b.x, b.z)) - 0.35; };
  const earth = (frame: Frame) => (u: number) => { const a = frame.at(u, 0, 0); return ground(a.x, a.z) - 0.3; };
  const slit = (u: number, sill: number): Opening => ({ head: "flat", u, sill, width: 0.18, height: 1.15, ring: 0.28 });
  const door = (u: number, sill: number, width = 1.05, height = 2.25): Opening => ({ head: style.arch === "pointed" ? "pointed" : "round", u, sill, width, height, ring: 0.3, voussoir: stone === "brick" ? 0.11 : 0.24 });
  const window = (u: number, sill: number, width = 0.85, height = 1.7): Opening => ({ head: style.arch, u, sill, width, height, ring: 0.26, voussoir: stone === "brick" ? 0.11 : 0.22 });
  const trimmed = (group: string, frame: Frame, u: number, v: number, d: number, size: [number, number, number], bevel = 0.03, kind: "trim" | "square" | "cut" = "trim", shape?: (q: THREE.Vector3) => void) => {
    const pick = r();
    pending.push({ group, near: frame.at(u, v, d), stands: () => true, draw: (b) => block(b, placeOn(frame, u, v, d), size, bevel, stoneSkin(stone, kind, age * 0.8, pick), (q, up) => times(weather(q, up, pick), 0.86 + pick * 0.14), shape) });
    return pending.at(-1)!;
  };
  // Single blocks and carpentry wait until it is known what still stands under them.
  type Pending = { group: string; near: THREE.Vector3; stands: () => boolean; draw: (b: Batch) => void };
  const pending: Pending[] = [];
  const timber = (group: string, near: THREE.Vector3, stands: () => boolean, draw: (b: Batch) => void) => pending.push({ group, near, stands, draw });
  const sound = (w: Wall, u: number, v: number, leaf = 0) => () => w.standing(leaf, u, v);

  // ---- what crowns a wall: string course, corbels, parapet
  function copings(group: string, w: Wall, from: number, to: number, walk: number) {
    if (!style.merlon.coping) return;
    const top = walk + style.merlon.sill + style.merlon.height;
    for (const [a, b] of merlons(style, from, to)) {
      const n = b - a > 0.9 ? 2 : 1, tile = stone === "brick";
      for (let i = 0; i < n; i++) {
        const u = a + ((b - a) * (i + 0.5)) / n, piece = trimmed(group, w.frame, u, top + 0.07, -PARAPET / 2, [(b - a) / n + (n === 1 ? 0.12 : 0.05), 0.17, PARAPET + 0.16], 0.035, "trim", (q) => { if (q.y > 0) q.z *= tile ? 0.35 : 0.72; });
        piece.stands = sound(w, u, top - 0.15);
      }
    }
  }
  function stringCourse(group: string, w: Wall, from: number, to: number, v: number, d = 0) {
    const n = Math.max(1, Math.round((to - from) / 0.95));
    for (let i = 0; i < n; i++) {
      const u = from + ((to - from) * (i + 0.5)) / n;
      trimmed(group, w.frame, u, v, d + 0.03, [(to - from) / n - 0.008, 0.2, 0.26], 0.05).stands = sound(w, u, v - 0.2);
    }
  }
  function corbels(group: string, w: Wall, from: number, to: number, top: number, reach: number, pitch: number) {
    const n = Math.max(1, Math.round((to - from) / pitch));
    for (let i = 0; i <= n; i++) {
      if (w.frame.closed && i === n) continue;
      const u = from + ((to - from) * i) / n;
      for (let k = 0; k < 3; k++) {
        const out = (reach + 0.05) * ((k + 1) / 3), h = 0.24;
        trimmed(group, w.frame, u, top - 0.6 + k * h, out / 2 - 0.12, [0.3, h, out + 0.24], 0.05, "trim", (q) => { if (q.y < 0 && q.z > 0) { q.z -= reach * 0.26; } }).stands = sound(w, u, top - 0.95);
      }
    }
  }
  /** A parapet set out over the wall below on corbels, open towards the inside. */
  function parapet(name: string, group: string, below: Wall, frame: Frame, walk: number, ends: [number, number], quoins?: [number, number]) {
    const L = frame.length, foot = walk - 0.42, crenel = battlement(style, ends[0], ends[1], walk);
    const arcade: Point[] = [];
    if (style.crown === "arches" && !frame.closed) {
      // Little arches between the corbels.
      const n = Math.max(2, Math.round(L / 0.98)), pitch = L / n;
      for (let i = 0; i < n; i++) {
        const a = i * pitch + 0.14, b = (i + 1) * pitch - 0.14, m = (a + b) / 2, h = (b - a) / 2;
        arcade.push([a, foot]);
        for (let k = 0; k <= 8; k++) { const t = Math.PI - (k / 8) * Math.PI; arcade.push([m + Math.cos(t) * h, foot + Math.sin(t) * h * 0.95]); }
        arcade.push([b, foot]);
      }
    }
    const outline: Point[] = [[0, foot], ...arcade, [L, foot], ...crenel.map(([u, v]): Point => [u, v]).reverse()];
    const share = below.frame.length / L;
    const w = lay(name, group, { frame, outline, thickness: PARAPET, quoins, levels: [walk] }, { carried: (u) => below.standing(0, u * share, walk - 1.0) });
    copings(group, w, ends[0], ends[1], walk);
    return w;
  }

  // ---- floors
  function planks(group: string, shape: (x: number) => [number, number] | undefined, half: number, place: (x: number, z: number) => THREE.Vector3, stands: () => boolean, joists = true) {
    const wide = 0.27, n = Math.round((half * 2) / wide);
    for (let i = 0; i < n; i++) {
      const x = -half + (i + 0.5) * ((half * 2) / n), span = shape(x);
      if (!span || span[1] - span[0] < 0.2) continue;
      const pick = r(), a = place(x, span[0]), b = place(x, span[1]);
      const lost = ruin > 0 && r() < ruin * 1.2;
      timber(group, a, () => stands() && !lost, (batch) => beam(batch, a.clone().setY(a.y - 0.035), b.clone().setY(b.y - 0.035), [0.07, (half * 2) / n - 0.012], pick, "plank", times(white, 0.7 + pick * 0.3)));
    }
    if (joists) for (const k of [-0.62, -0.2, 0.2, 0.62]) {
      const z = k * half, span = shape(z);
      if (!span) continue;
      const a = place(span[0], z), b = place(span[1], z), pick = r();
      timber(group, a, stands, (batch) => beam(batch, a.clone().setY(a.y - 0.19), b.clone().setY(b.y - 0.19), [0.24, 0.2], pick));
    }
  }
  function paving(name: string, group: string, frame: Frame, outline: Point[], carried: (u: number, v: number) => boolean) {
    const w = wall({ frame, outline, thickness: 0.1, bond: bonds.flags, kind: "flag", seed: `${options.seed}/${name}` });
    parts.push({ name, group, wall: w, ground: () => Infinity, back: false, plain: true });
    if (ruin > 0) for (const s of w.stones) { const [u, v] = centre(s.poly); if (!carried(u, v)) w.gone[s.id] = 1; }
    floors.push({ wall: w, carried });
    return w;
  }
  const floors: { wall: Wall; carried: (u: number, v: number) => boolean }[] = [];

  // ---- joinery in openings
  function leafDoor(group: string, w: Wall, o: Opening, d: number) {
    const n = Math.round(o.width / 0.2), wide = o.width / n, spring = o.head === "round" ? o.height - o.width / 2 : o.height - o.width * 0.68;
    if (ruin > 0.4) return;
    for (let i = 0; i < n; i++) {
      const x = (i + 0.5) * wide - o.width / 2, high = o.head === "round" ? spring + Math.sqrt(Math.max(0, (o.width / 2) ** 2 - x * x)) : spring + (o.width * 0.68) * (1 - (Math.abs(x) / (o.width / 2)) ** 1.4), pick = r();
      timber(group, w.frame.at(o.u + x, o.sill, d), sound(w, o.u, o.sill + o.height + 0.2), (b) => beam(b, w.frame.at(o.u + x, o.sill + 0.02, d), w.frame.at(o.u + x, o.sill + high - 0.02, d), [0.07, wide - 0.008], pick, "plank", times(white, 0.62 + pick * 0.25), V(1, 0, 0)));
    }
    for (const h of [0.24, 0.72]) timber(group, w.frame.at(o.u, o.sill, d), sound(w, o.u, o.sill + o.height + 0.2), (b) => {
      const m = placeOn(w.frame, o.u, o.sill + spring * h + 0.1, d + 0.05);
      block(b, m, [o.width - 0.06, 0.085, 0.022], 0.006, workSkin("strap", 0.3));
    });
  }
  function glaze(group: string, w: Wall, o: Opening, d: number) {
    if (ruin > 0) return;
    const skin = cell(atlases.works, "glass", 0);
    timber(group, w.frame.at(o.u, o.sill, d), () => true, (b) => b.face("works", [[-1, 0], [1, 0], [1, 1], [-1, 1]].map(([x, y]) => w.frame.at(o.u + (x * o.width) / 2, o.sill + y * o.height, d)), [uvIn(skin, 0, 0), uvIn(skin, 1, 0), uvIn(skin, 1, 1), uvIn(skin, 0, 1)], [0.9, 0.9, 0.9]));
  }
  function flag(group: string, at: THREE.Vector3, tall: number, length: number, stands: () => boolean) {
    if (ruin > 0.2) return;
    timber(group, at, stands, (b) => beam(b, at, at.clone().add(V(0, tall, 0)), [0.07, 0.07], 0.3, "wood"));
    const g = new THREE.PlaneGeometry(length, length * 0.42, 16, 3).translate(length / 2 + 0.05, 0, 0), q = g.attributes.position as THREE.BufferAttribute;
    // A swallow-tailed pennon.
    for (let i = 0; i < q.count; i++) { const x = q.getX(i) / length; q.setY(i, q.getY(i) * (1 - 0.35 * x)); if (x > 0.98) q.setX(i, q.getX(i) - length * 0.22 * (1 - Math.abs(q.getY(i)) / (length * 0.137))); }
    const c = cell(atlases.works, "cloth", 0), uv = g.attributes.uv as THREE.BufferAttribute, color = new Uint8Array(q.count * 4), base = new THREE.Color(style.colors.cloth), charge = new THREE.Color(style.colors.charge);
    for (let i = 0; i < q.count; i++) {
      const y = Math.round((1 - uv.getY(i)) * 3), k = y === 1 || y === 2 ? 0 : 1, t = i % 17 < 2 ? charge : k ? base : base;
      color.set([t.r * 255, t.g * 255, t.b * 255, 255], i * 4);
      const [s, v] = uvIn(c, uv.getX(i), uv.getY(i)); uv.setXY(i, s, v);
    }
    g.setAttribute("color", new THREE.BufferAttribute(color, 4, true));
    const cloth = (finish.works as THREE.MeshStandardMaterial).clone();
    cloth.name = "castle-cloth"; cloth.side = THREE.DoubleSide;
    const mesh = new THREE.Mesh(g, cloth);
    mesh.name = `flag-${flags.length}`;
    mesh.position.copy(at).add(V(0, tall - length * 0.25, 0));
    mesh.rotation.y = 0.5;
    mesh.userData.rest = (q.array as Float32Array).slice();
    flags.push({ mesh, length, group });
  }

  // ================================================================ curtains
  const curtainWalls: Wall[] = [];
  for (const c of p.curtains) {
    const group = `curtain-${c.id}`, frame = line(c.a, c.b, { height: style.batter[0], reach: style.batter[1], from: Math.max(c.base + 0.8, Math.min(ground(...along(c.a, c.b, c.u0, 0.5)), ground(...along(c.a, c.b, c.u1, 0.5)))) });
    const top: Point[] = [], walkLine: Point[] = [];
    // The battlements belong to the higher stretch where steps join two.
    const joins = c.stretches.slice(1).map((s, i) => { const before = c.stretches[i], n = Math.max(1, Math.ceil(Math.abs(s.height - before.height) / 0.2)), run = n * 0.3, up = s.height > before.height; return { up, n, from: up ? s.u0 - run : s.u0, to: up ? s.u0 : s.u0 + run, low: Math.min(s.height, before.height), high: Math.max(s.height, before.height) }; });
    c.stretches.forEach((s, i) => {
      const a = i ? (joins[i - 1].up ? joins[i - 1].from : joins[i - 1].to) : s.u0, b = i < joins.length ? (joins[i].up ? joins[i].from : joins[i].to) : s.u1;
      top.push(...battlement(style, a, b, s.height));
      walkLine.push([i ? joins[i - 1].up ? joins[i - 1].to : joins[i - 1].from : s.u0, s.height - 0.1], [i < joins.length ? (joins[i].up ? joins[i].to : joins[i].from) : s.u1, s.height - 0.1]);
    });
    const front: Point[] = [[c.u0, c.base], [c.u1, c.base], ...top.reverse()], behind: Point[] = [[c.u0, c.base], [c.u1, c.base], ...[...walkLine].reverse()];
    const openings: Opening[] = [];
    const lowest = Math.min(...c.stretches.map((s) => s.height));
    for (let u = c.u0 + 3.2; u < c.u1 - 2.5; u += 5.6) if (stone !== "brick") { const h = c.stretches.find((s) => u >= s.u0 && u <= s.u1)!.height; if (h - 2.9 > ground(...along(c.a, c.b, u, 0.5)) + 1.4 && h - lowest < 0.05) openings.push(slit(u, h - 2.9)); }
    const w = lay(group, group, { frame, outline: front, behind, thickness: WALL, facing: PARAPET, core: 1, openings, plinth: plinthAt(Math.max(...[c.u0, (c.u0 + c.u1) / 2, c.u1].map((u) => ground(...along(c.a, c.b, u, 0.4))))), levels: c.stretches.map((s) => s.height) }, { ground: earth(frame), hidden: (u, v, leaf) => underground(frame, WALL)(u, v) || (leaf > 0 && v > walkHeight(c, u) - 0.12 && v < walkHeight(c, u) + 0.05 && ruin === 0) });
    curtainWalls.push(w);
    c.stretches.forEach((s, i) => {
      const a = i ? (joins[i - 1].up ? joins[i - 1].from : joins[i - 1].to) : s.u0, b = i < joins.length ? (joins[i].up ? joins[i].from : joins[i].to) : s.u1;
      copings(group, w, a, b, s.height);
      stringCourse(group, w, Math.max(a, c.u0 + 0.4), Math.min(b, c.u1 - 0.4), s.height + 0.02);
      // Flagstones on the level parts, treads between them.
      const e0 = i ? joins[i - 1].to : s.u0, f1 = i < joins.length ? joins[i].from : s.u1;
      paving(`${group}-walk-${i}`, group, floorFrame(along(c.a, c.b, 0, -PARAPET), along(c.a, c.b, 1, -PARAPET), () => s.height), [[e0, 0], [f1, 0], [f1, WALL - PARAPET], [e0, WALL - PARAPET]], (u, v) => w.standing(1, u, s.height - 0.3) && w.standing(v > 1.2 ? 2 : 1, u, s.height - 0.3));
    });
    for (const j of joins) for (let k = 0; k < j.n; k++) {
      const h = j.low + ((j.high - j.low) * (k + 1)) / j.n, u = j.up ? j.from + (k + 0.5) * 0.3 : j.to - (k + 0.5) * 0.3, tall = h - j.low + 0.1;
      trimmed(group, frame, u, h - tall / 2, WALK, [0.31, tall, WALL - PARAPET], 0.02, "cut").stands = sound(w, u, j.low - 0.4, 1);
    }
    // Buttresses where a grey wall runs long.
    if (stone === "north") for (let u = c.u0 + 5.8; u < c.u1 - 4.5; u += 7.4) {
      const low = ground(...along(c.a, c.b, u, 0.7)) - 0.5, high = lowest - 1.6;
      let k = 0;
      for (let v = low; v < high; k++) { const h = 0.36 + r() * 0.08, t = (v - low) / (high - low), deep = t > 0.62 ? 0.5 : 0.85; for (const side of k % 2 ? [-0.3, 0.3] : [0]) trimmed(group, frame, u + side, v + h / 2, deep / 2 - 0.1, [k % 2 ? 0.58 : 1.18, h - 0.01, deep + 0.3], 0.03, k % 3 ? "cut" : "trim").stands = sound(w, u, v + 0.3); v += h; }
      trimmed(group, frame, u, high + 0.14, 0.12, [1.24, 0.5, 0.8], 0.04, "trim", (q) => { if (q.y > 0 && q.z > 0) q.z = -0.3; }).stands = sound(w, u, high);
    }
    // The roof of the higher stretch reaches over the steps, as its battlements do.
    if (style.gallery) gallery(c, group, c.stretches.map((s, i) => ({ height: s.height, u0: i ? (joins[i - 1].up ? joins[i - 1].from : joins[i - 1].to) : s.u0, u1: i < joins.length ? (joins[i].up ? joins[i].from : joins[i].to) : s.u1 })));
  }
  function walkHeight(c: Curtain, u: number) { return (c.stretches.find((s) => u >= s.u0 && u <= s.u1) ?? c.stretches[u < c.stretches[0].u0 ? 0 : c.stretches.length - 1]).height; }
  /** A tiled roof over the walk, on posts at the back. */
  function gallery(c: Curtain, group: string, spans: Curtain["stretches"]) {
    if (ruin > 0) return;
    for (const s of spans) {
      const from = Math.max(s.u0, c.u0 + 0.4), to = Math.min(s.u1, c.u1 - 0.4), eave = s.height + style.merlon.sill + style.merlon.height + 0.2, high = eave + 1.5, n = Math.max(1, Math.round((to - from) / 2.4));
      if (to - from < 1) continue;
      const at = (u: number, d: number, y: number) => on(along(c.a, c.b, u, d), y);
      timber(group, at(from, 0, eave), () => true, (b) => {
        for (let i = 0; i <= n; i++) {
          const u = from + ((to - from) * i) / n;
          // No post in the way of those who come up a stair.
          if (p.stairs.some((x) => x.curtain === c.id && Math.abs(u - x.head - Math.sign(x.head - x.foot) * 0.75) < 1)) continue;
          const k = Math.min(to - 0.1, Math.max(from + 0.1, u));
          beam(b, at(k, -WALL + 0.16, s.height), at(k, -WALL + 0.16, eave - 0.05), [0.18, 0.18], (i * 0.37) % 1, "beam", times(white, 0.8), V(1, 0, 0));
          beam(b, at(k, -WALL - 0.2, eave), at(k, -0.05, eave), [0.18, 0.16], (i * 0.53) % 1);
          beam(b, at(k, -WALL - 0.32, eave - 0.06), at(k, WALK + 0.24, high), [0.13, 0.12], (i * 0.23) % 1);
          beam(b, at(k, 0.42, eave - 0.06), at(k, WALK + 0.24, high), [0.13, 0.12], (i * 0.29) % 1);
          for (const side of [-1, 1]) if (k + side * 0.55 > from && k + side * 0.55 < to) beam(b, at(k, -WALL + 0.16, eave - 0.75), at(k + side * 0.62, -WALL + 0.16, eave - 0.08), [0.11, 0.11], (i * 0.71) % 1);
        }
        beam(b, at(from, -WALL + 0.16, eave - 0.02), at(to, -WALL + 0.16, eave - 0.02), [0.2, 0.2], 0.2);
        const d = { age, seed: `${options.seed}/${group}/${s.height}`, weather };
        cover(b, plane(at(from, 0.52, eave - 0.1), at(to, 0.52, eave - 0.1), at(to, WALK + 0.24, high + 0.1), at(from, WALK + 0.24, high + 0.1)), style.roof.cover, d);
        cover(b, plane(at(to, -WALL - 0.42, eave - 0.1), at(from, -WALL - 0.42, eave - 0.1), at(from, WALK + 0.24, high + 0.1), at(to, WALK + 0.24, high + 0.1)), style.roof.cover, { ...d, seed: `${d.seed}/b` });
        ridge(b, at(from, WALK + 0.24, high + 0.12), at(to, WALK + 0.24, high + 0.12), style.roof.cover, d);
      });
    }
  }

  // ================================================================ towers
  /** Doors of a tower, as directions out of its middle. */
  const doors = new Map<number, { way: Point; at: Point; curtain?: number }[]>();
  const enter = (t: number, at: Point, curtain?: number) => {
    const { centre: c, turn } = p.towers[t], dx = at[0] - c[0], dz = at[1] - c[1], cos = Math.cos(turn), sin = Math.sin(turn), x = dx * cos + dz * sin, z = -dx * sin + dz * cos;
    // A door passes straight through its wall.
    const way: Point = round ? [dx, dz] : Math.abs(x) > Math.abs(z) ? [Math.sign(x) * cos, Math.sign(x) * sin] : [-Math.sign(z) * sin, Math.sign(z) * cos];
    doors.set(t, [...(doors.get(t) ?? []), { at, curtain, way: [way[0] / Math.hypot(...way), way[1] / Math.hypot(...way)] }]);
  };
  for (const c of p.curtains) for (const [t, step] of [[c.from, 1], [c.to, -1]] as const) {
    let u = step > 0 ? c.u0 - 3 : c.u1 + 3;
    while (inTower(p.towers[t], round, ...along(c.a, c.b, u, WALK)) || (step > 0 ? u < c.u0 : u > c.u1)) u += step * 0.03;
    enter(t, along(c.a, c.b, u, WALK), c.id);
  }
  const g = p.gate, gx = (s: number, d: number): Point => [g.centre[0] + g.along[0] * s + g.out[0] * d, g.centre[1] + g.along[1] * s + g.out[1] * d];
  g.towers.forEach((t, i) => { const T = p.towers[t], side = i ? -1 : 1, d = round ? -2.35 : -1.75; let s = (i ? 1 : -1) * (g.width / 2 + 0.2); while (!inTower(T, round, ...gx(s, d))) s -= side * 0.03; enter(t, gx(s, d)); });

  const towerWalls = new Map<number, Wall[]>();
  for (const t of p.towers) {
    const group = `tower-${t.id}`, list: Wall[] = [], { radius: R } = t, floorY = t.walk, seedTower = random(`${options.seed}/${group}`);
    const lowG = t.base + 0.9, batter = { height: style.batter[0], reach: style.batter[1], from: lowG };
    const eave = t.deck + (style.roof.shape === "saddle" ? 0 : 0), brick = stone === "brick";
    const crownReach = style.crown === "none" ? 0 : 0.42;
    if (round) {
      // Where the ring closes, no door may be.
      const ways = (doors.get(t.id) ?? []).map((q) => Math.atan2(q.way[1], q.way[0])), far = (a: number) => Math.min(9, ...ways.map((w) => Math.abs(Math.atan2(Math.sin(a - w), Math.cos(a - w)))));
      const start = Array.from({ length: 48 }, (_, i) => (i / 48) * Math.PI * 2).reduce((a, b) => (far(b) > far(a) + 1e-9 ? b : a)), frame = ring(t.centre, R, start, batter), L = frame.length;
      const openings: Opening[] = [];
      for (const q of doors.get(t.id) ?? []) openings.push(door(ringU(frame, R, start, Math.atan2(q.way[1], q.way[0])), floorY));
      const clash = (u: number, v: number, h: number, w: number) => openings.some((o) => Math.min(Math.abs(o.u - u), L - Math.abs(o.u - u)) < (o.width + w) / 2 + 0.7 && v < o.sill + o.height + 0.7 && v + h > o.sill - 0.7);
      const outward = Math.atan2(t.centre[1], t.centre[0]);
      for (const [v, shift] of [[floorY - 3.4, 0], [floorY + 0.9, 0.25], [t.deck - 1.9, -0.2]] as const) for (const k of [-0.95, 0, 0.95]) {
        const u = ringU(frame, R, start, outward + k + shift);
        if (v > lowG + 2 && u > 0.8 && u < L - 0.8 && !clash(u, v, 1.15, 0.2)) openings.push(slit(u, v));
      }
      const w = lay(group, group, { frame, outline: [[0, t.base], [L, t.base], [L, t.deck - 0.1], [0, t.deck - 0.1]], thickness: SHELL, facing: SHELL / 2, core: 0, openings, levels: [floorY] }, { ground: earth(frame), hidden: underground(frame, SHELL) });
      list.push(w);
      stringCourse(group, w, 0, L, floorY - 0.6);
      corbels(group, w, 0, L, t.deck - 0.35, crownReach, 0.86);
      const outer = ring(t.centre, R + crownReach, start);
      parapet(`${group}-crown`, group, w, outer, t.deck, [0, outer.length - style.merlon.gap]);
      if (t.roofed) timber(group, on(t.centre, t.deck), () => ruin === 0, (b) => coneRoof(b, on(t.centre, t.deck + style.merlon.sill + style.merlon.height + 0.22), R + crownReach + 0.42, (R + 0.6) * style.roof.pitch, style.roof.cover as "slate", { age, seed: `${options.seed}/${group}`, weather }));
      else flag(group, on(t.centre, t.deck), 5.2, 2.2, () => ruin === 0);
      const inner = R - SHELL + 0.12, disc = (x: number): [number, number] | undefined => (Math.abs(x) < inner ? [-Math.sqrt(inner * inner - x * x), Math.sqrt(inner * inner - x * x)] : undefined);
      planks(group, disc, inner, (x, z) => V(t.centre[0] + x, floorY, t.centre[1] + z), () => ruin < 0.35 || seedTower() > ruin);
      planks(group, (x) => { const s = disc(x); return s && x > 0.6 && x < 1.5 ? [s[0], 0.2] : s; }, inner, (x, z) => V(t.centre[0] + x, t.deck, t.centre[1] + z), () => ruin === 0);
    } else {
      const turn = t.turn, corners = [[1, -1], [1, 1], [-1, 1], [-1, -1]].map(([x, z]): Point => { const X = x * R, Z = z * R; return [t.centre[0] + X * Math.cos(turn) - Z * Math.sin(turn), t.centre[1] + X * Math.sin(turn) + Z * Math.cos(turn)]; });
      const outward: Point = [t.centre[0], t.centre[1]];
      // Gables look out over the field and back over the court.
      const sidesOf = [0, 1, 2, 3].map((k) => { const a = corners[(k + 1) % 4], b = corners[k], m: Point = [(a[0] + b[0]) / 2 - t.centre[0], (a[1] + b[1]) / 2 - t.centre[1]]; return { a, b, m, out: (m[0] * outward[0] + m[1] * outward[1]) / (R * Math.hypot(...outward) || 1) }; });
      const gableAxis = Math.abs(sidesOf[0].out) > Math.abs(sidesOf[1].out) ? 0 : 1, rise = R * style.roof.pitch;
      sidesOf.forEach((s, k) => {
        const frame = line(s.a, s.b, batter.reach ? { ...batter, mitred: true } : undefined), L = frame.length, openings: Opening[] = [], gable = brick && k % 2 === gableAxis;
        for (const q of doors.get(t.id) ?? []) if ((q.way[0] * s.m[0] + q.way[1] * s.m[1]) / R > 0.9) { const u = ((q.at[0] - s.a[0]) * (s.b[0] - s.a[0]) + (q.at[1] - s.a[1]) * (s.b[1] - s.a[1])) / L; if (u > 0.6 && u < L - 0.6) openings.push(door(u, floorY)); }
        const doored = openings.length > 0;
        if (s.out > -0.3) for (const v of [floorY - 3.4, ...(doored ? [] : [floorY + 0.9])]) if (v > lowG + 2.2) openings.push(slit(L / 2, v));
        if (brick) for (const u of [L * 0.3, L * 0.7]) openings.push(window(u, t.deck - 1.7, 0.62, 1.3));
        const outline: Point[] = [[0, t.base], [L, t.base]], topY = brick ? eave + 0.3 : t.deck - 0.1;
        if (gable) {
          // A stepped gable that stands above the roof behind it.
          const n = style.gableSteps, high = topY + rise + 0.55;
          for (let i = 0; i < n; i++) { const u = L - (i * L) / 2 / (n + 0.6), v = topY + 0.35 + ((high - topY - 0.35) * (i + 0.0)) / n; if (i) outline.push([u, topY + 0.35 + ((high - topY - 0.35) * (i - 0.0)) / n - (high - topY - 0.35) / n + 0]); outline.push([u, v + (high - topY - 0.35) / n - (high - topY - 0.35) / n + (i ? 0 : 0)]); }
          outline.splice(2);
          const step = L / 2 / (n + 0.7), lift = (high - topY) / (n + 0.4);
          for (let i = 0; i <= n; i++) { outline.push([L - i * step, topY + lift * (i + 0.4)]); if (i < n) outline.push([L - (i + 1) * step, topY + lift * (i + 0.4)]); }
          for (let i = n; i >= 0; i--) { outline.push([i * step, topY + lift * (i + 0.4)]); if (i > 0) outline.push([i * step, topY + lift * (i - 0.6)]); }
          openings.push(window(L / 2, topY + 0.7, 0.6, 1.5));
          for (const o of [-1, 1]) openings.push(window(L / 2 + o * L * 0.2, topY + 0.5, 0.45, 1.05));
          for (let i = 0; i <= n; i++) for (const m of i === n ? [L / 2] : [i * step + step / 2, L - i * step - step / 2]) {
            const wide = i === n ? L - 2 * n * step : step, y = topY + lift * (i + 0.4) + 0.07;
            const cap = trimmed(group, frame, m, y, -0.28, [wide + 0.1, 0.15, 0.72], 0.03, "trim", (q) => { if (q.y > 0) q.z *= 0.6; });
            cap.stands = () => w.standing(0, m, y - 0.25);
          }
        } else outline.push([L, topY], [0, topY]);
        const behind: Point[] = [[SHELL * 0.98, t.base], [L - SHELL * 0.98, t.base], [L - SHELL * 0.98, topY - 0.02], [SHELL * 0.98, topY - 0.02]];
        const w: Wall = lay(`${group}-${k}`, group, { frame, outline, behind, thickness: SHELL, facing: SHELL / 2, core: 0, openings, quoins: k % 2 ? [1, -1] : [-1, 1], levels: [floorY], plinth: plinthAt(lowG) }, { ground: earth(frame), hidden: underground(frame, SHELL) });
        list.push(w);
        if (brick) {
          // A band of bricks set on edge under the eaves.
          for (let i = 0, n = Math.round(L / 0.3); i < n; i++) if (i % 2) trimmed(group, frame, ((i + 0.5) * L) / n, t.deck - 0.25 - 1.75, 0.04, [0.15, 0.22, 0.16], 0.01, "trim").stands = sound(w, ((i + 0.5) * L) / n, t.deck - 2.3);
          for (const o of openings) if (o.width > 0.4 && o.width < 0.7) glaze(group, w, o, -0.5);
          return;
        }
        stringCourse(group, w, 0, L, floorY - 0.6);
        corbels(group, w, 0.15, L - 0.15, t.deck - 0.35, crownReach, 0.98);
        const X = (s.b[0] - s.a[0]) / L, Z = (s.b[1] - s.a[1]) / L, o: Point = [-Z * crownReach, X * crownReach];
        const a: Point = [s.a[0] + o[0] - X * crownReach, s.a[1] + o[1] - Z * crownReach], b: Point = [s.b[0] + o[0] + X * crownReach, s.b[1] + o[1] + Z * crownReach];
        const crown = line(a, b);
        parapet(`${group}-crown-${k}`, group, w, crown, t.deck, [0, crown.length], k % 2 ? [1, -1] : [-1, 1]);
      });
      const at = (x: number, z: number, y: number) => { const c = Math.cos(turn), s = Math.sin(turn); return V(t.centre[0] + x * c - z * s, y, t.centre[1] + x * s + z * c); };
      const inner = R - SHELL + 0.1;
      planks(group, () => [-inner, inner], inner, (x, z) => at(x, z, floorY), () => ruin < 0.35);
      if (!brick) planks(group, (x) => (x > 0.6 && x < 1.5 ? [-inner, 0.2] : [-inner, inner]), inner, (x, z) => at(x, z, t.deck), () => ruin === 0);
      const d = { age, seed: `${options.seed}/${group}`, weather };
      if (brick) {
        const e = R + 0.35, q = R - 0.5, y = eave + 0.32, x = gableAxis === 0;
        // Eaves along the sides without gables.
        const quad = (x ? [[-q, e], [q, e], [q, -e], [-q, -e]] : [[-e, -q], [-e, q], [e, q], [e, -q]]).map(([a, b]) => at(a, b, y - 0.35 * style.roof.pitch));
        timber(group, on(t.centre, eave), () => ruin === 0, (b) => saddleRoof(b, quad as never, e * style.roof.pitch, style.roof.cover, d));
      } else if (t.roofed) {
        const e = R + crownReach + 0.45, y = t.deck + style.merlon.sill + style.merlon.height + 0.55, posts = R + crownReach - PARAPET - 0.12;
        timber(group, on(t.centre, t.deck), () => ruin === 0, (b) => {
          for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, -1], [0, 1], [-1, 0], [1, 0]]) beam(b, at(x * posts, z * posts, t.deck), at(x * posts, z * posts, y), [0.2, 0.2], Math.abs(x * 0.3 + z * 0.2), "beam", times(white, 0.8), V(1, 0, 0));
          for (const [x0, z0, x1, z1] of [[-1, -1, 1, -1], [1, -1, 1, 1], [1, 1, -1, 1], [-1, 1, -1, -1]]) beam(b, at(x0 * posts, z0 * posts, y - 0.05), at(x1 * posts, z1 * posts, y - 0.05), [0.2, 0.2], 0.6);
          hipRoof(b, [[-e, e], [e, e], [e, -e], [-e, -e]].map(([x, z]) => at(x, z, y - 0.12)), e * style.roof.pitch, style.roof.cover, d);
        });
      } else flag(group, on(t.centre, t.deck), 5.6, 2.4, () => ruin === 0);
    }
    towerWalls.set(t.id, list);
  }

  // ================================================================ gatehouse
  {
    const group = "gatehouse", span = (d: number) => { const T = p.towers[g.towers[0]], C = Math.hypot(T.centre[0] - g.centre[0], T.centre[1] - g.centre[1]); return { left: -C, right: C, d }; }, { left, right } = span(0);
    const passage: Opening = { head: style.arch, u: 0, sill: g.floor - 0.08, width: g.width, height: g.height + 0.08, ring: 0.62, voussoir: stone === "brick" ? 0.12 : 0.42 };
    const FRONT = 1.3, topY = g.walk + 3.2, base = g.floor - 3.8;
    const front = line(gx(left, 0), gx(right, 0)), L = front.length, end = p.towers[g.towers[0]].radius - 0.7, inset = end + 0.35;
    const slots: Opening[] = [-1, 1].map((s) => ({ head: "flat", u: L / 2 + s * (g.width / 2 + 0.33), sill: g.floor + g.height + 0.8, width: 0.24, height: 0.9, ring: 0.26 }));
    const w = lay("gate-front", group, { frame: front, outline: [[end, base], [L - end, base], [L - end, topY], [end, topY]], thickness: FRONT, facing: FRONT / 2, core: 0, openings: [{ ...passage, u: L / 2 }, ...slots, window(L / 2, g.walk + 0.95, 0.8, 1.5)], levels: [g.walk] }, { ground: () => base + 0.3, hidden: (u, v) => v < g.floor - 3.3 });
    const reach = 0.5, crown = line(gx(left, reach), gx(right, reach));
    corbels(group, w, end + 1.1, L - end - 1.1, topY - 0.25, reach, 0.8);
    const crest = lay("gate-crest", group, { frame: crown, outline: [[inset, topY - 0.32], [L - inset, topY - 0.32], ...battlement(style, inset, L - inset, topY + 0.1).reverse()], thickness: PARAPET }, { carried: (u) => w.standing(0, u, topY - 0.8) });
    copings(group, crest, inset, L - inset, topY + 0.1);
    // The passage: two walls and a barrel between them, under the terrace.
    const sideTop = g.walk - 0.1;
    for (const s of [-1, 1]) {
      const a = gx(s * g.side, s > 0 ? -FRONT + 0.1 : -g.depth), b = gx(s * g.side, s > 0 ? -g.depth : -FRONT + 0.1), frame = line(a, b), M = frame.length;
      // A notch leaves room for the grille and its chains. The outer leaf rises into a parapet beside the terrace.
      const notch = 0.82, ledge = g.floor + g.height + 0.35, bottom = g.floor - 0.9, crest = battlement(style, s > 0 ? 1.95 : 0.1, s > 0 ? M - 0.1 : M - 1.95, g.walk);
      const room: Point[] = s > 0 ? [[0, bottom], [M, bottom], [M, sideTop], [notch, sideTop], [notch, ledge], [0, ledge]] : [[0, bottom], [M, bottom], [M, ledge], [M - notch, ledge], [M - notch, sideTop], [0, sideTop]];
      const face: Point[] = s > 0 ? [[0, bottom], [M, bottom], [M, sideTop], [M - 0.1, sideTop], ...[...crest].reverse(), [1.95, sideTop], [notch, sideTop], [notch, ledge], [0, ledge]] : [[0, bottom], [M, bottom], [M, ledge], [M - notch, ledge], [M - notch, sideTop], [M - 1.95, sideTop], ...[...crest].reverse(), [0.1, sideTop], [0, sideTop]];
      const flank = lay(`gate-side-${s}`, group, { frame, outline: face, behind: room, thickness: g.side - g.width / 2 - 0.22, facing: PARAPET, core: 1, levels: [g.walk] }, { hidden: (_, v) => v < g.floor - 0.4 });
      copings(group, flank, s > 0 ? 1.95 : 0.1, s > 0 ? M - 0.1 : M - 1.95, g.walk);
    }
    const rear = line(gx(g.side, -g.depth), gx(-g.side, -g.depth)), back = lay("gate-rear", group, { frame: rear, outline: [[0, g.floor - 0.9], [g.side * 2, g.floor - 0.9], ...battlement(style, 0, g.side * 2, g.walk).reverse()], behind: [[0, g.floor - 0.9], [g.side * 2, g.floor - 0.9], [g.side * 2, sideTop], [0, sideTop]], thickness: 1, facing: PARAPET, core: 0, quoins: [1, -1], openings: [{ ...passage, u: g.side, height: g.height + 0.33, width: g.width + 0.2 }], levels: [g.walk] }, { hidden: (_, v) => v < g.floor - 0.4 });
    copings(group, back, 0, g.side * 2, g.walk);
    stringCourse(group, back, 0, g.side * 2, g.walk);
    // The sill: the bridge comes down against it, and the bank of the ditch falls away behind its face.
    for (const [from, to] of [[-1.5, -0.42], [-0.42, 0.55], [0.55, 1.5]] as const) {
      const pick = r(), a = gx(from, 0), b = gx(to, 0), m = placeOn(line(a, b), (to - from) / 2, g.floor - 0.235, -0.24);
      timber(group, on(gx(0, -0.2), g.floor), () => true, (c) => block(c, m, [to - from - 0.006, 0.5, 0.76], 0.02, stoneSkin(stone, "flag", 0, pick), (q) => weather(q, 0, pick)));
    }
    // Barrel vault, laid as a sheet bent over the passage.
    const wide = g.width + 0.42, rise = style.arch === "pointed" ? wide * 0.62 : wide / 2, spring = g.floor + g.height + 0.12 - rise, arcLength = style.arch === "pointed" ? wide * 1.3 : Math.PI * (wide / 2);
    const vaultFrame: Frame = {
      length: arcLength, closed: false, spread: () => 1,
      at(u, v, d, out = new THREE.Vector3()) {
        // Seen from below: d points down into the passage.
        const a = Math.PI - (u / arcLength) * Math.PI, k = style.arch === "pointed" ? 1 - 0.12 * Math.sin(2 * a) ** 2 : 1, x = Math.cos(a) * (wide / 2) * k, y = Math.sin(a) * rise * k, l = Math.hypot(x / (wide / 2) ** 2, y / rise ** 2), nx = -(x / (wide / 2) ** 2) / l, ny = -(y / rise ** 2) / l;
        const [X, Z] = gx(-(x + nx * d), -FRONT - 0.75 - v);
        return out.set(X, spring + y + ny * d, Z);
      },
    };
    lay("gate-vault", group, { frame: vaultFrame, outline: [[0, 0], [arcLength, 0], [arcLength, g.depth - FRONT - 1.75], [0, g.depth - FRONT - 1.75]], thickness: 0.3, bond: stone === "brick" ? bonds.brick : bonds.ashlar }, { back: false, carried: () => true, ground: () => Infinity });
    // Terrace over it, with the winch loft against the front wall.
    const terrace = floorFrame(gx(g.side, -g.depth), gx(-g.side, -g.depth), () => g.walk);
    paving("gate-terrace", group, terrace, [[0, PARAPET], [g.side * 2, PARAPET], [g.side * 2, g.depth - FRONT - 0.68], [0, g.depth - FRONT - 0.68]], () => ruin < 0.5 || back.standing(1, g.side, g.walk - 0.5));
    for (const s of [-1, 1]) paving(`gate-terrace-${s}`, group, terrace, s < 0 ? [[0, g.depth - FRONT - 0.68], [g.side - g.width / 2 - 0.52, g.depth - FRONT - 0.68], [g.side - g.width / 2 - 0.52, g.depth - FRONT], [0, g.depth - FRONT]] : [[g.side + g.width / 2 + 0.52, g.depth - FRONT - 0.68], [g.side * 2, g.depth - FRONT - 0.68], [g.side * 2, g.depth - FRONT], [g.side + g.width / 2 + 0.52, g.depth - FRONT]], () => ruin < 0.5);
    if (ruin === 0) timber(group, on(gx(0, -3), g.walk), () => true, (b) => {
      const low = g.walk + 2.55, high = g.walk + 3.15, back2 = -g.depth + 1.0, at = (s: number, d: number, y: number) => on(gx(s, d), y), wideL = g.side - 0.35;
      for (const s of [-1, 1]) {
        beam(b, at(s * wideL, back2, g.walk), at(s * wideL, back2, low), [0.22, 0.22], 0.2, "beam", times(white, 0.85), V(1, 0, 0));
        beam(b, at(s * wideL, back2, low - 0.7), at(s * (wideL - 0.7), back2, low - 0.05), [0.14, 0.14], 0.5);
        beam(b, at(s * wideL, back2, low - 0.1), at(s * wideL, -FRONT, high - 0.1), [0.18, 0.18], 0.7);
      }
      beam(b, at(-wideL - 0.3, back2, low), at(wideL + 0.3, back2, low), [0.24, 0.22], 0.4);
      cover(b, plane(at(wideL + 0.5, back2 - 0.55, low - 0.02), at(-wideL - 0.5, back2 - 0.55, low - 0.02), at(-wideL - 0.5, -FRONT, high + 0.12), at(wideL + 0.5, -FRONT, high + 0.12)), style.roof.cover, { age, seed: `${options.seed}/loft`, weather });
    });
    // The far bank of the ditch, faced with masonry, and the kerbs of the causeway.
    const bank = line(gx(2.7, g.bridge + 0.1), gx(-2.7, g.bridge + 0.1));
    lay("abutment", group, { frame: bank, outline: [[0, g.floor - 3.9], [5.4, g.floor - 3.9], [5.4, g.floor - 0.02], [0, g.floor - 0.02]], thickness: 0.9, facing: 0.45, core: 0, quoins: [1, -1] }, { hidden: (_, v) => v < g.floor - 3.4 });
    for (const s of [-1, 1]) for (let i = 0; i < 5; i++) trimmed(group, line(gx(-5, 0), gx(5, 0)), 5 + s * 2.45, g.floor + 0.2, g.bridge + 0.6 + i * 0.93, [0.42, 0.5, 0.9], 0.05, "trim");
  }

  // ================================================================ stairs
  for (const s of p.stairs) {
    const c = p.curtains[s.curtain], frame = line(c.a, c.b), w = curtainWalls[c.id];
    stairFace(s, c, frame, w, frame.length);
  }
  function stairFace(s: Stair, c: Curtain, frame: Frame, w: Wall, L: number) {
    const group = `stair-${c.id}`, way = Math.sign(s.head - s.foot), tread = Math.abs(s.head - s.foot) / s.steps, riser = (s.high - s.low) / s.steps, land = 1.5, low = s.low - 0.8;
    const face = line(along(c.b, c.a, 0, WALL + s.width), along(c.b, c.a, L, WALL + s.width)), U = (u: number) => L - u;
    const foot = U(s.foot), head = U(s.head), end = U(s.head + way * land), edge = U(s.foot + way * tread * 0.9);
    const outline: Point[] = foot < head ? [[foot, low], [end, low], [end, s.high - 0.13], [head, s.high - 0.13], [edge, s.low + riser * 0.4], [foot, s.low]] : [[end, low], [foot, low], [foot, s.low], [edge, s.low + riser * 0.4], [head, s.high - 0.13], [end, s.high - 0.13]];
    const side = lay(group, group, { frame: face, outline, thickness: 0.42, quoins: foot < head ? [0, 1] : [1, 0] }, { ground: () => low + 0.7, hidden: (_, v) => v < s.low - 0.45, back: false });
    // The end under the landing.
    const e = s.head + way * land, a = along(c.a, c.b, e, -WALL + 0.05), b = along(c.a, c.b, e, -WALL - s.width), endFace = way > 0 ? line(b, a) : line(a, b);
    const check = endFace.at(0.5, 0, 1), inward = along(c.a, c.b, e + way, -WALL - 0.5), good = Math.hypot(check.x - inward[0], check.z - inward[1]) < 1.6 ? endFace : way > 0 ? line(a, b) : line(b, a);
    lay(`${group}-end`, group, { frame: good, outline: [[0, low], [s.width + 0.05, low], [s.width + 0.05, s.high - 0.13], [0, s.high - 0.13]], thickness: 0.4, quoins: [1, 1] }, { ground: () => low + 0.7, hidden: (_, v) => v < s.low - 0.9, back: false });
    const holds = (u: number, y: number) => () => ruin === 0 || side.standing(0, U(u), Math.max(low + 0.2, y - 0.5)) && w.standing(2, u, Math.max(w.sheets[2].v0 + 0.3, y - 0.6));
    for (let i = 0; i < s.steps; i++) {
      const u = s.foot + way * (i + 0.5) * tread, y = s.low + (i + 1) * riser, pick = r(), m = placeOn(frame, u, y - riser / 2 - 0.05, -WALL - s.width / 2 + 0.02);
      timber(group, frame.at(u, y, -WALL - 0.6), holds(u, y), (batch) => block(batch, m, [tread + 0.05, riser + 0.1, s.width + 0.08], 0.022, stoneSkin(stone, "flag", 0, pick), (q, up) => times(weather(q, 0, pick), up > 0.5 ? 0.95 : 0.8)));
    }
    // Three flags make the landing.
    for (const [k, [from, share]] of ([[0, 0.38], [0.38, 0.33], [0.71, 0.29]] as const).entries()) {
      const pick = r(), m = placeOn(frame, s.head + way * land * (from + share / 2), s.high - 0.06 - k * 0.002, -WALL - s.width / 2 + 0.02);
      timber(group, frame.at(s.head, s.high, -WALL - 0.6), holds(s.head + way * land * from, s.high), (batch) => block(batch, m, [land * share - 0.006, 0.12, s.width + 0.08], 0.022, stoneSkin(stone, "flag", 0, pick), (q) => weather(q, 0, pick)));
    }
  }

  // ================================================================ keep and halls
  function house(name: string, rect: Rect, base: number, eave: number, kind: "keep" | "hall", rise: number) {
    const [hx, hz] = rect.half, corners = [[hx, -hz], [hx, hz], [-hx, hz], [-hx, -hz]].map(([x, z]) => spot(rect, x, z)), thick = kind === "keep" ? 1.5 : 0.7;
    const gabled = kind === "hall" ? stone !== "south" : stone === "brick", lowG = base + 0.8, walls: Wall[] = [];
    const toGate = local(rect, g.centre[0], g.centre[1]);
    for (let k = 0; k < 4; k++) {
      const a = corners[(k + 1) % 4], b = corners[k], frame = line(a, b, kind === "keep" && style.batter[1] ? { height: style.batter[0], reach: style.batter[1], from: lowG, mitred: true } : undefined), L = frame.length;
      const nose: Point = [[1, 0], [0, 1], [-1, 0], [0, -1]][k] as Point, gable = gabled && k % 2 === 0, facing = nose[0] * toGate[0] + nose[1] * toGate[1] > 0 && Math.abs(nose[0] * toGate[0] + nose[1] * toGate[1]) > 1;
      const openings: Opening[] = [];
      const top = gabled ? eave : kind === "keep" ? eave - 0.1 : eave;
      if (kind === "keep" && !gabled) {
        const rows = [lowG + 5.2, lowG + 9.6, ...(eave - lowG > 18 ? [(lowG + 9.6 + eave - 3.6) / 2] : []), eave - 3.6];
        const entrance = facing && k % 2 === 1;
        rows.forEach((v, i) => { const n = L > 12 ? 3 : 2; for (let j = 0; j < n; j++) { const u = (L * (j + 0.5)) / n + (n === 2 ? (j ? -0.5 : 0.5) : 0); if (i || !entrance || Math.abs(u - L / 2) > 1.6) openings.push(i ? window(u, v, 0.9, 1.9) : slit(u, v)); } });
        if (entrance) openings.push({ ...door(L / 2, p.keep!.floor, 1.3, 2.6), ring: 0.42 });
      } else {
        const n = Math.max(1, Math.round((L - 2) / (kind === "keep" ? 2.9 : 3.2)));
        if (!gable) for (let j = 0; j < n; j++) {
          const u = 1 + ((L - 2) * (j + 0.5)) / n;
          if (kind === "keep") { openings.push(window(u, lowG + 2.3, 1.1, 2.6), window(u, lowG + 6.4, 0.9, 1.9)); }
          else if (j === n >> 1 && nose[1] < 0) openings.push(door(u, Math.max(lowG, ground(...along(a, b, u, 0.5))) + 0.05, 1.25, 2.5));
          else openings.push(window(u, eave - 2.3, 0.8, 1.6));
        }
        if (gable) {
          const m = L / 2;
          if (kind === "keep") {
            for (const o of [-2.3, 0, 2.3]) openings.push(window(m + o, lowG + 6.4, 0.95, 2.1));
            for (const o of [-1.6, 0, 1.6]) openings.push(window(m + o, eave + 0.7, 0.6, o ? 2.0 : 3.6));
            openings.push(door(m, Math.max(ground(...along(a, b, m, 0.6)), lowG) + 0.05, 1.5, 3));
          } else openings.push(window(m, eave + 0.2, 0.7, 1.5));
        }
      }
      const outline: Point[] = [[0, base], [L, base]];
      if (gable) {
        if (style.gableSteps) {
          const n = kind === "keep" ? 6 : 4, step = L / 2 / (n + 0.7), lift = (rise + 0.7) / (n + 0.4);
          for (let i = 0; i <= n; i++) { outline.push([L - i * step, top + lift * (i + 0.4)]); if (i < n) outline.push([L - (i + 1) * step, top + lift * (i + 0.4)]); }
          for (let i = n; i >= 0; i--) { outline.push([i * step, top + lift * (i + 0.4)]); if (i) outline.push([i * step, top + lift * (i - 0.6)]); }
          for (let i = 0; i <= n; i++) for (const m of i === n ? [L / 2] : [(i + 0.5) * step, L - (i + 0.5) * step]) trimmed(name, frame, m, top + lift * (i + 0.4) + 0.07, -0.3, [(i === n ? L - 2 * n * step : step) + 0.1, 0.15, 0.78], 0.03, "trim", (q) => { if (q.y > 0) q.z *= 0.6; }).stands = () => built.standing(0, m, top + lift * (i + 0.4) - 0.2);
        } else {
          outline.push([L, top], [L / 2, top + rise + 0.15], [0, top]);
          const slope = Math.hypot(L / 2, rise), n = Math.round(slope / 0.8);
          for (const s of [-1, 1]) for (let i = 0; i < n; i++) { const t = (i + 0.5) / n, u = L / 2 + s * (L / 2) * (1 - t), v = top + rise * t + 0.14, spin = -s * Math.atan2(rise, L / 2); const pick = r(); pending.push({ group: name, near: frame.at(u, v, 0), stands: () => built.standing(0, u, v - 0.4), draw: (batch) => block(batch, placeOn(frame, u, v, -0.3).multiply(new THREE.Matrix4().makeRotationZ(spin)), [slope / n - 0.01, 0.16, 0.8], 0.03, stoneSkin(stone, "trim", age * 0.8, pick), (q, up) => weather(q, up, pick)) }); }
        }
      } else outline.push([L, top], [0, top]);
      const built: Wall = lay(`${name}-${k}`, name, { frame, outline, behind: [[thick, base], [L - thick, base], [L - thick, top - 0.02], [thick, top - 0.02]], thickness: thick, facing: thick > 1 ? 0.5 : thick, core: thick > 1 ? 1 : 0, quoins: k % 2 ? [1, -1] : [-1, 1], openings, plinth: plinthAt(lowG) }, { ground: earth(frame), hidden: underground(frame, thick) });
      walls.push(built);
      for (const o of openings) if (o.width > 0.4) { if (o.height >= 2.2 && o.width >= 1.05 && o.sill < lowG + 5) (o.sill < lowG + 1.5 || (kind === "keep" && !gabled) ? leafDoor : glaze)(name, built, o, -0.34); else glaze(name, built, o, -0.36); }
      if (!gabled && kind === "keep") {
        stringCourse(name, built, 0, L, lowG + 4.4);
        stringCourse(name, built, 0, L, lowG + 8.9);
        corbels(name, built, 0.15, L - 0.15, eave - 0.35, 0.42, 0.95);
        const X = (b[0] - a[0]) / L, Z = (b[1] - a[1]) / L, reach = 0.42, o: Point = [-Z * reach, X * reach];
        const crown = line([a[0] + o[0] - X * reach, a[1] + o[1] - Z * reach], [b[0] + o[0] + X * reach, b[1] + o[1] + Z * reach]);
        parapet(`${name}-crown-${k}`, name, built, crown, eave, [0, crown.length], k % 2 ? [1, -1] : [-1, 1]);
        // Clasping buttresses on the corners and a pilaster between.
        if (stone === "north") for (const u of [0.55, L - 0.55, ...(L > 12 ? [L / 3, (L * 2) / 3] : [])]) {
          let v = base + 0.4, i = 0;
          while (v < eave - 1.2) { const h = 0.4 + r() * 0.08; if (!openings.some((q) => Math.abs(q.u - u) < q.width / 2 + 0.75 && v + h > q.sill - 0.2 && v < q.sill + q.height + 0.4)) trimmed(name, frame, u, v + h / 2, 0.08, [i % 2 ? 1.1 : 0.98, h - 0.01, 0.42], 0.025, i % 3 ? "cut" : "trim").stands = sound(built, u, v + 0.2); v += h; i++; }
        }
      }
    }
    const at = (x: number, z: number, y: number) => on(spot(rect, x, z), y), d = { age, seed: `${options.seed}/${name}`, weather };
    if (gabled) {
      const e = hz + 0.4, q = hx - 0.42, drop = (0.4 * rise) / hz;
      timber(name, at(0, 0, eave), () => ruin === 0, (b) => saddleRoof(b, [at(-q, e, eave - drop + 0.12), at(q, e, eave - drop + 0.12), at(q, -e, eave - drop + 0.12), at(-q, -e, eave - drop + 0.12)], rise + drop, style.roof.cover, d));
    } else if (kind === "hall") {
      timber(name, at(0, 0, eave), () => ruin === 0, (b) => hipRoof(b, [[-hx - 0.45, hz + 0.45], [hx + 0.45, hz + 0.45], [hx + 0.45, -hz - 0.45], [-hx - 0.45, -hz - 0.45]].map(([x, z]) => at(x, z, eave - 0.05)), rise, style.roof.cover, d));
    } else {
      const iX = hx - 1.3, iZ = hz - 1.3;
      planks(name, () => [-hz + thick - 0.1, hz - thick + 0.1], hx - thick + 0.1, (x, z) => at(x, z, eave), () => ruin === 0);
      if (stone === "north") timber(name, at(0, 0, eave), () => ruin === 0, (b) => {
        for (const [a, c, m, n] of [[-iX, iZ, iX, iZ], [iX, iZ, iX, -iZ], [iX, -iZ, -iX, -iZ], [-iX, -iZ, -iX, iZ]]) b.face("works", [at(a, c, eave), at(m, n, eave), at(m, n, eave + 0.7), at(a, c, eave + 0.7)], [[0, 0], [1, 0], [1, 0.1], [0, 0.1]].map(([s, t]) => uvIn(cell(atlases.works, "lead", 0), s, t)), [0.7, 0.7, 0.7]);
        hipRoof(b, [[-iX - 0.2, iZ + 0.2], [iX + 0.2, iZ + 0.2], [iX + 0.2, -iZ - 0.2], [-iX - 0.2, -iZ - 0.2]].map(([x, z]) => at(x, z, eave + 0.65)), iZ * 1.7, "slate", d);
      });
      flag(name, at(stone === "north" ? hx - 1.1 : 0, stone === "north" ? hz - 1.1 : 0, eave), 6.5, 3.2, () => ruin === 0);
    }
    for (let floorAt = lowG + 4.2; floorAt < eave - 2.5; floorAt += 4.4) planks(name, () => [-hz + thick - 0.1, hz - thick + 0.1], hx - thick + 0.1, (x, z) => at(x, z, floorAt), () => ruin < 0.3 && kind === "keep");
    return walls;
  }
  if (p.keep) {
    const k = p.keep, lowG = k.base + 0.8;
    const walls = house("keep", k, k.base, lowG + k.height, "keep", k.half[1] * style.roof.pitch);
    // The first floor is the entrance. A stair in the open climbs to it.
    if (stone !== "brick") {
      const toGate = local(k, g.centre[0], g.centre[1]), index = toGate[1] > 0 ? 1 : 3, w = walls[index], L = w.frame.length, sill = k.floor, tread = 0.29;
      const u1 = L / 2 - 0.85, wide = 1.35, off = 0.62, outer = line(...ends(w.frame, L), style.batter[1] ? { height: style.batter[0], reach: style.batter[1], from: lowG } : undefined);
      let low = sill - 3, steps = 15, u0 = u1;
      for (let i = 0; i < 6; i++) { steps = Math.max(2, Math.ceil((sill - low) / 0.2)); u0 = u1 - steps * tread; const q = outer.at(u0 - 0.5, 0, off + wide / 2 - 0.2); low = ground(q.x, q.z); }
      const run = steps * tread;
      const face = line((() => { const q = outer.at(u0, 0, off + wide); return [q.x, q.z] as Point; })(), (() => { const q = outer.at(L / 2 + 1.0, 0, off + wide); return [q.x, q.z] as Point; })()), M = face.length;
      const side = lay("keep-stair", "keep", { frame: face, outline: [[0, low - 0.8], [M, low - 0.8], [M, sill - 0.13], [run, sill - 0.13], [0.3, low + 0.1], [0, low]], thickness: wide + off - 0.1, facing: 0.42, core: 1, quoins: [0, 1] }, { ground: () => low, hidden: (_, v) => v < low - 0.45 });
      for (let i = 0; i < steps; i++) { const u = u0 + (i + 0.5) * tread, y = low + ((i + 1) * (sill - low)) / steps, pick = r(), m = placeOn(line(...ends(outer, L)), u, y - 0.15, off + wide / 2 - 0.3); timber("keep", outer.at(u, y, 0.5), () => side.standing(0, u - u0, Math.max(low, y - 0.5)), (b) => block(b, m, [tread + 0.05, 0.3, wide + 0.7], 0.022, stoneSkin(stone, "flag", 0, pick), (q, up) => times(weather(q, 0, pick), up > 0.5 ? 0.95 : 0.8))); }
      const m = placeOn(line(...ends(outer, L)), (u1 + L / 2 + 1.0) / 2, sill - 0.06, off + wide / 2 - 0.3);
      timber("keep", outer.at(L / 2, sill, 0.5), () => side.standing(0, M - 0.8, sill - 0.6), (b) => block(b, m, [L / 2 + 1.05 - u1, 0.12, wide + 0.75], 0.025, stoneSkin(stone, "flag", 0, 0.7), (q) => weather(q, 0, 0.5)));
      keepStair = { foot: outer.at(u0 - 0.5, low, off + wide / 2 - 0.2), head: outer.at(u1 + 0.3, sill, off + wide / 2 - 0.2), door: outer.at(L / 2, sill, 0.4), low, high: sill, steps };
    }
  }
  function ends(f: Frame, L: number): [Point, Point] { const a = f.at(0, 100, 0), b = f.at(L, 100, 0); return [[a.x, a.z], [b.x, b.z]]; }
  var keepStair: { foot: THREE.Vector3; head: THREE.Vector3; door: THREE.Vector3; low: number; high: number; steps: number } | undefined;
  p.halls.forEach((h, i) => house(`hall-${i}`, h, h.base, h.height, "hall", h.ridge));

  // ================================================================ time
  let fallen = 0, total = 0, pile: Heap | undefined;
  const wreck: { at: THREE.Vector3; size: [number, number, number] }[] = [];
  for (const part of parts) for (const s of part.wall.stones) if (!part.plain) total += part.wall.volume(s);
  if (ruin > 0) {
    const deposits: { x: number; z: number; volume: number }[] = [], rr = random(`${options.seed}/ruin`), breach = p.curtains[rr.int(0, p.curtains.length - 1)];
    // Lower parts first, so that parapets know what is left under them.
    for (const part of [...parts].sort((a, b) => Number(!!a.carried) - Number(!!b.carried))) {
      if (part.plain) continue;
      const w = part.wall, s = part.structure = analyse(w, part.ground), mood = part.group.startsWith("keep") ? 0.6 : part.group.startsWith("tower") ? 0.72 : part.group.startsWith("gate") ? 0.45 : part.group.startsWith("stair") ? 0.35 : 0.8;
      const lost = weathered(w, ruin * mood * rr.range(0.75, 1.15), `${options.seed}/${part.name}`, part.ground);
      if (part.group === `curtain-${breach.id}`) lost.push(...struck(w, { u: (breach.u0 + breach.u1) / 2, v: part.ground(0) + 2, radius: [3.4 * ruin, 5 * ruin], depth: 1.3 }, options.seed));
      if (part.carried) for (const x of w.stones) if (s.grounded[x.id] && !part.carried((x.u0 + x.u1) / 2)) lost.push(x.id);
      for (const f of collapse(s, lost)) {
        const x = w.stones[f.id], leaf = w.leaves[x.layer], [u, v] = centre(x.poly), volume = w.volume(x);
        fallen += volume;
        if (!only(part.group)) continue;
        // Outer leaves fall outwards, inner ones into the court. Time and people carry off about half.
        if (rr() < 0.52) continue;
        const high = Math.max(0.3, v - part.ground(u)), outwards = x.layer === 0 ? 1 : x.layer === w.leaves.length - 1 ? -1 : rr() < 0.5 ? 1 : -1;
        const q = w.frame.at(u + rr.range(-0.6, 0.6), 0, (outwards > 0 ? 0.6 : leaf.back - 0.6) + outwards * rr() * (0.8 + high * 0.28));
        deposits.push({ x: q.x, z: q.z, volume });
        if (rr() < 0.28 && x.kind !== "core") wreck.push({ at: q, size: [Math.min(1, x.u1 - x.u0), Math.min(0.6, x.v1 - x.v0), Math.min(0.5, leaf.front - leaf.back)] });
      }
    }
    for (const f of floors) for (const s of f.wall.stones) { const [u, v] = centre(s.poly); if (!f.carried(u, v)) f.wall.gone[s.id] = 1; }
    const xs = p.outline.map((q) => q[0]), zs = p.outline.map((q) => q[1]);
    pile = heap({ x0: Math.min(...xs) - 12, x1: Math.max(...xs) + 12, z0: Math.min(...zs) - 12, z1: Math.max(...zs) + 12 }, 0.5, ground, deposits, { slope: 0.55 });
  }

  // ================================================================ dress and collect
  const { section } = options;
  if (section) for (const { wall: w, name } of parts) for (const x of w.stones) { const [u, v] = centre(x.poly), leaf = w.leaves[x.layer], q = w.frame.at(u, v, (leaf.front + leaf.back) / 2); if (section(q.x, q.z, name)) w.gone[x.id] = 1; }
  for (const part of parts) if (only(part.group)) dressWall(of(part.group), part.wall, { ...dress(part), ...(part.plain ? { hidden: undefined, back: false } : {}), ...(section && part.name === "gate-vault" ? { back: true } : {}) });
  for (const q of pending) if (only(q.group) && !section?.(q.near.x, q.near.z) && q.stands()) q.draw(of(q.group));
  if (pile) {
    const b = of("rubble"), grass: Tint = [0.55, 0.6, 0.4], tint = (q: THREE.Vector3, up: number): Tint => blend(weather(q, up, 0.5), grass, 0.35 * smooth(0.35, 0.7, noise3(q.x * 0.4, 0, q.z * 0.4, 9)));
    heapMesh(b, pile, stone, (q, up) => times(tint(q, up), 0.72), options.seed);
    if (detail > 0) debris(b, pile, stone, (q, up) => weather(q, up, 0.5), options.seed, { perMetre: 14, most: 4500, old: age * 0.8 });
    const rr = random(`${options.seed}/wreck`);
    wreck.forEach((x, i) => {
      if (pile!.rubble(x.at.x, x.at.z) < 0.02 && rr() < 0.4) return;
      const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rr.range(-0.6, 0.6), rr() * 7, rr.range(-0.6, 0.6))).setPosition(x.at.x, pile!.top(x.at.x, x.at.z) + x.size[1] * 0.12, x.at.z);
      lump(b, m, x.size.map((n) => n * rr.range(0.55, 1)) as [number, number, number], stone, i, (q, up) => weather(q, up, 0.5), age * 0.8);
    });
  }
  const object = new THREE.Group();
  object.name = `castle-${stone}`;
  for (const [name, b] of batches) object.add(b.build(finish, name));
  const flown = flags.filter((x) => only("flags") || only(x.group));
  if (flown.length) { const f = new THREE.Group(); f.name = "flags"; f.add(...flown.map((x) => x.mesh)); object.add(f); }
  return {
    object, plan: p, parts, pile, flags, fallen: total ? fallen / total : 0, volume: total,
    stones: parts.reduce((n, x) => n + x.wall.stones.length, 0),
    walkways: ruin > 0 ? [] : walkways(p, round, doors, keepStair),
    gate: { position: on(g.centre, g.floor), turn: Math.atan2(g.out[0], g.out[1]) },
  };
}

/** Wind on the pennons. Each point follows from the time alone. */
export function wave(flags: Castle["flags"], time: number) {
  flags.forEach(({ mesh, length }, k) => {
    const q = mesh.geometry.attributes.position as THREE.BufferAttribute, rest = mesh.userData.rest as Float32Array;
    for (let i = 0; i < q.count; i++) {
      const x = rest[i * 3], t = x / length, a = time * 5.2 - x * 3.4 + k * 1.7;
      q.setXYZ(i, x - t * t * 0.06 * length, rest[i * 3 + 1] - t * t * 0.1 * length + Math.sin(a * 0.7) * 0.02 * t, Math.sin(a) * 0.11 * length * t);
    }
    q.needsUpdate = true;
    mesh.geometry.computeVertexNormals();
  });
}
export { STAIR };

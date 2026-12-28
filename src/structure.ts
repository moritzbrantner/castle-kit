// What carries what. A stone stands while the bed under it holds its weight. Take stones away and everything that
// has lost its support comes down, in the order in which it lost it.
import { random } from "@moritzbrantner/asset-kit-core";
import { centre, CELL, type Stone, type Wall } from "./masonry.ts";

export type Support = { id: number; from: number; to: number };
export type Structure = {
  wall: Wall;
  /** The stones each one rests on, with the stretch of its bed they share, along the wall. */
  under: Support[][];
  /** The stones that rest on each one. */
  over: number[][];
  grounded: Uint8Array;
  /** Slivers wedged in beside an arch. They have no bed of their own and hold on to a neighbour. */
  keyed: Map<number, number[]>;
  arches: { layer: number; stones: number[] }[];
};

/** Stone in tonnes per cubic metre, mortar and rubble included. */
export const DENSITY = { north: 2.5, south: 2.2, brick: 1.8 };
/** A bed steeper than this lets its stone slide off: the friction angle of dressed stone. */
const FRICTION = Math.tan((33 * Math.PI) / 180);

/** `ground` is the height the earth reaches at a place along the wall. */
export function analyse(wall: Wall, ground: (u: number) => number = () => wall.sheets[0].v0): Structure {
  const { stones, sheets } = wall, count = stones.length;
  const under: Support[][] = Array.from({ length: count }, () => []), over: number[][] = Array.from({ length: count }, () => []);
  const grounded = new Uint8Array(count);
  for (const sheet of sheets) {
    const { ids, w, h, step } = sheet;
    for (let i = 0; i < w; i++) {
      const u = sheet.u0 + (i + 0.5) * step, earth = ground(u);
      let last = -1, gap = 0;
      for (let j = 0; j < h; j++) {
        const id = ids[j * w + i], v = sheet.v0 + j * CELL;
        if (id >= 0 && v <= earth + CELL) grounded[id] = 1;
        if (id >= 0 && j === 0) grounded[id] = 1;
        if (id >= 0 && last >= 0 && last !== id) {
          // On a closed wall a stone may lie across the seam. Measure from its own middle.
          let x = u;
          if (sheet.closed) { const m = (stones[id].u0 + stones[id].u1) / 2; x += Math.round((m - u) / sheet.closed) * sheet.closed; }
          const found = under[id].find((s) => s.id === last);
          if (found) { found.from = Math.min(found.from, x - step / 2); found.to = Math.max(found.to, x + step / 2); }
          else { under[id].push({ id: last, from: x - step / 2, to: x + step / 2 }); over[last].push(id); }
        }
        // Crooked beds leave slits that mortar fills. Only a real gap parts two stones.
        if (id >= 0) { last = id; gap = 0; } else if (++gap > 2) last = -1;
      }
    }
  }
  const arches = new Map<string, { layer: number; stones: number[] }>();
  for (const s of stones) if (s.arch !== undefined) {
    const key = `${s.layer}/${s.arch}`, group = arches.get(key) ?? { layer: s.layer, stones: [] };
    group.stones[s.place!] = s.id;
    arches.set(key, group);
  }
  const result: Structure = { wall, under, over, grounded, keyed: new Map(), arches: [...arches.values()].map((a) => ({ ...a, stones: a.stones.filter((id) => id !== undefined) })) };
  const loose = new Set(stones.filter((x) => !wall.gone[x.id] && !holds(result, x.id)).map((x) => x.id));
  for (const id of loose) {
    const x = stones[id], sheet = sheets[x.layer], near = new Set<number>(), v = (x.v0 + x.v1) / 2;
    for (const u of [x.u0 - CELL, x.u1 + CELL]) near.add(sheet.at(u, v));
    for (const u of [x.u0, (x.u0 + x.u1) / 2, x.u1]) near.add(sheet.at(u, x.v0 - CELL)).add(sheet.at(u, x.v1 + CELL));
    const friends = [...near].filter((n) => n >= 0 && n !== id && !loose.has(n));
    result.keyed.set(id, friends);
    for (const n of friends) over[n].push(id);
  }
  return result;
}

/** Would this stone stay where it is, given what still stands? */
export function holds(s: Structure, id: number, ringStands?: (arch: number) => boolean): boolean {
  const { wall, under, grounded } = s, { gone } = wall, stone = wall.stones[id];
  if (gone[id]) return false;
  if (grounded[id] || s.keyed.get(id)?.some((n) => !gone[n])) return true;
  if (stone.arch !== undefined && stone.kind !== "lintel") {
    const index = s.arches.findIndex((a) => a.stones.includes(id)), place = s.arches[index].stones.indexOf(id);
    return ringStands ? ringStands(index) || leans(s, index, place) : ring(s, index) || leans(s, index, place);
  }
  let from = Infinity, to = -Infinity, bed = 0;
  for (const b of under[id]) if (!gone[b.id]) { from = Math.min(from, b.from); to = Math.max(to, b.to); bed += b.to - b.from; }
  // Mortar lets a stone reach a little beyond its balance.
  const width = stone.u1 - stone.u0, [middle] = centre(stone.poly), reach = width * 0.06;
  return bed >= width * 0.22 && from <= middle + reach && to >= middle - reach;
}
/** An arch stands as a whole: every wedge in place and both ends on something. */
function ring(s: Structure, index: number) {
  const { stones } = s.arches[index], { gone } = s.wall;
  return stones.every((id) => !gone[id]) && [stones[0], stones.at(-1)!].every((id) => s.grounded[id] || s.under[id].some((b) => !gone[b.id]));
}
/** Without its neighbours a wedge stays only near the springing, where its bed is still flat enough. */
function leans(s: Structure, index: number, place: number): boolean {
  const { stones } = s.arches[index], { gone } = s.wall, n = stones.length, left = place < n / 2;
  const first = left ? 0 : n - 1;
  if (!s.grounded[stones[first]] && !s.under[stones[first]].some((b) => !gone[b.id])) return false;
  for (let i = first; i !== place + (left ? 1 : -1); i += left ? 1 : -1) if (gone[stones[i]]) return false;
  // The bed of a wedge is the edge it shares with the one before.
  const [a, b, c, d] = s.wall.stones[stones[place]].poly.length === 4 ? s.wall.stones[stones[place]].poly : [];
  if (!a) return false;
  const e = left ? [d, a] : [b, c], du = Math.abs(e[0][0] - e[1][0]), dv = Math.abs(e[0][1] - e[1][1]);
  return dv <= du * FRICTION;
}

/** Stones with no path of standing stones to the ground. */
export function adrift(s: Structure): number[] {
  const { wall: { stones, gone }, under, over, grounded, keyed, arches } = s, held = new Uint8Array(stones.length), queue: number[] = [];
  const reach = (id: number) => { if (!gone[id] && !held[id]) { held[id] = 1; queue.push(id); } };
  const archOf = new Map<number, number[]>();
  for (const a of arches) for (const id of a.stones) archOf.set(id, a.stones);
  stones.forEach((x) => { if (grounded[x.id]) reach(x.id); });
  for (let k = 0; k < queue.length; k++) {
    const id = queue[k];
    over[id].forEach(reach);
    for (const b of under[id]) reach(b.id);
    keyed.get(id)?.forEach(reach);
    archOf.get(id)?.forEach(reach);
  }
  return stones.filter((x) => !gone[x.id] && !held[x.id]).map((x) => x.id);
}

export type Fall = { id: number; /** 0 for what was struck, then one more for each round of support lost. */ wave: number };

/** Take away the given stones and let the rest settle. Returns everything that came down, in order. */
export function collapse(s: Structure, struck: Iterable<number>): Fall[] {
  const { wall, over, arches } = s, { gone } = wall, falls: Fall[] = [];
  const archOf = new Map<number, number>();
  arches.forEach((a, i) => a.stones.forEach((id) => archOf.set(id, i)));
  let front: number[] = [];
  for (const id of struck) if (!gone[id]) { gone[id] = 1; falls.push({ id, wave: 0 }); front.push(id); }
  for (let wave = 1; front.length; wave++) {
    const ask = new Set<number>();
    for (const id of front) {
      for (const up of over[id]) {
        ask.add(up);
        const a = archOf.get(up);
        if (a !== undefined) for (const x of arches[a].stones) ask.add(x);
      }
      const a = archOf.get(id);
      if (a !== undefined) for (const x of arches[a].stones) ask.add(x);
    }
    // Judge a whole round at once, so that the result does not depend on the order of asking.
    const stands = new Map<number, boolean>();
    const lost = [...ask].filter((id) => !gone[id] && !holds(s, id, (i) => { let v = stands.get(i); if (v === undefined) stands.set(i, v = ring(s, i)); return v; })).sort((a, b) => a - b);
    // Stones that hold only one another, with nothing left between them and the ground, come down together.
    if (!lost.length) lost.push(...adrift(s));
    for (const id of lost) { gone[id] = 1; falls.push({ id, wave }); }
    front = lost;
  }
  return falls;
}

export type Strike = { u: number; v: number; /** Half width and half height of the hole on the face. */ radius: [number, number]; /** Share of the wall's depth it goes through, from the front. */ depth: number; rough?: number };
/** The stones a shot or a ram breaks out: a ragged bowl that narrows with depth. */
export function struck(wall: Wall, hit: Strike, seed: number | string): number[] {
  const r = random(`${seed}/strike`), { length, closed } = wall.frame, thick = -wall.leaves.at(-1)!.back;
  return wall.stones.filter((s) => {
    const [cu, cv] = centre(s.poly), jag = 1 + (r() - 0.5) * (hit.rough ?? 0.5), leaf = wall.leaves[s.layer], deep = -(leaf.front + leaf.back) / 2 / thick;
    let du = cu - hit.u;
    if (closed) du -= Math.round(du / length) * length;
    const shrink = hit.depth >= 1 ? 1 - deep * 0.35 : 1 - deep / Math.max(0.05, hit.depth);
    return shrink > 0 && Math.hypot(du / hit.radius[0], (cv - hit.v) / hit.radius[1]) < shrink * jag;
  }).map((s) => s.id);
}

/**
 * Centuries: frost and rain take the top, people take the dressed stone they can reach.
 * `decay` runs from 0 to 1. The heart outlasts its facing, as it does in real ruins.
 */
export function weathered(wall: Wall, decay: number, seed: number | string, ground: (u: number) => number = () => wall.sheets[0].v0): number[] {
  if (decay <= 0) return [];
  const r = random(`${seed}/decay`), high = Math.max(...wall.stones.map((s) => s.v1)), { length, closed } = wall.frame;
  const waves = Array.from({ length: 6 }, (_, i) => ({ f: closed ? (i + 1) * ((Math.PI * 2) / length) : 0.16 * 1.75 ** i, a: 0.62 ** i, p: r() * 7 }));
  const sum = waves.reduce((n, w) => n + w.a, 0);
  const field = (u: number, shift: number) => waves.reduce((n, w) => n + Math.sin(u * w.f + w.p + shift) * w.a, 0) / sum;
  const facing = wall.leaves.length > 2;
  return wall.stones.filter((s) => {
    const [u, v] = centre(s.poly), low = ground(u), tall = high - low;
    const heart = facing && s.layer > 0 && s.layer < wall.leaves.length - 1;
    const keep = 1 - decay * (0.46 + 0.62 * field(u, 0)) + (heart ? 0.05 : 0);
    if (v > low + tall * Math.max(0.06, keep) + (r() - 0.5) * 0.55) return true;
    // Robbed facing: patches that a person with a bar and a cart could reach.
    if (!facing || heart || decay < 0.35) return false;
    const reach = low + 2.3 + field(u, 4) * 1.2, patch = field(u * 1.3, 9 + s.layer) + (r() - 0.5) * 0.25;
    return v < reach && v > low + 0.25 && patch > 0.78 - decay * 0.5;
  }).map((s) => s.id);
}

/** Nothing stands that should not. Returns the stones that break the rule, for tests and tools. */
export const floating = (s: Structure) => s.wall.stones.filter((x) => !s.wall.gone[x.id] && !holds(s, x.id)).map((x) => x.id);

// ---------------------------------------------------------------- bodies for a physics engine
export type Body = {
  id: number; stones: number[]; layer: number;
  /** Bounds on the wall's sheet, and the box a game can use, in the wall's own frame. */
  u0: number; u1: number; v0: number; v1: number; front: number; back: number;
  volume: number; mass: number; grounded: boolean;
  /** Bodies it rests on, with the area of the bed between them in square metres. */
  rests: { body: number; area: number }[];
};
/**
 * Group standing stones into blocks of about `size` metres that a physics engine can carry. Blocks break along real
 * joints, and their supports follow from the stones' own beds.
 */
export function bodies(s: Structure, size: [number, number], density: number): Body[] {
  const { wall } = s, groups = new Map<string, number[]>(), rows = [size[1]];
  const v0 = wall.sheets[0].v0;
  for (const stone of wall.stones) {
    if (wall.gone[stone.id]) continue;
    const [u, v] = centre(stone.poly), row = Math.floor((v - v0) / rows[0]), shift = row % 2 ? size[0] / 2 : 0;
    // An arch falls wedge by wedge, so its stones stay bodies of their own.
    const key = stone.arch !== undefined ? `${stone.layer}/arch${stone.arch}/${stone.place}` : `${stone.layer}/${row}/${Math.floor((u + shift) / size[0])}`;
    groups.get(key)?.push(stone.id) ?? groups.set(key, [stone.id]);
  }
  const owner = new Map<number, number>(), out: Body[] = [];
  for (const ids of groups.values()) {
    const list = ids.map((i) => wall.stones[i]), leaf = wall.leaves[list[0].layer], id = out.length;
    ids.forEach((i) => owner.set(i, id));
    const volume = list.reduce((n, x) => n + wall.volume(x), 0);
    out.push({ id, stones: ids, layer: list[0].layer, u0: Math.min(...list.map((x) => x.u0)), u1: Math.max(...list.map((x) => x.u1)), v0: Math.min(...list.map((x) => x.v0)), v1: Math.max(...list.map((x) => x.v1)), front: leaf.front, back: leaf.back, volume, mass: volume * density * 1000, grounded: ids.some((i) => s.grounded[i]), rests: [] });
  }
  for (const body of out) {
    const beds = new Map<number, number>(), deep = body.front - body.back;
    for (const id of body.stones) for (const b of s.under[id]) {
      const other = owner.get(b.id);
      if (other !== undefined && other !== body.id) beds.set(other, (beds.get(other) ?? 0) + (b.to - b.from) * deep);
    }
    body.rests = [...beds].map(([to, area]) => ({ body: to, area })).sort((a, b) => a.body - b.body);
  }
  return out;
}
export type { Stone };

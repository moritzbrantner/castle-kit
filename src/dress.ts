// Turn laid stones into geometry: every stone a chipped, slightly crooked face with worn edges over a mortar bed,
// and wherever its neighbour is missing, the side that would then show.
import * as THREE from "three";
import { Batch, blend, times, type Tint, white } from "./batch.ts";
import type { Frame, Point } from "./frame.ts";
import { clear, contains, type Stone, type Wall } from "./masonry.ts";
import { atlases, cell, type Cell, type StoneName } from "./surface.ts";

export type Dress = {
  stone: StoneName;
  /** -1 the tiling wall texture for far away, 0 flat faces, 1 worn edges, 2 the sculpted relief as geometry. */
  detail: -1 | 0 | 1 | 2;
  /** 0 fresh from the chisel, 1 centuries old. */
  age: number;
  /** Colour an old wall takes on at a place: damp, moss, soot, streaks. */
  weather?(p: THREE.Vector3, up: number, tone: number): Tint;
  /** Arch stones alternate with the second colour. */
  striped?: boolean;
  /** Something else hides the wall here: earth, a floor, another wall. */
  hidden?(u: number, v: number, leaf: number): boolean;
  /** Draw the back of the last leaf. */
  back?: boolean;
};

const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), up = new THREE.Vector3(), out = new THREE.Vector3();
export const uvIn = ({ uv }: Cell, s: number, t: number): [number, number] => [uv[0] + (uv[2] - uv[0]) * s, uv[3] - (uv[3] - uv[1]) * t];

/** The best cell for a stone, and how to lay it on. */
function choose(stone: Stone, dress: Dress, wide: number, high: number): { cell: Cell; from: number; to: number } {
  const atlas = atlases.stone[dress.stone], old = stone.pick < dress.age;
  const pick = (stone.pick * 97.13) % 1, dressed = stone.kind !== "field" && stone.kind !== "core";
  if (stone.kind === "core") return { cell: cell(atlas, "core", 0), from: 0, to: 1 };
  if (stone.kind === "flag") return { cell: cell(atlas, "flag", pick), from: 0, to: 1 };
  if (stone.bond === 1 && dress.stone === "brick") return { cell: cell(atlas, old ? "squareAged" : "square", pick), from: 0, to: 1 };
  if (dressed && dress.striped && stone.kind !== "quoin" && (stone.place ?? 0) % 2) return { cell: cell(atlas, old ? "squareAged" : "square", pick), from: 0, to: 1 };
  if (dress.stone === "brick" && dressed) return { cell: cell(atlas, old ? "aged" : "face", pick), from: 0, to: 1 };
  if (dressed) return { cell: cell(atlas, old ? "trimAged" : "trim", pick), from: 0, to: 1 };
  // A short stone wears one end of a long one, so that the tool marks keep their size.
  const share = Math.min(1, Math.max(0.45, wide / high / 2)), end = share > 0.8 ? 0 : pick < 0.5 ? 0 : 1 - share;
  return { cell: cell(atlas, old ? "aged" : "face", (stone.pick * 31.7) % 1), from: end, to: share > 0.8 ? 1 : end + share };
}

function normalAt(frame: Frame, u: number, v: number, d: number, target: THREE.Vector3) {
  frame.at(u, v, d + 0.05, a);
  frame.at(u, v, d, b);
  return target.subVectors(a, b).normalize();
}

/** Move an outline inwards by the same distance everywhere. */
function inset(poly: readonly Point[], by: number): Point[] {
  return poly.map((p, i) => {
    const q = poly[(i + poly.length - 1) % poly.length], r = poly[(i + 1) % poly.length];
    const l0 = Math.hypot(p[0] - q[0], p[1] - q[1]) || 1, l1 = Math.hypot(r[0] - p[0], r[1] - p[1]) || 1;
    const n0: Point = [-(p[1] - q[1]) / l0, (p[0] - q[0]) / l0], n1: Point = [-(r[1] - p[1]) / l1, (r[0] - p[0]) / l1];
    const k = Math.min(3, 1 / Math.max(0.3, 1 + n0[0] * n1[0] + n0[1] * n1[1]));
    return [p[0] + (n0[0] + n1[0]) * by * k, p[1] + (n0[1] + n1[1]) * by * k];
  });
}

export function dressWall(batch: Batch, wall: Wall, dress: Dress) {
  const { frame, stones, gone, leaves } = wall, atlas = atlases.stone[dress.stone], brick = dress.stone === "brick";
  const holes = (wall.spec.openings ?? []).map((o) => clear(o, 0.02));
  const depth = dress.stone === "north" ? 0.024 : 0.012, bevel = dress.stone === "north" ? 0.03 : dress.stone === "south" ? 0.018 : 0.006;
  const weather = dress.weather ?? (() => white);
  const solid = (leaf: number, u: number, v: number) => wall.standing(leaf, u, v) || !!dress.hidden?.(u, v, leaf);
  const last = leaves.length - 1, footing = (s: Stone) => brick && s.bond === 1;
  // The tiling picture shows the plain stone of the wall. What has another colour keeps its own stones at every distance:
  // the fieldstone foot of a brick wall, and the paler corners, arches and merlons of a stone wall.
  const far = (s: Stone) => dress.detail < 0 && (brick ? s.kind !== "flag" && s.kind !== "core" && !footing(s) : s.kind === "field");

  // Far away, the stones of one bed that lie side by side become one face.
  const joins: [Stone[], Stone[]] | undefined = dress.detail < 0 ? [[], []] : undefined;
  for (const stone of stones) {
    if (gone[stone.id]) continue;
    const { poly, layer } = stone, { front, back } = leaves[layer];
    const mu = (stone.u0 + stone.u1) / 2, mv = (stone.v0 + stone.v1) / 2;
    if (dress.hidden?.(mu, mv, layer) && dress.hidden(stone.u0, stone.v1, layer) && dress.hidden(stone.u1, stone.v1, layer)) continue;
    const probes: Point[] = [[mu, mv], [stone.u0 * 0.8 + stone.u1 * 0.2, stone.v0 * 0.8 + stone.v1 * 0.2], [stone.u1 * 0.8 + stone.u0 * 0.2, stone.v1 * 0.8 + stone.v0 * 0.2]];
    const open = (leaf: number) => probes.some(([u, v]) => !solid(leaf, u, v));
    if (layer === 0 || open(layer - 1)) (joins && layer === 0 && far(stone) ? joins[0] : undefined)?.push(stone) ?? face(stone, front, 1);
    if (layer === last ? dress.back !== false : open(layer + 1)) (joins && layer === last && far(stone) ? joins[1] : undefined)?.push(stone) ?? face(stone, back, -1);

    // Sides that a neighbour does not cover.
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i], q = poly[(i + 1) % poly.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (l < 0.03) continue;
      const nu = (q[1] - p[1]) / l, nv = -(q[0] - p[0]) / l;
      let bare = false, jamb = false;
      for (const t of l > 0.5 ? [0.12, 0.37, 0.63, 0.88] : [0.25, 0.75]) {
        const u = p[0] + (q[0] - p[0]) * t + nu * 0.07, v = p[1] + (q[1] - p[1]) * t + nv * 0.07;
        if (!solid(layer, u, v)) { bare = true; jamb ||= holes.some((h) => contains(h, u, v)); }
      }
      if (bare) side(stone, p, q, front, back, jamb);
    }
  }

  joins?.forEach((list, k) => {
    const d = k ? leaves[last].back : leaves[0].front, way = k ? -1 : 1, longest = frame.closed ? 1.4 : 3.2, slack = dress.stone === "north" ? 0.09 : 0.03, near = (a: number, b: number) => Math.abs(a - b) < slack;
    const square = (x: Stone) => x.poly.length === 4 && x.poly.every(([u, v]) => (near(u, x.u0) || near(u, x.u1)) && (near(v, x.v0) || near(v, x.v1)));
    list.sort((a, b) => a.v0 - b.v0 || a.u0 - b.u0);
    const done = new Set<Stone>();
    list.forEach((first, i) => {
      if (done.has(first)) return;
      if (!square(first)) return face(first, d, way);
      let run = first, count = 1;
      for (let j = i + 1; j < list.length && list[j].v0 < first.v0 + slack; j++) {
        const x = list[j];
        if (done.has(x) || !near(x.v0, first.v0) || !near(x.v1, first.v1) || !near(x.u0, run.u1) || x.u1 - run.u0 > longest || x.bond !== first.bond || !square(x)) continue;
        run = { ...run, u1: x.u1 };
        count++;
        done.add(x);
      }
      face(count > 1 ? { ...run, tone: 0.5, poly: [[run.u0, run.v0], [run.u1, run.v0], [run.u1, run.v1], [run.u0, run.v1]] } : first, d, way);
    });
  });

  function face(stone: Stone, d: number, way: 1 | -1) {
    const { poly } = stone, sheet = far(stone) || ((stone.bond === 1 ? wall.spec.plinth?.bond : wall.spec.bond)?.sheet && (stone.kind === "field" || stone.kind === "quoin"));
    const tint = (p: THREE.Vector3, k: number): Tint => times(weather(p, 0, stone.tone), k);
    if (sheet) {
      const [mx, my] = atlases.wall[dress.stone].metres;
      const ids = poly.map(([u, v]) => {
        normalAt(frame, u, v, d, out).multiplyScalar(way);
        frame.at(u, v, d, a);
        return batch.vertex("wall", a, out, (u * way) / mx, -v / my, tint(a, 0.97));
      });
      triangles(poly, way, (x, y, z) => batch.tri("wall", ids[x], ids[y], ids[z]));
      return;
    }
    const core = stone.kind === "core";
    const soft = core ? 0.05 : bevel, sunk = core ? 0.04 : depth, proud = core ? (stone.tone - 0.3) * 0.12 : (stone.tone - 0.5) * (dress.stone === "north" ? 0.022 : 0.005);
    const shade = 0.86 + stone.tone * 0.14;
    const point = (u: number, v: number, h: number, t: THREE.Vector3) => frame.at(u, v, d + h * way, t);

    // The mortar bed behind the stone. Neighbours share its plane, so it reads as one bed.
    if (!core) {
      // The cell shows 2 m by half a metre of mortar.
      const grow = cell(atlas, "mortar", stone.pick), start = ((stone.pick * 9.7) % 1) * Math.max(0, 1 - (stone.u1 - stone.u0) / 2), ids = inset(poly, -0.012).map(([u, v]) => {
        normalAt(frame, u, v, d, out).multiplyScalar(way);
        // Beds overlap a little, each at a depth of its own, so that no light comes through a crooked joint.
        point(u, v, -sunk * 0.55 - (stone.id % 7) * 0.0004, a);
        return batch.vertex("stone", a, out, ...uvIn(grow, start + Math.min(1 - start, Math.max(0, (u - stone.u0) / 2)), Math.min(1, Math.max(0, (v - stone.v0) / 0.5))), tint(a, 0.62));
      });
      triangles(poly, way, (x, y, z) => batch.tri("stone", ids[x], ids[y], ids[z]));
    }
    const gap = core ? 0 : brick ? 0.005 : 0.006, ring = inset(poly, gap);
    if (poly.length === 4) {
      // Lay the long side of the cell along the long side of the stone.
      const w = Math.hypot(ring[1][0] - ring[0][0], ring[1][1] - ring[0][1]), h = Math.hypot(ring[3][0] - ring[0][0], ring[3][1] - ring[0][1]);
      const turn = w >= h * 0.85 ? (ring[1][0] >= ring[0][0] ? 0 : 2) : 1;
      const p = [0, 1, 2, 3].map((i) => ring[(i + turn) % 4]);
      const long = Math.max(w, h), high = Math.min(w, h), skin = choose(stone, dress, long, high), flip = (stone.pick * 13) % 1 < 0.5 && skin.from === 0 && skin.to === 1;
      const es = Math.min(0.3, soft / long), et = Math.min(0.3, soft / high);
      const fine = dress.detail === 2 && !!skin.cell.relief, nx = fine ? 8 : 1, ny = fine ? 4 : 1;
      const ss = [0, ...Array.from({ length: nx + 1 }, (_, i) => es + ((1 - 2 * es) * i) / nx), 1], ts = [0, ...Array.from({ length: ny + 1 }, (_, i) => et + ((1 - 2 * et) * i) / ny), 1];
      if (dress.detail <= 0) { ss.splice(1, ss.length - 2); ts.splice(1, ts.length - 2); }
      const lean = [stone.tone, stone.pick, (stone.tone * 7.7) % 1, (stone.pick * 5.3) % 1].map((x) => (x - 0.5) * (core ? 0.1 : dress.stone === "north" ? 0.012 : 0.002));
      const at = (s: number, t: number): Point => {
        const x0 = p[0][0] + (p[1][0] - p[0][0]) * s, y0 = p[0][1] + (p[1][1] - p[0][1]) * s, x1 = p[3][0] + (p[2][0] - p[3][0]) * s, y1 = p[3][1] + (p[2][1] - p[3][1]) * s;
        return [x0 + (x1 - x0) * t, y0 + (y1 - y0) * t];
      };
      const swell = (s: number, t: number) => {
        const tilt = (lean[0] * (1 - s) + lean[1] * s) * (1 - t) + (lean[3] * (1 - s) + lean[2] * s) * t;
        return proud + tilt + (fine ? relief(skin.cell, flip ? 1 - s : s, t) * 1.5 : 0);
      };
      const ids: number[] = [];
      for (const t of ts) for (const s of ss) {
        const [u, v] = at(s, t), rim = s === 0 || s === 1 || t === 0 || t === 1;
        point(u, v, dress.detail <= 0 ? proud : rim ? -sunk : swell(s, t), c);
        normalAt(frame, u, v, d, out).multiplyScalar(way);
        if (rim && dress.detail > 0) {
          frame.at(mid(poly, 0), mid(poly, 1), d, b);
          up.subVectors(c, b).normalize();
          out.multiplyScalar(0.75).addScaledVector(up, 0.66).normalize();
        } else if (fine) {
          // Tilt with the relief, so that light runs over the lumps and not only over the texture.
          const e = 0.08, gs = (swell(Math.min(1, s + e), t) - swell(Math.max(0, s - e), t)) / (2 * e * long), gt = (swell(s, Math.min(1, t + e)) - swell(s, Math.max(0, t - e))) / (2 * e * high);
          const [u1, v1] = at(Math.min(1, s + 0.01), t), [u2, v2] = at(s, Math.min(1, t + 0.01));
          frame.at(u, v, d, a);
          frame.at(u1, v1, d, b).sub(a).normalize();
          out.addScaledVector(b, -gs);
          frame.at(u2, v2, d, b).sub(a).normalize();
          out.addScaledVector(b, -gt).normalize();
        }
        const x = skin.from + (skin.to - skin.from) * (flip ? 1 - s : s);
        ids.push(batch.vertex("stone", c, out, ...uvIn(skin.cell, x, t), tint(c, rim && dress.detail > 0 ? shade * 0.6 : shade)));
      }
      const row = ss.length;
      for (let j = 0; j + 1 < ts.length; j++) for (let i = 0; i + 1 < row; i++) quad(ids[j * row + i], ids[j * row + i + 1], ids[(j + 1) * row + i + 1], ids[(j + 1) * row + i], way);
      return;
    }
    // A stone cut to a slope or an arch keeps its outline.
    const inner = inset(ring, Math.min(soft, 0.4 * Math.min(stone.u1 - stone.u0, stone.v1 - stone.v0))), w = stone.u1 - stone.u0, h = stone.v1 - stone.v0;
    const skin = choose(stone, dress, w, h).cell, flat = dress.detail <= 0;
    const place = (list: Point[], height: number, dark: number, rim: boolean) => list.map(([u, v]) => {
      point(u, v, height, c);
      normalAt(frame, u, v, d, out).multiplyScalar(way);
      if (rim) { frame.at(mu(stone), mv(stone), d, b); up.subVectors(c, b).normalize(); out.multiplyScalar(0.75).addScaledVector(up, 0.66).normalize(); }
      return batch.vertex("stone", c, out, ...uvIn(skin, Math.min(1, Math.max(0, (u - stone.u0) / w)), Math.min(1, Math.max(0, (v - stone.v0) / h))), tint(c, dark));
    });
    const cap = place(flat ? ring : inner, proud, shade, false);
    triangles(flat ? ring : inner, way, (x, y, z) => batch.tri("stone", cap[x], cap[y], cap[z]));
    if (flat) return;
    const rim = place(ring, -sunk, shade * 0.6, true);
    for (let i = 0; i < ring.length; i++) { const j = (i + 1) % ring.length; quad(rim[i], rim[j], cap[j], cap[i], way); }
  }

  function quad(p: number, q: number, r: number, s: number, way: number) {
    if (way > 0) { batch.tri("stone", p, q, r); batch.tri("stone", p, r, s); }
    else { batch.tri("stone", p, r, q); batch.tri("stone", p, s, r); }
  }

  function side(stone: Stone, p: Point, q: Point, front: number, back: number, jamb: boolean) {
    const sheet = far(stone) || ((stone.bond === 1 ? wall.spec.plinth?.bond : wall.spec.bond)?.sheet && (stone.kind === "field" || stone.kind === "quoin" || stone.kind === "core"));
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]), deep = front - back, bite = sheet || stone.kind === "core" ? 0 : bevel * 0.7;
    const shade = 0.8 + stone.tone * 0.16, inside = stone.layer > 0 && !jamb ? 0.85 : 1;
    const corners = [frame.at(p[0], p[1], front - bite, new THREE.Vector3()), frame.at(p[0], p[1], back + (stone.layer === last ? bite : 0), new THREE.Vector3()), frame.at(q[0], q[1], back + (stone.layer === last ? bite : 0), new THREE.Vector3()), frame.at(q[0], q[1], front - bite, new THREE.Vector3())];
    normalAt(frame, p[0], p[1], front, out);
    const lift = Math.max(0, -(q[0] - p[0]) / l);
    const tints = corners.map((v) => times(weather(v, lift, stone.tone), shade * inside));
    if (sheet && (jamb || stone.kind !== "core")) {
      const [mx, my] = atlases.wall[dress.stone].metres, flat = Math.abs(q[0] - p[0]) > Math.abs(q[1] - p[1]);
      const uv = (at: Point, d: number): [number, number] => (flat ? [at[0] / mx, d / my] : [(at[0] + d) / mx, -at[1] / my]);
      batch.face("wall", corners, [uv(p, front), uv(p, back), uv(q, back), uv(q, front)], tints);
      return;
    }
    const old = stone.pick < dress.age, skin = jamb && !brick ? cell(atlas, old ? "trimAged" : "trim", (stone.pick * 53) % 1) : stone.kind === "core" ? cell(atlas, "core", 0) : footing(stone) ? cell(atlas, old ? "squareAged" : "square", (stone.pick * 53) % 1) : cell(atlas, old ? "cutAged" : "cut", 0);
    const whole = jamb, sw = whole ? 1 : Math.min(1, deep / skin.size[0]), th = whole ? 1 : Math.min(1, l / skin.size[1]);
    const s0 = (1 - sw) * ((stone.pick * 7.3) % 1), t0 = (1 - th) * ((stone.tone * 9.1) % 1);
    batch.face("stone", corners, [uvIn(skin, s0, t0), uvIn(skin, s0 + sw, t0), uvIn(skin, s0 + sw, t0 + th), uvIn(skin, s0, t0 + th)], tints);
  }
}
const mu = (s: Stone) => (s.u0 + s.u1) / 2, mv = (s: Stone) => (s.v0 + s.v1) / 2;
const mid = (p: readonly Point[], k: 0 | 1) => p.reduce((n, q) => n + q[k], 0) / p.length;

function relief({ relief: r }: Cell, s: number, t: number) {
  const y = Math.min(3, Math.max(0, (1 - t) * 4 - 0.5)), x = Math.min(7, Math.max(0, s * 8 - 0.5)), i = Math.min(6, Math.floor(x)), j = Math.min(2, Math.floor(y)), fx = x - i, fy = y - j;
  return ((r![j][i] * (1 - fx) + r![j][i + 1] * fx) * (1 - fy) + (r![j + 1][i] * (1 - fx) + r![j + 1][i + 1] * fx) * fy) / 1000;
}
function triangles(poly: readonly Point[], way: number, emit: (a: number, b: number, c: number) => void) {
  if (poly.length === 4) { if (way > 0) { emit(0, 1, 2); emit(0, 2, 3); } else { emit(0, 2, 1); emit(0, 3, 2); } return; }
  for (const [x, y, z] of THREE.ShapeUtils.triangulateShape(poly.map(([u, v]) => new THREE.Vector2(u, v)), [])) if (way > 0) emit(x, y, z); else emit(x, z, y);
}

// ---------------------------------------------------------------- single worked blocks
export type Skin = { slot: "stone" | "works"; cell: (face: number) => Cell; /** Follow the grain: the cell runs along the block's longest side. */ grain?: boolean };
const corner = new THREE.Vector3(), way = new THREE.Vector3();

/**
 * A block with softened edges: beams, planks, treads, copings, corbels, ironwork. `taper` narrows its far end.
 * Give the matrix of its middle.
 */
export function block(batch: Batch, matrix: THREE.Matrix4, size: readonly [number, number, number], bevel: number, skin: Skin, tint: (p: THREE.Vector3, up: number) => Tint = () => white, shape?: (p: THREE.Vector3) => void) {
  const half = [size[0] / 2, size[1] / 2, size[2] / 2], soft = batch.coarse ? 0 : Math.min(bevel, half[0] * 0.45, half[1] * 0.45, half[2] * 0.45);
  const ids: number[][] = [];
  const world = new THREE.Vector3(), nw = new THREE.Vector3(), turn = new THREE.Matrix3().getNormalMatrix(matrix);
  for (let f = 0; f < 6; f++) {
    const k = f >> 1, sign = f & 1 ? -1 : 1, i = (k + 1) % 3, j = (k + 2) % 3;
    way.set(0, 0, 0).setComponent(k, sign);
    nw.copy(way).applyMatrix3(turn).normalize();
    const c = skin.cell(f), swap = skin.grain ? size[j] > size[i] : false, li = swap ? size[j] : size[i], lj = swap ? size[i] : size[j];
    // Show as much of the cell as the face is long, so grain and tool marks keep their size.
    const sw = Math.min(1, li / c.size[0]), th = skin.grain ? Math.min(1, lj / c.size[1]) : Math.min(1, Math.max(lj / c.size[1], 0.3)), s0 = (1 - sw) * ((f * 0.37) % 1), t0 = (1 - th) * ((f * 0.61) % 1);
    const row: number[] = [];
    for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      corner.setComponent(k, sign * half[k]).setComponent(i, x * (half[i] - soft)).setComponent(j, y * (half[j] - soft));
      const local = corner.clone();
      shape?.(local);
      world.copy(local).applyMatrix4(matrix);
      const s = (x + 1) / 2, t = (y + 1) / 2, [p, q] = swap ? [t, s] : [s, t];
      row.push(batch.vertex(skin.slot, world, nw, ...uvIn(c, s0 + sw * p, t0 + th * q), tint(world, nw.y)));
    }
    ids.push(row);
    if (sign > 0) { batch.tri(skin.slot, row[0], row[1], row[2]); batch.tri(skin.slot, row[0], row[2], row[3]); }
    else { batch.tri(skin.slot, row[0], row[2], row[1]); batch.tri(skin.slot, row[0], row[3], row[2]); }
  }
  if (soft < 0.0015) return;
  // Bevels join the faces' own corners, so light rolls over them.
  const at = (f: number, x: number, y: number) => ids[f][y < 0 ? (x < 0 ? 0 : 1) : x < 0 ? 3 : 2];
  const pick = (k: number, s: number[]) => at(k * 2 + (s[k] < 0 ? 1 : 0), s[(k + 1) % 3], s[(k + 2) % 3]);
  for (let k = 0; k < 3; k++) {
    const i = (k + 1) % 3, j = (k + 2) % 3;
    for (const si of [-1, 1]) for (const sj of [-1, 1]) {
      const lo = [0, 0, 0], hi = [0, 0, 0];
      lo[k] = -1; hi[k] = 1; lo[i] = hi[i] = si; lo[j] = hi[j] = sj;
      const p = pick(i, lo), q = pick(i, hi), r = pick(j, hi), s = pick(j, lo);
      if (si * sj > 0) { batch.tri(skin.slot, p, r, q); batch.tri(skin.slot, p, s, r); } else { batch.tri(skin.slot, p, q, r); batch.tri(skin.slot, p, r, s); }
    }
  }
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
    const s = [sx, sy, sz], p = pick(0, s), q = pick(1, s), r = pick(2, s);
    if (sx * sy * sz > 0) batch.tri(skin.slot, p, q, r); else batch.tri(skin.slot, p, r, q);
  }
}

/** Where a block stands: its middle, the direction of its long axis (X) and of its top (Y). */
export function placed(middle: THREE.Vector3, along: THREE.Vector3, upward = new THREE.Vector3(0, 1, 0)) {
  const x = along.clone().normalize(), z = x.clone().cross(upward).normalize(), y = z.clone().cross(x);
  return new THREE.Matrix4().makeBasis(x, y, z).setPosition(middle);
}
export const stoneSkin = (stone: StoneName, group: "trim" | "square" | "face" | "cut" | "flag", age: number, pick: number): Skin => {
  const atlas = atlases.stone[stone], old = pick < age && group !== "flag" ? `${group === "face" ? "aged" : `${group}Aged`}` : group;
  return { slot: "stone", cell: (f) => cell(atlas, old, (pick * 17.3 + f * 0.371) % 1) };
};
export const workSkin = (group: string, pick: number): Skin => ({
  slot: "works", grain: true,
  cell: (f) => cell(atlases.works, (group === "beam" || group === "plank") && f < 2 ? "endgrain" : group, (pick * 13.7 + f * 0.29) % 1),
});
export { blend };

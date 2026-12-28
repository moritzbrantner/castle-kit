// Lay a wall the way a mason does: level courses fitted between the heights that matter, joints that never
// stand over each other, long and short stones at every corner, and wedge-shaped stones around an arch.
import { random, type Random } from "@moritzbrantner/asset-kit-core";
import clipping from "polygon-clipping";
import type { Frame, Point } from "./frame.ts";

export type Bond = {
  /** Course height, and the shortest and longest stone, in metres. */
  course: number;
  length: [number, number];
  /** Joints of neighbouring courses keep at least this far apart where the length allows it. */
  lap: number;
  /** How crooked beds and joints run. 0 for sawn stone. */
  wobble?: number;
  /** Share of stones made of two smaller ones. */
  split?: number;
  /** Lengths are whole multiples of this, as in brickwork. */
  module?: number;
  /** Drawn as one sheet with a tiling texture instead of stone by stone. */
  sheet?: boolean;
};
export const bonds = {
  ashlar: { course: 0.42, length: [0.6, 1.1], lap: 0.17, wobble: 0 },
  rubble: { course: 0.36, length: [0.38, 0.92], lap: 0.11, wobble: 0.028, split: 0.2 },
  brick: { course: 0.1, length: [0.15, 0.3], lap: 0.06, wobble: 0, module: 0.15 },
  /** Bodies of brickwork that break along their joints: three courses at a time, drawn as one sheet. */
  brickwork: { course: 0.3, length: [0.45, 0.9], lap: 0.14, wobble: 0, module: 0.15, sheet: true },
  flags: { course: 0.55, length: [0.45, 0.95], lap: 0.14, wobble: 0.012 },
  field: { course: 0.5, length: [0.45, 0.95], lap: 0.12, wobble: 0.05, split: 0.12 },
  core: { course: 0.5, length: [0.6, 1.2], lap: 0.15, wobble: 0.07 },
} satisfies Record<string, Bond>;

export type Opening = {
  head: "round" | "pointed" | "segmental" | "flat";
  /** Middle, sill, clear width and clear height to the crown. */
  u: number; sill: number; width: number; height: number;
  /** Depth of the arch ring, and about how wide its stones are. */
  ring?: number; voussoir?: number;
};
export type Kind = "flag" | "field" | "quoin" | "voussoir" | "key" | "lintel" | "core";
export type Stone = {
  id: number; layer: number; kind: Kind; course: number;
  /** Outline on the flat sheet, counterclockwise. */
  poly: Point[];
  u0: number; u1: number; v0: number; v1: number;
  /** Two numbers in 0..1 for whoever dresses the stone. */
  tone: number; pick: number;
  /** The arch it belongs to, and its place in it from the left springing. */
  arch?: number; place?: number;
  bond: number;
};

// ---------------------------------------------------------------- openings
const arc = (cx: number, cy: number, r: number, a: number): Point => [cx + Math.cos(a) * r, cy + Math.sin(a) * r];

/** Points of the arch from the left springing to the right one, `out` metres outside the clear opening. */
function head(o: Opening, out: number, steps: number): Point[] {
  const half = o.width / 2, top = o.sill + o.height;
  if (o.head === "flat") return [[o.u - half - out, top], [o.u - half - out, top + out], [o.u + half + out, top + out], [o.u + half + out, top]];
  const points: Point[] = [];
  if (o.head === "pointed") {
    // Two arcs, each struck from beyond the middle, which gives the drop arch of most gates.
    const r = o.width * 0.86, reach = r - half, apex = Math.sqrt(r * r - reach * reach), spring = top - apex;
    const end = Math.acos(reach / (r + out));
    for (let i = 0; i <= steps; i++) points.push(arc(o.u + reach, spring, r + out, Math.PI - (end * i) / steps));
    for (let i = steps - 1; i >= 0; i--) points.push(arc(o.u - reach, spring, r + out, (end * i) / steps));
    return points;
  }
  const rise = o.head === "round" ? half : o.width * 0.22;
  const r = (half * half + rise * rise) / (2 * rise), cy = top - r, start = Math.asin(half / r);
  for (let i = 0; i <= steps * 2; i++) points.push(arc(o.u, cy, r + out, Math.PI / 2 + start - (start * i) / steps));
  return points;
}
/** The clear opening as a closed outline, counterclockwise. */
export function clear(o: Opening, grow = 0): Point[] {
  const half = o.width / 2 + grow;
  return [[o.u - half, o.sill - grow], [o.u + half, o.sill - grow], ...head(o, grow, 12).reverse()];
}
/** The opening and the ring of stones over it. */
function blocked(o: Opening, ring: number): Point[] {
  const top = head(o, ring, 12), half = o.width / 2;
  if (o.head === "flat") return [[o.u - half, o.sill], [o.u + half, o.sill], [o.u + half, o.sill + o.height], [o.u + half + ring, o.sill + o.height], [o.u + half + ring, o.sill + o.height + ring], [o.u - half - ring, o.sill + o.height + ring], [o.u - half - ring, o.sill + o.height], [o.u - half, o.sill + o.height]];
  const inner = head(o, 0, 1);
  return [[o.u - half, o.sill], [o.u + half, o.sill], inner.at(-1)!, ...top.reverse(), inner[0]];
}
/** Wedges around an arch. Their joints point at the centre the arch was struck from. */
function voussoirs(o: Opening, ring: number, width: number): { poly: Point[]; kind: Kind }[] {
  if (o.head === "flat") return [{ kind: "lintel", poly: [[o.u - o.width / 2 - ring, o.sill + o.height], [o.u + o.width / 2 + ring, o.sill + o.height], [o.u + o.width / 2 + ring, o.sill + o.height + ring], [o.u - o.width / 2 - ring, o.sill + o.height + ring]] }];
  const long = head(o, 0, 24).reduce((n, p, i, all) => (i ? n + Math.hypot(p[0] - all[i - 1][0], p[1] - all[i - 1][1]) : 0), 0);
  const half = Math.max(2, Math.round(long / width / 2));
  if (o.head === "pointed") {
    const inner = head(o, 0, half), r = o.width * 0.86, reach = r - o.width / 2, spring = o.sill + o.height - Math.sqrt(r * r - reach * reach);
    // Joints are radial, so the outer point of each lies on the line through its centre.
    const outer = inner.map(([x, y], i): Point => {
      const cx = i < half ? o.u + reach : i > half ? o.u - reach : o.u, dx = x - cx, dy = y - spring, k = (r + ring) / r;
      return i === half ? head(o, ring, 1)[1] : [cx + dx * k, spring + dy * k];
    });
    return Array.from({ length: half * 2 - 1 }, (_, i) => {
      const a = i < half ? i : i + 1;
      return i === half - 1
        ? { kind: "key" as Kind, poly: [inner[half - 1], inner[half], inner[half + 1], outer[half + 1], outer[half], outer[half - 1]] }
        : { kind: "voussoir" as Kind, poly: [inner[a], inner[a + 1], outer[a + 1], outer[a]] };
    });
  }
  const count = half * 2 + 1, rise = o.head === "round" ? o.width / 2 : o.width * 0.22;
  const r = (o.width * o.width / 4 + rise * rise) / (2 * rise), cy = o.sill + o.height - r, start = Math.asin(o.width / 2 / r);
  return Array.from({ length: count }, (_, i) => {
    const a = Math.PI / 2 + start - (2 * start * i) / count, b = Math.PI / 2 + start - (2 * start * (i + 1)) / count;
    return { kind: (i === half ? "key" : "voussoir") as Kind, poly: [arc(o.u, cy, r, a), arc(o.u, cy, r, b), arc(o.u, cy, r + ring * (i === half ? 1.12 : 1), b), arc(o.u, cy, r + ring * (i === half ? 1.12 : 1), a)] };
  });
}

// ---------------------------------------------------------------- courses
export const area = (p: readonly Point[]) => {
  let sum = 0;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) sum += p[j][0] * p[i][1] - p[i][0] * p[j][1];
  return sum / 2;
};
export function centre(p: readonly Point[]): Point {
  let x = 0, y = 0, sum = 0;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const c = p[j][0] * p[i][1] - p[i][0] * p[j][1];
    x += (p[j][0] + p[i][0]) * c; y += (p[j][1] + p[i][1]) * c; sum += c;
  }
  return sum ? [x / (3 * sum), y / (3 * sum)] : p[0];
}

/** Heights of the beds: whole courses between every height that has to fall on a bed. */
export function beds(levels: number[], course: number, r: Random, vary: number): number[] {
  const fixed = [...new Set(levels.map((v) => Math.round(v * 1000) / 1000))].sort((a, b) => a - b).filter((v, i, all) => i === 0 || i === all.length - 1 || v - all[i - 1] > course * 0.3);
  const out = [fixed[0]];
  for (let i = 1; i < fixed.length; i++) {
    const span = fixed[i] - fixed[i - 1], n = Math.max(1, Math.round(span / course));
    const weights = Array.from({ length: n }, () => 1 + (r() - 0.5) * vary), sum = weights.reduce((a, b) => a + b, 0);
    let at = fixed[i - 1];
    for (let k = 0; k < n - 1; k++) out.push(at += (weights[k] / sum) * span);
    out.push(fixed[i]);
  }
  return out;
}

/** Where a level line runs inside the outline. */
function inside(rings: Point[][], v: number): [number, number][] {
  const hits: number[] = [];
  for (const p of rings) for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [ax, ay] = p[j], [bx, by] = p[i];
    if (ay > v !== by > v) hits.push(ax + ((v - ay) / (by - ay)) * (bx - ax));
  }
  hits.sort((a, b) => a - b);
  const out: [number, number][] = [];
  for (let i = 0; i + 1 < hits.length; i += 2) if (hits[i + 1] - hits[i] > 1e-3) out.push([hits[i], hits[i + 1]]);
  return out;
}

/** Joints of one course between two ends, kept away from the joints below. */
function joints(a: number, b: number, below: number[], bond: Bond, r: Random, ends: [number, number]): number[] {
  const [short, long] = bond.length, m = bond.module;
  const fit = (x: number) => (m ? a + Math.round((x - a) / m) * m : x);
  const clearance = (x: number) => {
    let best = 9;
    for (const j of below) best = Math.min(best, Math.abs(j - x));
    return best;
  };
  const out: number[] = [];
  let at = a;
  // The stone at a corner is long in one course and short in the next, so that corners knit.
  const last = ends[1] ? b - (ends[1] > 0 ? long : (short + long) * 0.42) : b;
  let first = ends[0] !== 0;
  for (let guard = 0; guard < 4000; guard++) {
    const left = last - at;
    if (left <= long * 1.02 && !first) break;
    if (left <= short) break;
    let best = at + short, score = -1;
    if (first) best = at + (ends[0] > 0 ? long : (short + long) * 0.42);
    else for (let i = 0; i < 14; i++) {
      const x = fit(at + r.range(short, long)), rest = last - x;
      // Never leave a sliver, and prefer the pick that breaks the joint best.
      const value = Math.min(clearance(x), bond.lap * 1.6) - (rest > 0.02 && rest < short * 0.8 ? 1 : 0) + r() * 0.02;
      if (x > at + 0.05 && x < last - 0.05 && value > score) { score = value; best = x; }
      if (score > bond.lap * 1.3) break;
    }
    first = false;
    if (best >= last - short * 0.45) break;
    out.push(best);
    at = best;
  }
  if (last < b - 0.05 && last > a + 0.1) out.push(last);
  return out;
}

export type LaySpec = {
  /** Outline of the sheet. Holes are openings. */
  outline: Point[];
  openings?: Opening[];
  bond: Bond;
  /** Another bond up to a height, such as fieldstones under brick. */
  plinth?: { top: number; bond: Bond };
  /** More heights that must fall on a bed: a string course, a floor. */
  levels?: number[];
  /** Stones at this end alternate between long and short. The sign says which comes first. */
  quoins?: [number, number];
  /** The sheet closes on itself after this many metres. */
  closed?: number;
  seed: number | string;
  layer?: number; kind?: Kind;
};
type Loose = Omit<Stone, "id">;

export function lay(spec: LaySpec): Loose[] {
  const r = random(`${spec.seed}/lay/${spec.layer ?? 0}`), { closed } = spec;
  const openings = spec.openings ?? [], out: Loose[] = [];
  const vs = spec.outline.map((p) => p[1]), low = Math.min(...vs), high = Math.max(...vs);
  // Every level edge of the outline is a bed, and so is the foot of every arch.
  const levels = [low, high, ...(spec.levels ?? []).filter((v) => v > low && v < high)];
  spec.outline.forEach((p, i) => { const q = spec.outline[(i + 1) % spec.outline.length]; if (Math.abs(p[1] - q[1]) < 1e-4 && Math.abs(p[0] - q[0]) > 0.2) levels.push(p[1]); });
  for (const o of openings) levels.push(o.sill, head(o, 0, 1)[0][1], ...(o.head === "flat" ? [o.sill + o.height + (o.ring ?? 0.3)] : []));
  if (spec.plinth && spec.plinth.top > low) levels.push(spec.plinth.top);

  const holes = openings.map((o) => blocked(o, o.ring ?? 0.3));
  const wrapped = closed ? holes.flatMap((h) => [h, h.map(([u, v]): Point => [u + closed, v])]) : holes;
  const push = (poly: Point[], kind: Kind, course: number, bond: number, arch?: number, place?: number) => {
    if (area(poly) < 0) poly.reverse();
    const us = poly.map((p) => p[0]), v = poly.map((p) => p[1]);
    out.push({ poly, kind, course, bond, layer: spec.layer ?? 0, u0: Math.min(...us), u1: Math.max(...us), v0: Math.min(...v), v1: Math.max(...v), tone: r(), pick: r(), arch, place });
  };
  openings.forEach((o, i) => voussoirs(o, o.ring ?? 0.3, o.voussoir ?? 0.3).forEach((s, k) => { if (contains(spec.outline, ...centre(s.poly))) push(s.poly, spec.kind ?? s.kind, -1, 0, i, k); }));

  const split = spec.plinth ? Math.min(spec.plinth.top, high) : low;
  const parts = [...(spec.plinth && split > low ? [{ from: low, to: split, bond: spec.plinth.bond, index: 1 }] : []), ...(split < high ? [{ from: split, to: high, bond: spec.bond, index: 0 }] : [])];
  let below: number[] = [], number = 0;
  for (const part of parts) {
    const { bond } = part;
    const lines = beds([part.from, part.to, ...levels.filter((v) => v > part.from && v < part.to)], bond.course, r, bond.module ? 0 : bond.wobble ? 0.5 : 0.22);
    const wave = bond.wobble ?? 0, phase = r() * 100;
    // One crooked line per bed, shared by the stones above and below it, straight where it has to be.
    const crook = (u: number, k: number) => {
      if (!wave || k === 0 || k === lines.length - 1 || levels.some((v) => Math.abs(v - lines[k]) < 0.01)) return lines[k];
      const at = closed ? ((u % closed) + closed) % closed : u;
      return lines[k] + wave * (Math.sin(at * 2.1 + k * 7.3 + phase) * 0.6 + Math.sin(at * 5.3 + k * 3.1) * 0.4);
    };
    for (let k = 0; k + 1 < lines.length; k++, number++) {
      const v0 = lines[k], v1 = lines[k + 1], mid = (v0 + v1) / 2, now: number[] = [];
      let spans = inside([spec.outline, ...holes], mid), whole = false;
      const first = out.length;
      if (closed) {
        if (spans.length === 1 && spans[0][0] < 1e-6 && spans[0][1] > closed - 1e-6) {
          // A whole ring has no ends. It starts where the course below has no joint.
          let s = 0, best = -1;
          for (let i = 0; i < 12; i++) { const x = r() * closed, clear = below.reduce((n, j) => Math.min(n, Math.abs(j - x)), 9); if (clear > best) { best = clear; s = x; } }
          spans = [[s, s + closed]];
          whole = true;
        }
        else if (spans.length > 1 && spans[0][0] < 1e-6 && spans.at(-1)![1] > closed - 1e-6) spans = [...spans.slice(1, -1), [spans.at(-1)![0], spans[0][1] + closed]];
      }
      for (const [a, b] of spans) {
        const edge = (u: number, side: 0 | 1) => {
          if (whole) return 0;
          const q = spec.quoins?.[side] ?? 0, end = side ? Math.max(...spec.outline.map((p) => p[0])) : Math.min(...spec.outline.map((p) => p[0]));
          // Jambs of an opening are quoins too.
          return Math.abs(u - end) < 0.01 ? (q ? (number % 2 ? q : -q) : 0) : number % 2 ? 1 : -1;
        };
        const cuts = joints(a, b, below, bond, r, [edge(a, 0), edge(b, 1)]);
        now.push(...cuts, a, b);
        const tilts = cuts.map(() => (r() - 0.5) * wave * 2.2);
        const xs = [a, ...cuts, b];
        for (let i = 0; i + 1 < xs.length; i++) {
          const t0 = i ? tilts[i - 1] : 0, t1 = i < cuts.length ? tilts[i] : 0;
          // Reach past a sloping edge, then cut the stone to it.
          const u0 = xs[i], u1 = xs[i + 1], loose = v1 - v0;
          const l0 = i || whole ? 0 : slack(spec.outline, wrapped, u0, v0, v1, -1, loose, closed), l1 = i < cuts.length || whole ? 0 : slack(spec.outline, wrapped, u1, v0, v1, 1, loose, closed);
          const base: Point[] = [[u0 - t0 - l0, crook(u0, k)], [u1 - t1 + l1, crook(u1, k)], [u1 + t1 + l1, crook(u1, k + 1)], [u0 + t0 - l0, crook(u0, k + 1)]];
          const corner = (i === 0 && edge(a, 0) !== 0) || (i === cuts.length && edge(b, 1) !== 0);
          const kind = spec.kind ?? (corner ? "quoin" : "field");
          const width = u1 - u0;
          let pieces: Point[][] = [base];
          if (!corner && bond.split && width > bond.length[0] * 1.5 && r() < bond.split) {
            const t = r.range(0.42, 0.58), lerp = (p: Point, q: Point): Point => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
            const s = r.range(0.35, 0.65), m0 = lerp(base[0], base[3]), m1 = lerp(base[1], base[2]), at = (p: Point, q: Point): Point => [p[0] + (q[0] - p[0]) * s, p[1] + (q[1] - p[1]) * s];
            pieces = r() < 0.5 ? [[base[0], base[1], m1, m0], [m0, at(m0, m1), at(base[3], base[2]), base[3]], [at(m0, m1), m1, base[2], at(base[3], base[2])]] : [[base[0], base[1], m1, m0], [m0, m1, base[2], base[3]]];
          }
          for (const piece of pieces) for (const cut of trim(piece, spec.outline, wrapped, closed)) push(cut, kind, number, part.index);
        }
      }
      // What an arch leaves free between its crown and the next bed is filled with stones of its own.
      for (const h of holes) {
        const o = box(h);
        if (o.v1 <= v0 + 0.02 || o.v1 >= v1 - 0.02) continue;
        const near = out.slice(first).flatMap((s) => (closed ? [0, closed, -closed] : [0]).map((d) => s.poly.map(([u, v]): Point => [u + d, v]))).filter((p) => { const b = box(p); return b.u1 > o.u0 && b.u0 < o.u1; });
        const strip: Point[] = [[o.u0, crook(o.u0, k)], [o.u1, crook(o.u1, k)], [o.u1, crook(o.u1, k + 1)], [o.u0, crook(o.u0, k + 1)]];
        for (const cut of trim(strip, spec.outline, [...wrapped, ...near], closed)) if (Math.max(...cut.map((p) => p[1])) > o.v1) push(cut, spec.kind ?? "field", number, part.index);
      }
      below = closed ? now.flatMap((u) => [u, u - closed, u + closed]) : now;
    }
  }
  return out;
}

const box = (p: readonly Point[]) => {
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  for (const [u, v] of p) { u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
  return { u0, u1, v0, v1 };
};
/** How far a sloping edge runs beyond its middle within one course. */
function slack(outline: Point[], holes: Point[][], u: number, v0: number, v1: number, way: -1 | 1, limit: number, closed?: number) {
  let reach = 0;
  for (const v of [v0 + 0.01, v1 - 0.01]) {
    let near = Infinity;
    for (const [a, b] of inside([outline, ...holes], v)) for (const x of [a, b]) if (Math.abs(x - u) < Math.abs(near) && !(closed && (x < 1e-6 || Math.abs(x - closed) < 1e-6))) near = x - u;
    if (Number.isFinite(near) && Math.abs(near) < limit * 1.6) reach = Math.max(reach, near * way);
  }
  return reach > 0.004 ? reach + 0.02 : 0;
}
/** Cut a stone to the outline and around the arches. Whole stones pass through untouched. */
function trim(poly: Point[], outline: Point[], holes: Point[][], closed?: number): Point[][] {
  const b = box(poly), near = holes.filter((h) => { const o = box(h); return o.u0 < b.u1 - 1e-4 && o.u1 > b.u0 + 1e-4 && o.v0 < b.v1 - 1e-4 && o.v1 > b.v0 + 1e-4; });
  const o = box(outline);
  let crosses = !closed && (b.u0 < o.u0 - 1e-6 || b.u1 > o.u1 + 1e-6);
  if (!closed && !crosses) for (let i = 0, j = outline.length - 1; i < outline.length && !crosses; j = i++) {
    const s = box([outline[j], outline[i]]);
    crosses = s.u0 < b.u1 - 1e-4 && s.u1 > b.u0 + 1e-4 && s.v0 < b.v1 - 1e-4 && s.v1 > b.v0 + 1e-4;
  }
  if (!near.length && !crosses) return [poly];
  let left = [[[...poly, poly[0]]]] as Parameters<typeof clipping.difference>[0];
  try {
    if (crosses) left = clipping.intersection(left as never, [[...outline, outline[0]]]);
    if (near.length) left = clipping.difference(left as never, ...near.map((h) => [[...h, h[0]]] as [Point[]]));
  } catch { return []; }
  return (left as Point[][][]).map(([ringed]) => tidy(ringed.slice(0, -1))).filter((p) => p.length > 2 && Math.abs(area(p)) > 0.0012);
}
/** Drop points that add nothing. */
function tidy(p: Point[]): Point[] {
  return p.filter((q, i) => {
    const a = p[(i + p.length - 1) % p.length], b = p[(i + 1) % p.length];
    const cross = (q[0] - a[0]) * (b[1] - a[1]) - (q[1] - a[1]) * (b[0] - a[0]);
    return Math.abs(cross) > 0.0006 * Math.hypot(b[0] - a[0], b[1] - a[1]);
  });
}

// ---------------------------------------------------------------- a wall of several leaves
export type Leaf = { /** Distance of its front and back from the wall's face. */ front: number; back: number };
/** Grid step of a sheet in metres. */
export const CELL = 0.08;

/** One leaf seen as a grid, which answers what lies beside, above or behind a stone. */
export class Sheet {
  readonly u0: number; readonly v0: number; readonly w: number; readonly h: number;
  /** Grid step along the wall. A closed sheet needs a whole number of them. */
  readonly step: number;
  readonly ids: Int32Array;
  constructor(stones: Stone[], bounds: { u0: number; u1: number; v0: number; v1: number }, readonly closed?: number) {
    this.u0 = closed ? 0 : bounds.u0;
    this.v0 = bounds.v0;
    const length = closed ?? bounds.u1 - bounds.u0;
    this.w = Math.max(1, Math.ceil(length / CELL - 1e-6));
    this.step = closed ? closed / this.w : CELL;
    this.h = Math.max(1, Math.ceil((bounds.v1 - bounds.v0) / CELL - 1e-6));
    this.ids = new Int32Array(this.w * this.h).fill(-1);
    for (const s of stones) {
      const i0 = Math.floor((s.u0 - this.u0) / this.step), i1 = Math.ceil((s.u1 - this.u0) / this.step), j0 = Math.max(0, Math.floor((s.v0 - this.v0) / CELL)), j1 = Math.min(this.h, Math.ceil((s.v1 - this.v0) / CELL));
      for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) {
        const x = this.column(i);
        if (x >= 0 && contains(s.poly, this.u0 + (i + 0.5) * this.step, this.v0 + (j + 0.5) * CELL)) this.ids[j * this.w + x] = s.id;
      }
    }
  }
  /** The column of a grid step, or -1 beside the wall. */
  column(i: number) { return this.closed ? ((i % this.w) + this.w) % this.w : i >= 0 && i < this.w ? i : -1; }
  at(u: number, v: number): number {
    const i = this.column(Math.floor((u - this.u0) / this.step)), j = Math.floor((v - this.v0) / CELL);
    return i < 0 || j < 0 || j >= this.h ? -1 : this.ids[j * this.w + i];
  }
}
export function contains(p: readonly Point[], u: number, v: number) {
  let hit = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [ax, ay] = p[j], [bx, by] = p[i];
    if (ay > v !== by > v && u < ax + ((v - ay) / (by - ay)) * (bx - ax)) hit = !hit;
  }
  return hit;
}

export type WallSpec = Omit<LaySpec, "layer" | "outline"> & {
  frame: Frame;
  outline: Point[];
  /** Outline of the back, where it differs: a mitred corner, a parapet that only the outer leaf carries. */
  behind?: Point[];
  thickness: number;
  /** Depth of a facing stone. */
  facing?: number;
  /** How many leaves of rubble fill the middle. 0 for a thin wall of one or two leaves. */
  core?: number;
  coreBond?: Bond;
};
export type Wall = {
  spec: WallSpec; frame: Frame; leaves: Leaf[]; stones: Stone[]; sheets: Sheet[];
  /** 1 where a stone has gone. */
  gone: Uint8Array;
  volume(stone: Stone): number;
  standing(leaf: number, u: number, v: number): boolean;
};

/** A wall with a dressed front, a rubble heart and a dressed back. */
export function wall(spec: WallSpec): Wall {
  const facing = spec.thickness < (spec.facing ?? 0.42) + 0.2 ? spec.thickness : spec.facing ?? 0.42, core = spec.core ?? 1, closed = spec.frame.closed ? spec.frame.length : undefined;
  const leaves: Leaf[] = [{ front: 0, back: -facing }];
  const heart = spec.thickness - facing * 2;
  if (heart > 0.05) for (let i = 0; i < core; i++) leaves.push({ front: -facing - (heart * i) / core, back: -facing - (heart * (i + 1)) / core });
  if (spec.thickness > facing + 0.05) leaves.push({ front: leaves.at(-1)!.back, back: -spec.thickness });
  const behind = spec.behind ?? spec.outline, stones: Stone[] = [];
  // An opening above the top of the inner leaves is cut through the face alone.
  const top = Math.max(...behind.map((p) => p[1])), inner = spec.openings?.filter((o) => o.sill < top - 0.3);
  leaves.forEach((_, layer) => {
    const heartwood = layer > 0 && layer < leaves.length - 1;
    const laid = lay({
      ...spec, layer, closed, outline: layer ? behind : spec.outline, openings: layer ? inner : spec.openings,
      ...(heartwood ? { kind: "core", bond: spec.coreBond ?? bonds.core, plinth: undefined, quoins: undefined } : {}),
      seed: `${spec.seed}/${layer}`,
    });
    for (const s of laid) stones.push({ ...s, id: stones.length });
  });
  const all = box([...spec.outline, ...behind]);
  const sheets = leaves.map((_, layer) => new Sheet(stones.filter((s) => s.layer === layer), all, closed));
  const gone = new Uint8Array(stones.length);
  return {
    spec, frame: spec.frame, leaves, stones, sheets, gone,
    volume: (s) => Math.abs(area(s.poly)) * (leaves[s.layer].front - leaves[s.layer].back) * spec.frame.spread((leaves[s.layer].front + leaves[s.layer].back) / 2),
    standing(leaf, u, v) { const id = sheets[leaf]?.at(u, v) ?? -1; return id >= 0 && !gone[id]; },
  };
}

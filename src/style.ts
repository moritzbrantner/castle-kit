// A style is a way of building: how walls are laid, what stands on top of them and how a tower ends.
import type { Point } from "./frame.ts";
import { type Bond, bonds, type Opening } from "./masonry.ts";
import type { StoneName } from "./surface.ts";

export type Style = {
  id: StoneName;
  title: string;
  about: string;
  bond: Bond;
  /** Another masonry at the foot of the walls, up to this height above the ground. */
  plinth?: { height: number; bond: Bond };
  towers: "round" | "square";
  /** Battered foot: height and reach in metres. */
  batter: [number, number];
  arch: Opening["head"];
  striped: boolean;
  merlon: { width: number; gap: number; height: number; sill: number; /** Outline of its top, from left to right, in shares of its width and height. */ shape: Point[]; coping: boolean };
  /** What carries a tower's parapet out over its wall. */
  crown: "corbels" | "arches" | "none";
  roof: { shape: "cone" | "pyramid" | "saddle"; cover: "slate" | "tile" | "barrel"; pitch: number; /** Share of towers that have one. */ share: number };
  /** Steps on each side of a gable. */
  gableSteps: number;
  /** A tiled roof over the wall walks. */
  gallery: boolean;
  colors: { cloth: string; charge: string };
};
const square: Point[] = [[0, 1], [1, 1]];
export const styles: Record<StoneName, Style> = {
  north: {
    id: "north", title: "Northern grey", about: "Squared rubble, round towers under slate cones, broad merlons on corbels",
    bond: bonds.rubble, towers: "round", batter: [2.6, 0.55], arch: "round", striped: false,
    merlon: { width: 1.35, gap: 0.72, height: 0.95, sill: 1.05, shape: square, coping: true },
    crown: "corbels", roof: { shape: "cone", cover: "slate", pitch: 1.95, share: 0.75 }, gableSteps: 0, gallery: false,
    colors: { cloth: "#27456b", charge: "#d9c48a" },
  },
  south: {
    id: "south", title: "Southern sandstone", about: "Combed ashlar, square towers on battered feet, swallowtail merlons, striped arches, low barrel-tiled roofs",
    bond: bonds.ashlar, towers: "square", batter: [4.2, 1.0], arch: "round", striped: true,
    merlon: { width: 1.0, gap: 0.62, height: 1.35, sill: 0.95, shape: [[0, 1], [0.16, 0.99], [0.34, 0.84], [0.5, 0.56], [0.66, 0.84], [0.84, 0.99], [1, 1]], coping: false },
    crown: "arches", roof: { shape: "pyramid", cover: "barrel", pitch: 0.55, share: 0.4 }, gableSteps: 0, gallery: false,
    colors: { cloth: "#8d2f28", charge: "#e8d9b0" },
  },
  brick: {
    id: "brick", title: "Brick order castle", about: "Brick on fieldstone, pointed arches, saddle roofs between stepped gables, tiled wall walks",
    bond: bonds.brickwork, plinth: { height: 1.3, bond: bonds.field }, towers: "square", batter: [0.01, 0], arch: "pointed", striped: false,
    merlon: { width: 0.95, gap: 0.5, height: 0.95, sill: 1.0, shape: square, coping: true },
    crown: "none", roof: { shape: "saddle", cover: "tile", pitch: 1.35, share: 1 }, gableSteps: 4, gallery: true,
    colors: { cloth: "#e6dfcf", charge: "#23211f" },
  },
};

/** The three ages. A number between them works too. */
export const ages = { new: 0.06, weathered: 0.6, ruined: 1 } as const;
export type Age = keyof typeof ages;

/** Merlons fitted to an exact length: they start and end with one, and stretch until they fit. */
export function battlement(style: Style, from: number, to: number, walk: number): Point[] {
  const { width, gap, height, sill, shape } = style.merlon, length = to - from;
  const count = Math.max(1, Math.round((length + gap) / (width + gap))), k = length / (count * width + (count - 1) * gap);
  const points: Point[] = [];
  for (let i = 0; i < count; i++) {
    const a = from + i * (width + gap) * k, w = width * k, base = walk + sill;
    if (i) points.push([a, base]);
    for (const [s, t] of shape) points.push([a + s * w, base + t * height]);
    if (i < count - 1) points.push([a + w, base]);
  }
  return points;
}
/** Where the merlons of such a stretch stand. */
export function merlons(style: Style, from: number, to: number): [number, number][] {
  const { width, gap } = style.merlon, count = Math.max(1, Math.round((to - from + gap) / (width + gap))), k = (to - from) / (count * width + (count - 1) * gap);
  return Array.from({ length: count }, (_, i) => [from + i * (width + gap) * k, from + i * (width + gap) * k + width * k]);
}

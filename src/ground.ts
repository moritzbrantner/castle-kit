// Land to build on. A ground is a function from a place to a height, so a plan can carve into it.
import { noise3, smooth } from "./noise.ts";
import type { Point } from "./frame.ts";
import type { Ground } from "./plan.ts";

export const lands = ["level", "slope", "hill", "ridge"] as const;
export type Land = (typeof lands)[number];
const waves = (x: number, z: number, size: number, seed: number) => noise3(x / size, seed * 7.31, z / size, seed) - 0.5;

/** `rise` is the height of the hill or ridge, or the fall of a slope across a castle. */
export function land(kind: Land, seed: number, rise = 9): Ground {
  const far = (x: number, z: number) => {
    // Rolling country, with higher ground on the horizon.
    const d = Math.hypot(x, z), out = smooth(70, 260, d);
    return waves(x, z, 90, seed + 1) * 16 * out + waves(x, z, 34, seed + 2) * 3.2 * smooth(30, 110, d) + smooth(230, 620, d) * (24 + waves(x, z, 170, seed + 3) * 95);
  };
  const fine = (x: number, z: number) => waves(x, z, 17, seed + 4) * 1.1 + waves(x, z, 6.5, seed + 5) * 0.32;
  if (kind === "level") return (x, z) => far(x, z) + fine(x, z) * 0.35;
  if (kind === "slope") return (x, z) => far(x, z) + fine(x, z) + (rise * 0.5 * x) / Math.hypot(34, x * 0.8);
  if (kind === "hill") return (x, z) => { const d = Math.hypot(x * 0.92, z * 1.08) * (1 + waves(x, z, 60, seed + 6) * 0.42); return far(x, z) + fine(x, z) - rise + rise * (1 - smooth(24, 92, d)) + rise * 0.22 * (1 - smooth(0, 40, d)) + waves(x, z, 26, seed + 7) * 5 * smooth(34, 60, d) * (1 - smooth(80, 130, d)); };
  return (x, z) => { const d = Math.abs(z + Math.sin(x * 0.035 + seed) * 7) * (1 + waves(x, z, 45, seed + 6) * 0.3); return far(x, z) + fine(x, z) - rise + rise * (1 - smooth(13, 58, d)) * (1 - smooth(60, 150, Math.abs(x)) * 0.75) + Math.sin(x * 0.055 + seed) * 1.5; };
}

/** A road that leaves the gate and finds its way down: always forward, and rather along the slope than straight down it. */
export function road(ground: Ground, from: Point, way: Point, length = 150): Point[] {
  const path: Point[] = [from], step = 3;
  let angle = Math.atan2(way[1], way[0]);
  const ahead = angle;
  for (let done = 0; done < length; done += step) {
    const [x, z] = path[path.length - 1], here = ground(x, z);
    let best = angle, least = Infinity;
    for (let k = -5; k <= 5; k++) {
      const a = angle + k * 0.075, fall = (ground(x + Math.cos(a) * step * 2, z + Math.sin(a) * step * 2) - here) / (step * 2);
      const off = Math.atan2(Math.sin(a - ahead), Math.cos(a - ahead));
      const price = done < 9 ? Math.abs(k) : Math.max(0, Math.abs(fall) - 0.09) * 9 + Math.abs(k) * 0.05 + Math.max(0, Math.abs(off) - 1.25) * 6;
      if (price < least) { least = price; best = a; }
    }
    angle = best;
    path.push([x + Math.cos(angle) * step, z + Math.sin(angle) * step]);
  }
  return path;
}
export function toPath(path: readonly Point[], x: number, z: number) {
  let best = Infinity;
  for (let i = 1; i < path.length; i++) {
    const [ax, az] = path[i - 1], [bx, bz] = path[i], l = (bx - ax) ** 2 + (bz - az) ** 2, t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / l));
    best = Math.min(best, Math.hypot(x - ax - (bx - ax) * t, z - az - (bz - az) * t));
  }
  return best;
}

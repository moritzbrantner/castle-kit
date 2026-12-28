// A wall is laid out flat, in metres along (u), up (v) and out of the face (d).
// A frame bends that sheet into the world: a straight curtain, a round tower, a floor or a vault.
import * as THREE from "three";

export type Point = [number, number];
export type Frame = {
  at(u: number, v: number, d: number, out?: THREE.Vector3): THREE.Vector3;
  /** Metres along u. A closed frame meets itself there. */
  length: number;
  closed: boolean;
  /** How much longer u is at depth d than on the face: 1 on a straight wall. */
  spread(d: number): number;
};

/** How far a battered foot stands out at height v. `mitred`: the ends lean out with it, so that two faces meet at a corner. */
export type Batter = { height: number; reach: number; from: number; mitred?: boolean };
const lean = (b: Batter | undefined, v: number) => (b ? Math.max(0, 1 - (v - b.from) / b.height) * b.reach : 0);

/** A straight wall. Seen from outside, u runs from `a` on the left to `b` on the right. */
export function line(a: Point, b: Point, batter?: Batter): Frame {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const x = (b[0] - a[0]) / length, z = (b[1] - a[1]) / length;
  return {
    length, closed: false, spread: () => 1,
    at(u, v, d, out = new THREE.Vector3()) {
      const foot = d > -0.3 ? lean(batter, v) : 0, o = d + foot, w = batter?.mitred ? u + ((u / length) * 2 - 1) * foot : u;
      return out.set(a[0] + x * w - z * o, v, a[1] + z * w + x * o);
    },
  };
}

/** A round tower. `start` is the angle of u = 0, measured in the ground plane from +X towards +Z. */
export function ring(centre: Point, radius: number, start = 0, batter?: Batter): Frame {
  return {
    length: Math.PI * 2 * radius, closed: true, spread: (d) => (radius + d) / radius,
    at(u, v, d, out = new THREE.Vector3()) {
      const a = start - u / radius, r = radius + (d > -0.3 ? d + lean(batter, v) : d);
      return out.set(centre[0] + Math.cos(a) * r, v, centre[1] + Math.sin(a) * r);
    },
  };
}
export const ringU = (frame: { length: number }, radius: number, start: number, angle: number) => ((((start - angle) * radius) % frame.length) + frame.length) % frame.length;

/** A floor: u runs from `a` to `b`, v to the left of that seen from above, d is up. */
export function floor(a: Point, b: Point, height: (u: number, v: number) => number): Frame {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const x = (b[0] - a[0]) / length, z = (b[1] - a[1]) / length;
  return {
    length, closed: false, spread: () => 1,
    at: (u, v, d, out = new THREE.Vector3()) => out.set(a[0] + x * u + z * v, height(u, v) + d, a[1] + z * u - x * v),
  };
}

/** The underside of a barrel: u follows the arch from its left springing, v runs along the passage. */
export function vault(profile: (t: number) => { x: number; y: number; nx: number; ny: number }, length: number, place: (x: number, y: number, along: number, out: THREE.Vector3) => THREE.Vector3): Frame {
  return {
    length, closed: false, spread: () => 1,
    at(u, v, d, out = new THREE.Vector3()) {
      const p = profile(u / length);
      return place(p.x + p.nx * d, p.y + p.ny * d, v, out);
    },
  };
}

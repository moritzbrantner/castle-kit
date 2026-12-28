// Collects triangles per material, so that a wall of a thousand stones is one draw call.
import * as THREE from "three";
import type { Finish, Slot } from "./surface.ts";

class Buffer {
  position = new Float32Array(3 * 4096); normal = new Float32Array(3 * 4096); uv = new Float32Array(2 * 4096); color = new Uint8Array(4 * 4096);
  index: number[] = [];
  count = 0;
  reserve(extra: number) {
    const need = this.count + extra;
    if (need * 3 <= this.position.length) return;
    const size = Math.max(need, (this.position.length / 3) * 2);
    const grow = <T extends Float32Array | Uint8Array>(from: T, to: T) => { to.set(from); return to; };
    this.position = grow(this.position, new Float32Array(size * 3));
    this.normal = grow(this.normal, new Float32Array(size * 3));
    this.uv = grow(this.uv, new Float32Array(size * 2));
    this.color = grow(this.color, new Uint8Array(size * 4));
  }
}
export type Tint = readonly [number, number, number];
export const white: Tint = [1, 1, 1];
export const times = (a: Tint, k: number): Tint => [a[0] * k, a[1] * k, a[2] * k];
export const blend = (a: Tint, b: Tint, t: number): Tint => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

const e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), n = new THREE.Vector3();
export class Batch {
  readonly slots: Record<Slot, Buffer> = { stone: new Buffer(), wall: new Buffer(), works: new Buffer() };
  /** Far away: blocks keep sharp edges and roofs are laid in larger pieces. */
  coarse = false;
  /** Moves everything added while it is set. */
  matrix?: THREE.Matrix4;

  vertex(slot: Slot, p: THREE.Vector3, normal: THREE.Vector3, u: number, v: number, tint: Tint): number {
    const b = this.slots[slot], i = b.count;
    b.reserve(1);
    let { x, y, z } = p, { x: nx, y: ny, z: nz } = normal;
    if (this.matrix) {
      const m = this.matrix.elements;
      [x, y, z] = [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]];
      [nx, ny, nz] = [m[0] * nx + m[4] * ny + m[8] * nz, m[1] * nx + m[5] * ny + m[9] * nz, m[2] * nx + m[6] * ny + m[10] * nz];
      const l = Math.hypot(nx, ny, nz) || 1;
      nx /= l; ny /= l; nz /= l;
    }
    b.position.set([x, y, z], i * 3);
    b.normal.set([nx, ny, nz], i * 3);
    b.uv.set([u, v], i * 2);
    for (let k = 0; k < 3; k++) b.color[i * 4 + k] = Math.max(0, Math.min(255, Math.round(tint[k] * 255)));
    b.color[i * 4 + 3] = 255;
    b.count++;
    return i;
  }
  tri(slot: Slot, a: number, b: number, c: number) { this.slots[slot].index.push(a, b, c); }

  /** A flat face, counterclockwise from the front, with its own normal. */
  face(slot: Slot, points: THREE.Vector3[], uvs: readonly (readonly [number, number])[], tint: Tint | Tint[] = white) {
    n.set(0, 0, 0);
    for (let i = 1; i + 1 < points.length; i++) n.add(e1.subVectors(points[i], points[0]).cross(e2.subVectors(points[i + 1], points[0])));
    if (n.lengthSq() < 1e-16) return;
    n.normalize();
    const normal = n.clone(), many = Array.isArray(tint[0]);
    const ids = points.map((p, i) => this.vertex(slot, p, normal, uvs[i][0], uvs[i][1], many ? (tint as Tint[])[i] : tint as Tint));
    for (let i = 1; i + 1 < ids.length; i++) this.tri(slot, ids[0], ids[i], ids[i + 1]);
  }

  get triangles() { return Object.values(this.slots).reduce((sum, b) => sum + b.index.length / 3, 0); }

  /** One mesh per material that was used. */
  build(finish: Finish, name = ""): THREE.Group {
    const group = new THREE.Group();
    group.name = name;
    for (const slot of ["stone", "wall", "works"] as const) {
      const b = this.slots[slot];
      if (!b.index.length) continue;
      const g = new THREE.BufferGeometry();
      g.name = name ? `${name}-${slot}` : slot;
      g.setAttribute("position", new THREE.BufferAttribute(b.position.slice(0, b.count * 3), 3));
      g.setAttribute("normal", new THREE.BufferAttribute(b.normal.slice(0, b.count * 3), 3));
      g.setAttribute("uv", new THREE.BufferAttribute(b.uv.slice(0, b.count * 2), 2));
      g.setAttribute("color", new THREE.BufferAttribute(b.color.slice(0, b.count * 4), 4, true));
      g.setIndex(new THREE.BufferAttribute(b.count > 65535 ? new Uint32Array(b.index) : new Uint16Array(b.index), 1));
      const mesh = new THREE.Mesh(g, finish[slot]);
      mesh.name = g.name;
      group.add(mesh);
    }
    return group;
  }
}

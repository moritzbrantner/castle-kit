// The builders' yard beside a wall: stones that wait, stones half cut, sand and lime, timber, and a hoist.
import { random } from "@moritzbrantner/asset-kit-core";
import * as THREE from "three";
import { Batch, times, type Tint } from "../src/batch.ts";
import { weatherOf } from "../src/breach.ts";
import { block, stoneSkin, workSkin } from "../src/dress.ts";
import { beam } from "../src/roof.ts";
import { debris, heap, heapMesh, lump } from "../src/rubble.ts";
import type { Finish, StoneName } from "../src/surface.ts";

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

export function yard(finish: Finish, stone: StoneName, length: number) {
  const b = new Batch(), r = random("yard"), weather = weatherOf(0.1), clean = (p: THREE.Vector3, up: number) => times(weather(p, up, 0.5), 0.95), right = length / 2 + 0.9, left = -length / 2 - 0.8;
  const pole = (from: THREE.Vector3, to: THREE.Vector3, thick: number) => beam(b, from, to, [thick, thick], r(), "beam", [0.9, 0.87, 0.82]);
  // A stone fresh from the chisel, with crisp edges.
  const cut = (m: THREE.Matrix4, size: [number, number, number]) => { const pick = r(), tone = r.range(0.84, 1); block(b, m, size, 0.014, stoneSkin(stone, r() < 0.3 ? "trim" : "face", 0, pick), (p, up) => times(clean(p, up), tone)); };
  // Cut stones in courses, on bearers that keep them off the ground.
  const stack = (x: number, z: number, turn: number, rows: number[], size: [number, number, number]) => {
    const place = new THREE.Matrix4().makeRotationY(turn).setPosition(x, 0, z);
    for (const s of [-1, 1]) block(b, new THREE.Matrix4().makeTranslation(0, 0.045, s * size[2] * 0.62).premultiply(place), [rows[0] * (size[0] + 0.03) + 0.2, 0.09, 0.1], 0.012, workSkin("beam", r()));
    rows.forEach((n, row) => { for (let i = 0; i < n; i++) for (const d of [-1, 1]) {
      if (row === rows.length - 1 && r() < 0.3) continue;
      const m = new THREE.Matrix4().makeRotationY((r() - 0.5) * 0.07).setPosition((i - (n - 1) / 2) * (size[0] + 0.03), 0.09 + size[1] * (row + 0.5) + row * 0.004, d * (size[2] / 2 + 0.02)).premultiply(place);
      cut(m, [size[0] * r.range(0.9, 1), size[1] * 0.985, size[2] * r.range(0.92, 1)]);
    } });
  };
  stack(right + 1.3, 0.9, 0.12, [4, 3, 2], [0.6, 0.3, 0.42]);
  stack(right + 1.9, -1.6, -0.08, [4, 4, 3, 1], [0.55, 0.28, 0.4]);
  stack(left - 1.6, -0.9, 0.3, [3, 3, 2], [0.62, 0.32, 0.42]);
  // A banker: a block set up as a bench, with a stone on it that is being cut, and the chips round it.
  for (const [x, z, turn] of [[left - 0.9, 2.5, 0.5], [right + 0.5, 3.3, -0.35]] as const) {
    cut(new THREE.Matrix4().makeRotationY(turn).setPosition(x, 0.27, z), [0.74, 0.56, 0.6]);
    cut(new THREE.Matrix4().makeRotationY(turn + 0.12).setPosition(x + 0.02, 0.7, z), [0.6, 0.29, 0.4]);
    pole(V(x + 0.05, 0.875, z - 0.13), V(x + 0.26, 0.875, z + 0.06), 0.035);
    for (let i = 0; i < 90; i++) { const a = r() * 7, d = 0.35 + 0.9 * r() ** 1.6, s = 0.02 + 0.07 * r() ** 2; lump(b, new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(r() - 0.5, r() * 7, r() - 0.5)).setPosition(x + Math.cos(a) * d, s * 0.2, z + Math.sin(a) * d), [s * 1.7, s * 0.6, s], stone, r.int(0, 1e6), clean); }
  }
  // Sand and rubble for the heart of the wall.
  const pile = (x: number, z: number, volume: number, tint: Tint, stones: boolean) => {
    const h = heap({ x0: x - 2.4, x1: x + 2.4, z0: z - 2.4, z1: z + 2.4 }, 0.16, () => 0, [{ x, z, volume }, { x: x + 0.35, z: z + 0.2, volume: volume * 0.4 }], { slope: 0.62 });
    heapMesh(b, h, stone, () => tint, `yard/${x}`);
    if (stones) debris(b, h, stone, clean, `yard/${x}`, { perMetre: 60, most: 700 });
  };
  pile(left - 3.4, 1.0, 0.55, [1.0, 0.86, 0.62], false);
  pile(right + 3.9, 2.6, 0.7, [0.6, 0.57, 0.52], true);
  // The mortar trough, with a rake across it.
  const tx = left - 2.5, tz = 3.2;
  for (const s of [-1, 1]) { block(b, new THREE.Matrix4().makeTranslation(tx, 0.16, tz + s * 0.44), [1.7, 0.3, 0.05], 0.008, workSkin("plank", r())); block(b, new THREE.Matrix4().makeRotationY(Math.PI / 2).setPosition(tx + s * 0.83, 0.16, tz), [0.86, 0.3, 0.05], 0.008, workSkin("plank", r())); }
  block(b, new THREE.Matrix4().makeTranslation(tx, 0.1, tz), [1.62, 0.18, 0.84], 0.01, workSkin("plaster", 0.3), () => [0.86, 0.84, 0.78]);
  pole(V(tx - 0.2, 0.24, tz - 0.1), V(tx + 0.75, 0.62, tz + 1.05), 0.04);
  // Timber for the centring.
  for (let row = 0; row < 3; row++) for (let i = 0; i < 5 - row; i++) { const z = -3.6 + (i + row / 2) * 0.24, y = 0.12 + row * 0.2; pole(V(right + 0.3 + r() * 0.2, y, z), V(right + 3.6 + r() * 0.4, y, z), 0.19); }
  // Shear legs with a stone in the lewis.
  const hx = right + 0.15, hz = 0.75, top = V(hx - 0.35, 5.3, hz - 0.35);
  pole(V(hx - 0.2, 0, hz + 1.25), top.clone().add(V(0, 0.25, -0.05)), 0.15);
  pole(V(hx + 1.0, 0, hz - 1.35), top.clone().add(V(0.02, 0.25, 0.05)), 0.15);
  pole(V(hx + 1.9, 0, hz + 0.6), top.clone().add(V(-0.05, 0.12, 0)), 0.13);
  pole(V(hx + 0.12, 1.05, hz + 0.93), V(hx + 0.8, 1.05, hz - 0.82), 0.12);
  const rope = (from: THREE.Vector3, to: THREE.Vector3) => beam(b, from, to, [0.028, 0.028], 0.5, "rope", [0.9, 0.85, 0.75]);
  block(b, new THREE.Matrix4().makeTranslation(top.x, top.y - 0.32, top.z), [0.16, 0.34, 0.12], 0.03, workSkin("beam", 0.4));
  rope(top, top.clone().setY(top.y - 0.2));
  const hang = V(top.x, 2.75, top.z);
  rope(top.clone().setY(top.y - 0.45), hang);
  rope(top.clone().add(V(0.06, -0.45, 0.02)), V(hx + 0.42, 1.12, hz + 0.1));
  for (const s of [-1, 1]) rope(hang, hang.clone().add(V(s * 0.25, -0.3, 0)));
  cut(new THREE.Matrix4().makeRotationY(0.4).setPosition(hang.x, hang.y - 0.45, hang.z), [0.62, 0.32, 0.42]);
  return b.build(finish, "yard");
}

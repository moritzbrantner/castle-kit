// Shared by the three tests of levels, one for each style, so that they can run side by side.
import { expect, test } from "bun:test";
import { reduce } from "@moritzbrantner/asset-kit-core";
import * as THREE from "three";
import { entries } from "../src/pieces.ts";
import { atlases, plain, type Slot, type StoneName } from "../src/surface.ts";

// Eight layers from the foot to the top, and in each what looks up or down, left, right, back and front.
const BANDS = 8, SIDES = 5;
type Look = { bands: { area: number; colour: THREE.Vector3 }[]; triangles: number };

/** What a level looks like from far away: the average colour of each layer from its foot to its top, seen from each side. */
function look(model: THREE.Object3D, stone: StoneName, box: THREE.Box3): Look {
  const bands = Array.from({ length: BANDS * SIDES }, () => ({ area: 0, colour: new THREE.Vector3() })), step = (box.max.y - box.min.y) / BANDS;
  let triangles = 0;
  const p = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()], e = new THREE.Vector3(), tint = new THREE.Vector3(), one = new THREE.Vector3();
  model.updateMatrixWorld(true);
  model.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const { position, uv, color } = mesh.geometry.attributes, index = mesh.geometry.index!, name = (mesh.material as THREE.Material).name, slot: Slot = name === "castle-works" ? "works" : name.includes("-wall-") ? "wall" : "stone";
    const atlas = slot === "works" ? atlases.works : atlases.stone[stone], cells = Object.entries(atlas.cells).flatMap(([group, list]) => list.map((c) => ({ group, uv: c.uv, mean: c.mean })));
    let last = cells[0];
    for (let i = 0; i < index.count; i += 3) {
      const ids = [index.getX(i), index.getX(i + 1), index.getX(i + 2)], u = ids.reduce((n, k) => n + uv.getX(k) / 3, 0), v = ids.reduce((n, k) => n + uv.getY(k) / 3, 0);
      let group = "wall", mean = atlases.wall[stone].mean;
      if (slot !== "wall") {
        const x = u - Math.floor(u), y = v - Math.floor(v), holds = (c: typeof last) => x >= c.uv[0] && x <= c.uv[2] && y >= c.uv[1] && y <= c.uv[3];
        if (!holds(last)) last = cells.find(holds) ?? last;
        ({ group, mean } = last);
      }
      // Mortar lies behind the stones.
      if (group === "mortar") continue;
      ids.forEach((k, j) => p[j].fromBufferAttribute(position as THREE.BufferAttribute, k).applyMatrix4(mesh.matrixWorld));
      const y = (p[0].y + p[1].y + p[2].y) / 3, n = p[1].sub(p[0]).cross(e.subVectors(p[2], p[0])), area = n.length() / 2, ax = Math.abs(n.x), az = Math.abs(n.z);
      const side = Math.abs(n.y) > Math.max(ax, az) ? 0 : ax > az ? (n.x > 0 ? 1 : 2) : n.z > 0 ? 3 : 4, band = bands[Math.min(BANDS - 1, Math.max(0, Math.floor((y - box.min.y) / step))) * SIDES + side];
      tint.set(0, 0, 0);
      for (const k of ids) tint.add(one.set(color.getX(k), color.getY(k), color.getZ(k)));
      band.area += area;
      band.colour.addScaledVector(tint.multiply(one.set(mean[0], mean[1], mean[2])), area / 3);
      triangles++;
    }
  });
  for (const b of bands) b.colour.divideScalar(b.area || 1);
  return { bands, triangles };
}
const eye = (x: number) => Math.max(0, x) ** (1 / 2.2);
/** How far two colours lie apart, from 0 to 1, as shown on a screen. */
const apart = (a: THREE.Vector3, b: THREE.Vector3) => Math.max(...(["x", "y", "z"] as const).map((k) => Math.abs(eye(a[k]) - eye(b[k]))));

export function levelsKeepTheirColours(stone: StoneName) {
  for (const { key, style, make } of entries().filter((e) => e.style.id === stone && e.family !== "Castles")) test(`${key} keeps its colours at every distance`, async () => {
    const made = await make(plain(stone)), levels = (made.levels ?? []).map((l) => l.model);
    for (const { share } of made.reduce ?? []) levels.push(await reduce(made.model, share, 0.02));
    // Only pieces that are small or come in single stones have one level.
    expect(levels.length).toBe(/sample|fracture|fallen/.test(key) ? 0 : 1);
    const box = new THREE.Box3().setFromObject(made.model), near = look(made.model, style.id, box), whole = near.bands.reduce((n, b) => n + b.area, 0);
    for (const model of levels) {
      const far = look(model, stone, box), worst = near.bands.map((b, k) => (b.area > whole * 0.02 ? apart(b.colour, far.bands[k].colour) : 0));
      if (process.env.SHOW) console.log(key, [0, 1, 2, 3, 4].map((side) => Math.max(...worst.filter((_, i) => i % SIDES === side)).toFixed(3)).join(" "), near.triangles, far.triangles);
      expect(Math.max(...worst)).toBeLessThan(0.07);
    }
  }, 60_000);
}

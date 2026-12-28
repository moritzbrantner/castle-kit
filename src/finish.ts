// The kit's own textures as materials, read from disk. A browser takes the same materials from any piece it has loaded.
import * as THREE from "three";
import { type Finish, material, materialName, type Slot, type StoneName, textureFiles } from "./surface.ts";

const kept = new Map<string, Promise<THREE.Texture>>();
function texture(file: string) {
  let result = kept.get(file);
  if (!result) kept.set(file, result = (async () => {
    const t = new THREE.Texture();
    t.name = file.replace(".ktx2", "");
    t.userData.image = { bytes: new Uint8Array(await Bun.file(new URL(`../assets/textures/${file}`, import.meta.url)).arrayBuffer()), mimeType: "image/ktx2" };
    return t;
  })());
  return result;
}
export async function readFinish(stone: StoneName): Promise<Finish> {
  const make = async (slot: Slot) => material(materialName(slot, stone), await Promise.all(textureFiles(slot, stone).map(texture)));
  return { stone: await make("stone"), wall: await make("wall"), works: await make("works") };
}
/** The finish of a loaded piece. It has to hold all three materials. */
export function finishFrom(object: THREE.Object3D): Finish {
  const found: Partial<Finish> = {};
  object.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
    if (!m) return;
    const slot = m.name.startsWith("castle-stone") ? "stone" : m.name.startsWith("castle-wall") ? "wall" : m.name === "castle-works" ? "works" : undefined;
    if (slot) found[slot] ??= m;
  });
  for (const slot of ["stone", "wall", "works"] as const) if (!found[slot]) throw new Error(`This piece has no ${slot} material`);
  return found as Finish;
}

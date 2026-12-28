// The kit's finishes: which cell of which atlas a stone, plank or slate wears, and how age changes the choice.
import * as THREE from "three";
import data from "../assets/atlas.json";

export type StoneName = "north" | "south" | "brick";
export type Slot = "stone" | "wall" | "works";
/** The three materials a whole castle is drawn with. */
export type Finish = Record<Slot, THREE.Material>;

export type Cell = { uv: number[]; size: number[]; relief?: number[][]; /** Average colour in linear light. */ mean: number[] };
type Atlas = { size: number[]; cells: Record<string, Cell[]> };
export const atlases = data as unknown as { stone: Record<StoneName, Atlas>; wall: Record<StoneName, { metres: [number, number]; mean: number[] }>; works: Atlas };

export const cell = (atlas: Atlas, group: string, pick: number): Cell => {
  const list = atlas.cells[group];
  if (!list) throw new Error(`The atlas has no ${group}`);
  return list[Math.min(list.length - 1, Math.floor(pick * list.length))];
};

/** Texture files of a finish, relative to `assets/textures`. */
export const textureFiles = (slot: Slot, stone: StoneName) => (["color", "normal", "orm"] as const).map((map) => `${slot === "works" ? "works" : `${slot}-${stone}`}-${map}.ktx2`);

/** Build one material from its three maps. */
export function material(name: string, [color, normal, orm]: THREE.Texture[], options: { normalScale?: number } = {}) {
  for (const t of [color, normal, orm]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.flipY = false; t.anisotropy = 8; }
  color.colorSpace = THREE.SRGBColorSpace;
  const result = new THREE.MeshStandardMaterial({ name, map: color, normalMap: normal, roughnessMap: orm, metalnessMap: orm, aoMap: orm, roughness: 1, metalness: 1, vertexColors: true });
  result.normalScale.setScalar(options.normalScale ?? 1);
  return result;
}
export const materialName = (slot: Slot, stone: StoneName) => (slot === "works" ? "castle-works" : `castle-${slot}-${stone}`);

/** Plain stand-ins with the right names, for tests and for measuring. */
export const plain = (stone: StoneName = "north"): Finish => {
  const make = (slot: Slot) => new THREE.MeshStandardMaterial({ name: materialName(slot, stone), vertexColors: true });
  return { stone: make("stone"), wall: make("wall"), works: make("works") };
};

import type { Control, Stage } from "@moritzbrantner/asset-kit-core/stage";
import { finishFrom } from "../src/finish.ts";
import { ages, type Style, styles } from "../src/style.ts";
import type { Finish, StoneName } from "../src/surface.ts";

const open = new Map<string, Promise<Finish>>();
/** The materials of one style, taken from a piece of the kit. */
export function finishOf(stage: Stage, id: string) {
  let finish = open.get(id);
  if (!finish) open.set(id, finish = stage.load(`${id}-masonry-sample`).then(({ scene }) => { const f = finishFrom(scene); for (const m of Object.values(f)) (m as { envMapIntensity?: number }).envMapIntensity = 1; return f; }));
  return finish;
}
export const styleOf = (id: unknown): Style => styles[id as StoneName] ?? styles.north;
export const styleChoice = (value: StoneName = "north"): Control => ({ key: "style", label: "Style", type: "choice", options: Object.values(styles).map((s) => ({ value: s.id, label: s.title })), value });
export const ageChoice = (value: keyof typeof ages = "weathered"): Control => ({ key: "age", label: "Age", type: "choice", options: [{ value: "new", label: "New" }, { value: "weathered", label: "Weathered" }, { value: "ruined", label: "Ruined" }], value });
export const ageOf = (id: unknown) => ages[id as keyof typeof ages] ?? ages.weathered;

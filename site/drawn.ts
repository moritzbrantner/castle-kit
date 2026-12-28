// The planning scene: corners that can be moved, and guards who walk the way the plan promises.
import type { Built, Stage, Values, View } from "@moritzbrantner/asset-kit-core/stage";
import * as THREE from "three";
import { wave } from "../src/castle.ts";
import type { Point } from "../src/frame.ts";
import { drawOutline, type Ground } from "../src/plan.ts";
import { reach, type Walkway } from "../src/route.ts";
import { estate } from "./estate.ts";
import { finishOf, styleOf } from "./shop.ts";

const shapes: Record<string, Point[]> = {
  triangle: [[0, 30], [-31, -21], [31, -21]],
  long: [[-40, 13], [40, 13], [36, -15], [-37, -17]],
  bent: [[-31, 24], [30, 26], [31, -2], [3, -7], [2, -29], [-30, -27]],
};
/** Corners a visitor has moved, for as long as the outline and the seed stay the same. */
let moved: { of: string; corners: Point[] } | undefined;

/** A round that starts in the field, takes in every wall walk by the nearest next one, and comes back. */
export function round(ways: Walkway[]): THREE.Vector3[] {
  const left = new Set(ways.flatMap((w) => [w.from, w.to]).filter((n) => n.startsWith("walk-"))), path: THREE.Vector3[] = [], length = (p: THREE.Vector3[]) => p.reduce((n, q, i) => (i ? n + q.distanceTo(p[i - 1]) : 0), 0);
  let at = "field";
  while (left.size) {
    const found = reach(ways, at), next = [...left].filter((n) => found.has(n)).sort((a, b) => length(found.get(a)!) - length(found.get(b)!))[0];
    if (!next) break;
    path.push(...found.get(next)!);
    left.delete(next);
    at = next;
  }
  path.push(...(reach(ways, at).get("field") ?? []));
  return path.filter((p, i) => !i || p.distanceTo(path[i - 1]) > 0.02);
}
function ribbon(path: THREE.Vector3[]) {
  const position: number[] = [], index: number[] = [];
  for (let i = 0; i + 1 < path.length; i++) {
    const a = path[i], b = path[i + 1], l = Math.hypot(b.x - a.x, b.z - a.z);
    if (l < 0.02) continue;
    const x = (-(b.z - a.z) / l) * 0.11, z = ((b.x - a.x) / l) * 0.11, n = position.length / 3;
    for (const p of [a, b]) for (const s of [-1, 1]) position.push(p.x + x * s, p.y + 0.07, p.z + z * s);
    index.push(n, n + 1, n + 3, n, n + 3, n + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  g.setIndex(index);
  const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ name: "way", color: new THREE.Color(2.4, 0.95, 0.2), side: THREE.DoubleSide }));
  mesh.userData.guide = true;
  return mesh;
}

export async function drawPlan(stage: Stage, v: Values, ground: Ground, linked?: View): Promise<Built> {
  const style = styleOf(v.style), seed = Number(v.seed), shape = String(v.shape), of = `${shape}/${seed}`, finish = await finishOf(stage, style.id);
  const drawn = () => (shapes[shape] ?? drawOutline(seed, 33)).map((p): Point => [...p]);
  const asked = new URLSearchParams(location.hash.split("?")[1]).get("corners")?.split("_").map((c) => c.split(",").map(Number) as Point);
  if (asked && asked.length > 2 && asked.every((p) => p.length === 2 && p.every(Number.isFinite))) moved = { of, corners: asked };
  const view: View = linked ?? { position: [40, 44, 58], target: [0, 4, 2], fov: 38 };
  const make = (outline: Point[]) => estate(stage, finish, { style, seed, outline, age: 0.4, detail: 0, ground, wallHeight: Number(v.wall), blades: 0, view: () => view });
  let corners = moved?.of === of ? moved.corners : drawn(), problem = "", made: Awaited<ReturnType<typeof make>>;
  try { made = await make(corners); } catch (e) {
    problem = e instanceof Error ? e.message : String(e);
    moved = undefined;
    made = await make(corners = drawn());
  }
  const { castle: c, object } = made, path = round(c.walkways), along = [0];
  for (let i = 1; i < path.length; i++) along.push(along[i - 1] + path[i].distanceTo(path[i - 1]));
  const whole = along.at(-1) ?? 0, line = ribbon(path);
  line.visible = Boolean(v.route);
  object.add(line);
  const keys = ["siege-garrison.person.guard", "siege-garrison.person.archer"], guards = await Promise.all(Array.from({ length: 7 }, async (_, i) => {
    const { scene, clips } = await stage.load(keys[i % 2]), mixer = new THREE.AnimationMixer(scene), clip = clips.find((x) => x.name === "walk") ?? clips[0];
    mixer.clipAction(clip).play();
    object.add(scene);
    return { scene, mixer, clip };
  }));
  const STEP = 1.35;
  return {
    object, camera: view,
    set(next) { line.visible = Boolean(next.route); },
    dispose: made.dispose,
    sample(t, camera) {
      made.sample(camera);
      wave(c.flags, t);
      made.gate?.turn(made.gate.mechanism.turns);
      guards.forEach(({ scene, mixer, clip }, i) => {
        scene.visible = whole > 1;
        if (!scene.visible) return;
        const s = (t * STEP + (i * whole) / guards.length) % whole;
        let k = along.findIndex((a) => a > s);
        k = Math.max(1, k);
        const a = path[k - 1], b = path[k], f = (s - along[k - 1]) / Math.max(1e-6, along[k] - along[k - 1]);
        scene.position.lerpVectors(a, b, f);
        // They look a little ahead, so that they do not snap round corners.
        let j = k;
        while (j < path.length - 1 && along[j] < s + 0.7) j++;
        if (Math.hypot(path[j].x - scene.position.x, path[j].z - scene.position.z) > 0.05) scene.rotation.y = Math.atan2(path[j].x - scene.position.x, path[j].z - scene.position.z);
        mixer.setTime((t + i * 0.37) % clip.duration);
      });
    },
    pick(hit) {
      if (hit.object.name !== "land") return;
      const p: Point = [Math.round(hit.point.x * 10) / 10, Math.round(hit.point.z * 10) / 10], far = corners.map((q) => Math.hypot(q[0] - p[0], q[1] - p[1])), i = far.indexOf(Math.min(...far));
      if (Math.hypot(...p) > 62) return;
      moved = { of, corners: corners.map((q, k) => (k === i ? p : q)) };
      dispatchEvent(new HashChangeEvent("hashchange"));
      return true;
    },
    facts() {
      const walks = new Set(c.walkways.flatMap((w) => [w.from, w.to]).filter((n) => n.startsWith("walk-"))), found = reach(c.walkways), length = c.plan.curtains.reduce((n, w) => n + w.u1 - w.u0, 0), steps = c.plan.curtains.reduce((n, w) => n + w.stretches.length - 1, 0);
      return { ...(problem ? { "Cannot be built": problem } : {}), Corners: corners.length, "Curtain wall": `${length.toFixed(0)} m`, "Steps in the walls": steps, "Wall walks reached from the gate": `${[...walks].filter((w) => found.has(w)).length} of ${c.plan.curtains.length}`, "One round": `${whole.toFixed(0)} m` };
    },
  };
}

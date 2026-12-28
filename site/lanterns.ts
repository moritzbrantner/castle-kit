// Lanterns that are carried along a path, each with its warm light on the stones around it.
import * as THREE from "three";
import { Batch } from "../src/batch.ts";
import { block, workSkin } from "../src/dress.ts";
import type { Finish } from "../src/surface.ts";

const STEP = 1.35, WIDE = 0.2, TALL = 0.3, FLAME = -0.16 - TALL / 2;

/** An iron frame with a hipped cap and a ring. The origin is the point it hangs from. */
function frame(finish: Finish) {
  const b = new Batch(), iron = (x: number, y: number, z: number, size: [number, number, number], taper = 1) =>
    block(b, new THREE.Matrix4().makeTranslation(x, y, z), size, 0.003, workSkin("iron", (x + z + 1) / 2), undefined, (p) => { if (p.y > 0) { p.x *= taper; p.z *= taper; } });
  const foot = -0.16 - TALL;
  iron(0, foot - 0.015, 0, [WIDE + 0.05, 0.03, WIDE + 0.05]);
  iron(0, foot + TALL + 0.012, 0, [WIDE + 0.05, 0.024, WIDE + 0.05]);
  iron(0, foot + TALL + 0.07, 0, [WIDE + 0.03, 0.095, WIDE + 0.03], 0.3);
  for (const x of [-1, 1]) for (const z of [-1, 1]) iron((x * WIDE) / 2, foot + TALL / 2, (z * WIDE) / 2, [0.018, TALL, 0.018]);
  for (const s of [-1, 1]) { iron((s * WIDE) / 2, foot + TALL / 2, 0, [0.01, TALL, 0.01]); iron(0, foot + TALL / 2, (s * WIDE) / 2, [0.01, TALL, 0.01]); }
  const group = b.build(finish, "lantern"), ring = new THREE.Mesh(new THREE.TorusGeometry(0.042, 0.007, 8, 20), new THREE.MeshStandardMaterial({ color: "#2a2826", metalness: 0.9, roughness: 0.5 }));
  ring.position.y = -0.03;
  group.add(ring);
  return group;
}
/** The shine round a flame, as an eye or a lens sees it. */
function shine() {
  const canvas = document.createElement("canvas"), c = canvas.getContext("2d")!, g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
  canvas.width = canvas.height = 128;
  for (const [at, a] of [[0, 1], [0.06, 0.75], [0.16, 0.26], [0.4, 0.07], [1, 0]]) g.addColorStop(at, `rgba(255,255,255,${a})`);
  c.fillStyle = g;
  c.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(canvas);
}

export function lanterns(path: THREE.Vector3[], finish: Finish, count = 7) {
  const object = new THREE.Group(), along = [0], a = new THREE.Vector3(), b = new THREE.Vector3();
  for (let i = 1; i < path.length; i++) along.push(along[i - 1] + path[i].distanceTo(path[i - 1]));
  const length = along.at(-1) ?? 0, model = frame(finish), warm = new THREE.Color(1, 0.55, 0.2);
  const glass = new THREE.BoxGeometry(WIDE - 0.02, TALL, WIDE - 0.02).translate(0, FLAME, 0), lit = new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 2.7, 0.95) });
  const glow = new THREE.SpriteMaterial({ map: shine(), color: warm.clone().multiplyScalar(2.2), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
  // The shine lies in front of the frame, wherever the viewer is.
  glow.onBeforeCompile = (shader) => { shader.vertexShader = shader.vertexShader.replace("gl_Position = projectionMatrix * mvPosition;", "mvPosition.z += 0.35;\n\tgl_Position = projectionMatrix * mvPosition;"); };
  const carried = length > 1 ? Array.from({ length: count }, () => {
    const one = new THREE.Group(), lamp = new THREE.PointLight(warm, 26, 11, 1.8), halo = new THREE.Sprite(glow);
    halo.position.y = lamp.position.y = FLAME;
    halo.scale.setScalar(2.6);
    one.add(model.clone(), new THREE.Mesh(glass, lit), lamp, halo);
    one.traverse((o) => { o.userData.guide = true; });
    object.add(one);
    return one;
  }) : [];
  /** The place after so many metres of the round. */
  const at = (s: number, out: THREE.Vector3) => {
    const m = ((s % length) + length) % length, k = Math.max(1, along.findIndex((x) => x > m));
    return out.lerpVectors(path[k - 1], path[k], (m - along[k - 1]) / Math.max(1e-6, along[k] - along[k - 1]));
  };
  return {
    object, length,
    sample(t: number) {
      carried.forEach((one, i) => {
        const s = t * STEP + (i * length) / count;
        at(s, a);
        // It looks a little ahead and behind, so that it does not snap round corners or jump up the steps.
        at(s + 0.35, b).add(at(s - 0.35, one.position)).multiplyScalar(0.5);
        one.position.lerp(a, 0.3).lerp(b, 0.7);
        one.position.y += 1.25 + 0.025 * Math.cos((s / 0.7) * Math.PI * 2);
        at(s + 0.5, b).sub(a);
        one.rotation.set(0.12 * Math.sin((s / 1.4) * Math.PI * 2), Math.hypot(b.x, b.z) > 0.05 ? Math.atan2(b.x, b.z) : 0, 0, "YXZ");
      });
    },
  };
}

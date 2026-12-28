// Dust from broken mortar: soft puffs that burst out, hang and settle. Each follows from the time alone.
import { random } from "@moritzbrantner/asset-kit-core";
import * as THREE from "three";

let picture: THREE.CanvasTexture | undefined;
function puff() {
  if (picture) return picture;
  const size = 128, canvas = document.createElement("canvas"), r = random("puff");
  canvas.width = canvas.height = size;
  const c = canvas.getContext("2d")!;
  for (let i = 0; i < 90; i++) {
    const a = r() * 7, d = r() ** 0.8 * 34, x = 64 + Math.cos(a) * d, y = 64 + Math.sin(a) * d, s = r.range(8, 26) * (1 - d / 60), g = c.createRadialGradient(x, y, 0, x, y, s), k = Math.round(r.range(205, 255));
    g.addColorStop(0, `rgba(${k},${k},${k},0.16)`);
    g.addColorStop(1, `rgba(${k},${k},${k},0)`);
    c.fillStyle = g;
    c.fillRect(0, 0, size, size);
  }
  return picture = new THREE.CanvasTexture(canvas);
}
export function dust({ at, size, start, seed }: { at: THREE.Vector3; size: number; start: number; seed: number }) {
  const r = random(`dust/${seed}`), object = new THREE.Group(), material = () => new THREE.SpriteMaterial({ map: puff(), color: "#cfc4b2", transparent: true, depthWrite: false });
  const puffs = Array.from({ length: 46 }, (_, i) => {
    const s = new THREE.Sprite(material()), a = r() * Math.PI * 2, low = i % 3 === 0, delay = low ? 0.5 + r() * 0.9 : r() * 0.25;
    s.userData.guide = true;
    object.add(s);
    return { s, delay, from: at.clone().add(new THREE.Vector3((r() - 0.5) * size * 1.6, low ? -at.y + 0.3 : (r() - 0.5) * size, r.range(-1.8, 0.6))), way: new THREE.Vector3(Math.cos(a) * r.range(0.8, 2.6), r.range(0.1, 1.2), (r() < 0.65 ? 1 : -1) * r.range(0.8, 3.4)), life: r.range(2.2, 5.5), big: r.range(1.2, 2.9) * (0.6 + size * 0.4), turn: r() * 7, strong: r.range(0.25, 0.6) };
  });
  return {
    object,
    sample(time: number, _camera?: THREE.Camera) {
      for (const p of puffs) {
        const t = time - start - p.delay, k = t / p.life;
        p.s.visible = k > 0 && k < 1;
        if (!p.s.visible) continue;
        const run = (1 - Math.exp(-t * 1.6)) / 1.6;
        p.s.position.copy(p.from).addScaledVector(p.way, run).setY(Math.max(0.35, p.from.y + p.way.y * run - 0.12 * t * t * (p.from.y > 1 ? 1 : 0.1)));
        p.s.scale.setScalar(p.big * (0.35 + 1.1 * Math.sqrt(k)));
        p.s.material.opacity = p.strong * Math.min(1, t * 6) * (1 - k) ** 1.4;
        p.s.material.rotation = p.turn + t * 0.12;
      }
    },
  };
}

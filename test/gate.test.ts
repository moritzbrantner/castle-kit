import { describe, expect, test } from "bun:test";
import * as THREE from "three";
import { gate, mechanism, run, tangent } from "../src/gate.ts";
import { plain } from "../src/surface.ts";

const spec = { stone: "north", width: 3, height: 4.1, bridge: 4.8, loft: 7 } as const;
const m = mechanism(spec), steps = Array.from({ length: 33 }, (_, i) => (m.turns * i) / 32);

describe("the working gate", () => {
  test("a tangent touches both circles at a right angle to their radii", () => {
    for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const) {
      const A = { at: [0, 0] as [number, number], r: 0.3, way: a }, B = { at: [2, 1] as [number, number], r: 0.5, way: b }, l = tangent(A, B);
      for (const [c, p] of [[A, l.from], [B, l.to]] as const) {
        const q = [p[0] - c.at[0], p[1] - c.at[1]];
        expect(Math.hypot(...q)).toBeCloseTo(c.r, 9);
        expect(q[0] * l.t[0] + q[1] * l.t[1]).toBeCloseTo(0, 9);
        // The chain leaves in the direction in which the circle turns.
        expect(Math.sign(q[0] * l.t[1] - q[1] * l.t[0])).toBe(c.way);
      }
    }
  });
  test("the free run is one unbroken curve", () => {
    const path = run(m.tip(0.4), [m.A, m.B, m.C, { at: m.drum, r: m.rBridge, way: 1 }]);
    let end = m.tip(0.4);
    for (const leg of path.legs) {
      const a = leg.at(0).p, b = leg.at(leg.length).p;
      expect(Math.hypot(a[0] - end[0], a[1] - end[1])).toBeLessThan(1e-9);
      end = b;
    }
  });
  test("closed is closed and open is open", () => {
    const shut = m.pose(0), open = m.pose(m.turns);
    expect(shut.lift).toBe(0);
    expect(shut.angle).toBeCloseTo(Math.PI / 2, 5);
    expect(open.lift).toBeCloseTo(spec.height, 9);
    expect(open.angle).toBeCloseTo(0, 5);
  });
  test("what the drum winds in, the chain loses outside", () => {
    for (const phi of steps) expect(m.free(m.bridgeAngle(phi), m.rBridge) - m.rBridge * phi).toBeCloseTo(m.free(Math.PI / 2, m.rBridge), 6);
  });
  test("every link keeps its distance to the next, on the sheaves, in the air and on the drum", () => {
    const g = gate(spec, plain()), a = new THREE.Vector3(), b = new THREE.Vector3();
    for (const phi of steps) {
      g.turn(phi);
      for (const c of g.chains) for (let i = 1; i < c.links.length; i++) {
        const d = a.setFromMatrixPosition(c.links[i - 1]).distanceTo(b.setFromMatrixPosition(c.links[i]));
        // A chord across a sheave is a little shorter than the chain on it. The thin axle bends it most.
        expect(d).toBeGreaterThan(c.name === "weight-chain" ? 0.095 : 0.123);
        expect(d).toBeLessThan(0.1325);
      }
    }
  });
  test("wound links turn with the drum and do not slide on it", () => {
    const g = gate(spec, plain()), before = new Map<string, THREE.Vector3>(), p = new THREE.Vector3(), back = new THREE.Matrix4();
    for (const phi of [5, 6.3, 7.9]) {
      g.turn(phi);
      const drum = g.object.getObjectByName("drum")!;
      drum.updateMatrix();
      back.copy(drum.matrix).invert();
      for (const c of g.chains) c.links.forEach((l, i) => {
        if ((i + 0.5) * 0.13 < Math.max(c.free(5), c.free(6.3), c.free(7.9)) + 0.05) return;
        p.setFromMatrixPosition(l).applyMatrix4(back);
        const old = before.get(`${c.name}${i}`);
        if (old) expect(p.distanceTo(old)).toBeLessThan(0.004);
        before.set(`${c.name}${i}`, p.clone());
      });
    }
    expect(before.size).toBeGreaterThan(20);
  });
  test("the bridge's own eye stays on the end of its chain", () => {
    const g = gate(spec, plain());
    for (const phi of steps) {
      g.turn(phi);
      g.object.updateMatrixWorld(true);
      const eye = g.object.getObjectByName("bridge")!.localToWorld(new THREE.Vector3(m.chainX, 0.14, m.eyeAt)), first = new THREE.Vector3().setFromMatrixPosition(g.chains.find((c) => c.name === "bridge-chain-right")!.links[0]);
      expect(eye.distanceTo(first)).toBeCloseTo(0.065, 3);
    }
  });
  test("the crank turns four times as fast, and staves meet pegs in the gaps", () => {
    expect(m.pose(3).pinion).toBe(-12);
    const pegs = 40, staves = pegs / m.ratio, rp = 0.5 / m.ratio, z = -0.5 - rp - 0.012;
    for (let phi = 0; phi < 0.4; phi += 0.01) {
      let near = 1;
      for (let k = 0; k < pegs; k++) for (let j = 0; j < staves; j++) {
        // The middle of a peg's working part, and a stave.
        const a = (k / pegs) * 2 * Math.PI + phi, c = (j / staves) * 2 * Math.PI + m.pose(phi).pinion;
        near = Math.min(near, Math.hypot(Math.cos(a) * 0.52 - Math.cos(c) * rp, Math.sin(a) * 0.52 - (z + Math.sin(c) * rp)));
      }
      expect(near).toBeGreaterThan(0.017 + 0.012);
      expect(near).toBeLessThan(0.06);
    }
  });
  test("the counterweight leaves the gate with the same energy open and closed", () => {
    const height = (phi: number) => { const p = m.pose(phi); return m.mGrille * p.lift + m.mBridge * m.middle * Math.sin(p.angle) + m.mWeight * p.weight; };
    expect(Math.abs(height(0) - height(m.turns))).toBeLessThan(0.001 * height(0));
    for (const phi of steps) expect(Math.abs(m.hand(phi))).toBeLessThan(450);
  });
  test("grille, chains and weight keep clear of each other and of the masonry", () => {
    expect(m.chainX - m.grille.half).toBeGreaterThan(0.1);
    expect(m.grille.half).toBeLessThan(spec.width / 2 + 0.22);
    expect(m.lift + m.grille.height).toBeLessThan(m.head - 0.2);
  });
  test("the clip poses the exported nodes as the drum would", () => {
    const g = gate(spec, plain(), { nodes: true }), clip = g.clip(), mixer = new THREE.AnimationMixer(g.object), action = mixer.clipAction(clip);
    action.setLoop(THREE.LoopOnce, 1); action.clampWhenFinished = true; action.play();
    mixer.setTime(5);
    const seen = ["portcullis", "bridge", "bridge-chain-left-20", "crank"].map((n) => { const o = g.object.getObjectByName(n)!; return [o.position.clone(), o.quaternion.clone()] as const; });
    mixer.stopAllAction();
    g.turn(m.turns / 2);
    ["portcullis", "bridge", "bridge-chain-left-20", "crank"].forEach((n, i) => {
      const o = g.object.getObjectByName(n)!;
      expect(o.position.distanceTo(seen[i][0])).toBeLessThan(0.01);
      expect(Math.abs(o.quaternion.dot(seen[i][1]))).toBeGreaterThan(0.999);
    });
  });
});

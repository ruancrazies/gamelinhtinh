/**
 * Poses a skeleton from code. Bones have no rest rotation, so rest directions are plain offsets between bones.
 *
 * Each frame: `reset()`, turn and move body bones, `update()` to resolve them, then `limb()` for every leg.
 */
import * as THREE from 'three';

export interface RigBone {
  readonly name: string;
  /** Index of the parent, or -1. Parents come before children. */
  readonly parent: number;
  /** Rest position in model space. */
  readonly at: THREE.Vector3;
}

interface Node {
  readonly bone: THREE.Bone;
  readonly parent: Node | null;
  readonly rest: THREE.Vector3;
  /** Rest offset from the parent. */
  readonly offset: THREE.Vector3;
  /** Resolved transform in model space. */
  readonly p: THREE.Vector3;
  readonly q: THREE.Quaternion;
}

const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _pole = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _q1 = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();

/** Rotation whose X axis is `x` and whose Y axis leans towards `y`. */
function basis(x: THREE.Vector3, y: THREE.Vector3, out: THREE.Quaternion): THREE.Quaternion {
  _a.copy(x).normalize();
  _c.crossVectors(_a, y).normalize();
  _b.crossVectors(_c, _a);
  return out.setFromRotationMatrix(_m.makeBasis(_a, _b, _c));
}

export interface Limb {
  readonly upper: string;
  readonly lower: string;
  readonly end: string;
}

export class Rig {
  readonly bones: THREE.Bone[];
  private readonly nodes: Node[] = [];
  private readonly byName = new Map<string, Node>();
  private readonly restPole = new Map<string, THREE.Vector3>();

  constructor(source: readonly RigBone[]) {
    this.bones = source.map((s) => {
      const bone = new THREE.Bone();
      bone.name = s.name;
      const parent = s.parent < 0 ? null : this.nodes[s.parent];
      const offset = parent ? s.at.clone().sub(parent.rest) : s.at.clone();
      bone.position.copy(offset);
      parent?.bone.add(bone);
      const node: Node = { bone, parent, rest: s.at, offset, p: s.at.clone(), q: new THREE.Quaternion() };
      this.nodes.push(node);
      this.byName.set(s.name, node);
      return bone;
    });
  }

  private node(name: string): Node {
    const n = this.byName.get(name);
    if (!n) throw new Error(`rig: no bone ${name}`);
    return n;
  }

  rest(name: string): THREE.Vector3 {
    return this.node(name).rest;
  }

  reset(): void {
    for (const n of this.nodes) {
      n.bone.position.copy(n.offset);
      n.bone.quaternion.identity();
      n.bone.scale.set(1, 1, 1);
    }
  }

  /** Turns a bone (radians). +X tips the front down, +Y turns to the creature's left, +Z rolls to its right. */
  turn(name: string, x: number, y = 0, z = 0): void {
    this.node(name).bone.quaternion.setFromEuler(_e.set(x, y, z));
  }

  /** Like `turn`, with a ready rotation. */
  orient(name: string, q: THREE.Quaternion): void {
    this.node(name).bone.quaternion.copy(q);
  }

  /** Moves a bone from its rest position. */
  move(name: string, x: number, y: number, z: number): void {
    const n = this.node(name);
    n.bone.position.set(n.offset.x + x, n.offset.y + y, n.offset.z + z);
  }

  scale(name: string, x: number, y = x, z = x): void {
    this.node(name).bone.scale.set(x, y, z);
  }

  /** Resolves model-space positions; `limb()` relies on them. */
  update(): void {
    for (const n of this.nodes) this.resolve(n);
  }

  private resolve(n: Node): void {
    if (!n.parent) {
      n.p.copy(n.bone.position);
      n.q.copy(n.bone.quaternion);
      return;
    }
    n.p.copy(n.bone.position).applyQuaternion(n.parent.q).add(n.parent.p);
    n.q.copy(n.parent.q).multiply(n.bone.quaternion);
  }

  /**
   * Bends a three-bone limb so `end` reaches (x, y, z), measured in the frame of the first bone (`root`), keeping the
   * knee on its rest side. `pitch` tips the foot.
   */
  limb(l: Limb, x: number, y: number, z: number, pitch = 0): void {
    const [upper, lower, end] = [this.node(l.upper), this.node(l.lower), this.node(l.end)];
    const root = this.nodes[0];
    const parent = upper.parent!;
    this.resolve(upper);
    let pole = this.restPole.get(l.upper);
    if (!pole) {
      const along = end.rest.clone().sub(upper.rest).normalize();
      pole = lower.rest.clone().sub(upper.rest);
      pole.addScaledVector(along, -pole.dot(along)).normalize();
      this.restPole.set(l.upper, pole);
    }
    const a = lower.offset.length();
    const b = end.offset.length();
    _p.set(x, y, z).applyQuaternion(root.q).add(root.p).sub(upper.p);
    const d = THREE.MathUtils.clamp(_p.length(), Math.abs(a - b) + 1e-4, (a + b) * 0.9995);
    _dir.copy(_p).normalize();
    _pole.copy(pole).applyQuaternion(parent.q);
    _pole.addScaledVector(_dir, -_pole.dot(_dir)).normalize();
    const cos = THREE.MathUtils.clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1);
    // knee relative to the hip
    _p.copy(_dir).multiplyScalar(a * cos).addScaledVector(_pole, a * Math.sqrt(1 - cos * cos));

    this.aim(upper, lower.offset, pole, _p, _pole);
    this.resolve(upper);
    this.resolve(lower);
    _p.copy(_dir).multiplyScalar(d).add(upper.p).sub(lower.p);
    this.aim(lower, end.offset, pole, _p, _pole);
    this.resolve(lower);
    // the foot keeps the body's heading
    _q1.copy(root.q).multiply(_q2.setFromEuler(_e.set(pitch, 0, 0)));
    end.bone.quaternion.copy(_q2.copy(lower.q).invert().multiply(_q1));
    this.resolve(end);
  }

  /** Turns `n` so its rest direction points along `to`. */
  private aim(n: Node, from: THREE.Vector3, restPole: THREE.Vector3, to: THREE.Vector3, pole: THREE.Vector3): void {
    basis(to, pole, _q1).multiply(basis(from, restPole, _q2).invert());
    n.bone.quaternion.copy(n.parent!.q).invert().multiply(_q1);
  }
}

/** Foot position over one step cycle: on the ground for `duty` of it, then lifted forward. */
export function stepCycle(cycle: number, duty: number, out: { z: number; y: number }): { z: number; y: number } {
  const c = cycle - Math.floor(cycle);
  if (c < duty) {
    out.z = 0.5 - c / duty;
    out.y = 0;
  } else {
    const s = (c - duty) / (1 - duty);
    out.z = -0.5 + s * s * (3 - 2 * s);
    out.y = Math.sin(Math.PI * s);
  }
  return out;
}

export const smooth = (a: number, b: number, v: number): number => THREE.MathUtils.smoothstep(v, a, b);

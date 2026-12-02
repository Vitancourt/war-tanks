import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { SHELL_GRAVITY } from '../config';
import type { Tank } from '../entities/tank';

/** shell: enemy cannon round · torpedo: player's explosive main round · bullet: machine-gun tracer. */
export type ProjectileKind = 'shell' | 'torpedo' | 'bullet';

export interface Shell {
  active: boolean;
  kind: ProjectileKind;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  owner: Tank;
  damage: number;
  ap: boolean;
  life: number;
  /** Set once the shell passed close to the player (for whizz-by audio). */
  whizzed: boolean;
}

export type ShellSpec = Omit<Shell, 'active' | 'life' | 'whizzed'> & { life?: number };

const GRAVITY: Record<ProjectileKind, number> = { shell: SHELL_GRAVITY, torpedo: SHELL_GRAVITY, bullet: 0 };

const tmpM = new THREE.Matrix4();
const tmpQ = new THREE.Quaternion();
const tmpP = new THREE.Vector3();
const tmpD = new THREE.Vector3();
const ONE = new THREE.Vector3(1, 1, 1);
const FWD = new THREE.Vector3(0, 0, 1);
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

export const SUBSTEPS = 4;

/** Torpedo body pointing +Z: cylinder hull, cone nose, glowing tail and fins. */
function torpedoGeometry(): THREE.BufferGeometry {
  const hull = new THREE.CylinderGeometry(0.16, 0.16, 1.1, 8).rotateX(Math.PI / 2);
  const nose = new THREE.ConeGeometry(0.16, 0.4, 8).rotateX(Math.PI / 2).translate(0, 0, 0.75);
  const finA = new THREE.BoxGeometry(0.55, 0.04, 0.22).translate(0, 0, -0.45);
  const finB = new THREE.BoxGeometry(0.04, 0.55, 0.22).translate(0, 0, -0.45);
  return mergeGeometries([
    hull.toNonIndexed(),
    nose.toNonIndexed(),
    finA.toNonIndexed(),
    finB.toNonIndexed(),
  ])!;
}

/** Pooled projectiles. Collision checks are delegated to `step`'s callback. */
export class ShellPool {
  readonly shells: Shell[] = [];
  readonly group = new THREE.Group();
  private meshes: Record<ProjectileKind, THREE.InstancedMesh>;

  constructor(private readonly capacity = 160) {
    const make = (geo: THREE.BufferGeometry, mat: THREE.Material): THREE.InstancedMesh => {
      const m = new THREE.InstancedMesh(geo, mat, capacity);
      m.frustumCulled = false;
      m.count = 0;
      this.group.add(m);
      return m;
    };
    this.meshes = {
      shell: make(new THREE.BoxGeometry(0.16, 0.16, 1.8), new THREE.MeshBasicMaterial({ color: 0xffd27a })),
      torpedo: make(
        torpedoGeometry(),
        new THREE.MeshLambertMaterial({ color: 0x5d6a3a, emissive: 0x1a1a10 }),
      ),
      bullet: make(new THREE.BoxGeometry(0.09, 0.09, 2.6), new THREE.MeshBasicMaterial({ color: 0xfff0a0 })),
    };
    this.meshes.torpedo.castShadow = true;
  }

  spawn(s: ShellSpec): Shell | null {
    const life = s.life ?? 3;
    let shell = this.shells.find((x) => !x.active);
    if (!shell) {
      if (this.shells.length >= this.capacity) return null;
      shell = { ...s, active: true, life, whizzed: false };
      this.shells.push(shell);
    } else Object.assign(shell, s, { active: true, life, whizzed: false });
    return shell;
  }

  /**
   * Integrates every active projectile in substeps; `collide` returns true when it hit something
   * at the given point (the projectile is then deactivated).
   */
  step(dt: number, collide: (s: Shell, px: number, py: number, pz: number) => boolean): void {
    const h = dt / SUBSTEPS;
    for (const s of this.shells) {
      if (!s.active) continue;
      s.life -= dt;
      if (s.life <= 0) {
        s.active = false;
        continue;
      }
      const g = GRAVITY[s.kind];
      for (let i = 0; i < SUBSTEPS && s.active; i++) {
        const px = s.x;
        const py = s.y;
        const pz = s.z;
        s.vy -= g * h;
        s.x += s.vx * h;
        s.y += s.vy * h;
        s.z += s.vz * h;
        if (collide(s, px, py, pz)) s.active = false;
      }
    }
  }

  render(): void {
    const counts: Record<ProjectileKind, number> = { shell: 0, torpedo: 0, bullet: 0 };
    for (const s of this.shells) {
      if (!s.active) continue;
      tmpD.set(s.vx, s.vy, s.vz).normalize();
      tmpQ.setFromUnitVectors(FWD, tmpD);
      this.meshes[s.kind].setMatrixAt(counts[s.kind]++, tmpM.compose(tmpP.set(s.x, s.y, s.z), tmpQ, ONE));
    }
    for (const kind of Object.keys(counts) as ProjectileKind[]) {
      const m = this.meshes[kind];
      m.count = counts[kind];
      if (counts[kind] === 0) m.setMatrixAt(0, ZERO);
      m.instanceMatrix.needsUpdate = true;
    }
  }

  clear(): void {
    this.shells.forEach((s) => (s.active = false));
  }

  dispose(): void {
    for (const m of Object.values(this.meshes)) {
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    }
  }
}

import * as THREE from 'three';
import { damp, forwardX, forwardZ, lerp } from '../core/math';
import type { World } from '../world/world';

export type ViewMode = 'third' | 'first';

const TP = { distance: 11, height: 3.4, lookAhead: 30, pitchOffset: -0.06, fov: 70, zoomFov: 50 };
/** Gunner sight; aiming (right mouse) switches to it at ~3× magnification, like a sniper view. */
const FP = { fov: 65, zoomFov: 22 };

/** Third-person spring arm with collision plus a first-person gunner view, blended on toggle. */
export class CameraRig {
  mode: ViewMode = 'third';
  private blend = 0; // 0 = third person, 1 = first person
  private arm = TP.distance;
  private shakeAmt = 0;
  private readonly tpPos = new THREE.Vector3();
  private readonly tpLook = new THREE.Vector3();
  private readonly fpPos = new THREE.Vector3();
  private readonly fpLook = new THREE.Vector3();
  private initialised = false;
  baseFov = 70;

  constructor(
    readonly camera: THREE.PerspectiveCamera,
    private readonly world: World,
  ) {}

  toggle(): void {
    this.mode = this.mode === 'third' ? 'first' : 'third';
  }

  shake(amount: number): void {
    this.shakeAmt = Math.min(1.2, this.shakeAmt + amount);
  }

  /**
   * @param pos tank position (interpolated)
   * @param aimYaw camera/aim yaw in world space
   * @param aimPitch gun elevation
   * @param gunHeight height of the gun pivot
   */
  update(
    pos: THREE.Vector3,
    aimYaw: number,
    aimPitch: number,
    gunHeight: number,
    zoom: boolean,
    dt: number,
  ): void {
    // Aiming always uses the gunner's sight.
    const target = this.mode === 'first' || zoom ? 1 : 0;
    this.blend += Math.sign(target - this.blend) * Math.min(Math.abs(target - this.blend), dt / 0.18);
    const fx = forwardX(aimYaw);
    const fz = forwardZ(aimYaw);
    const pitch = aimPitch + TP.pitchOffset;

    // Third person: pivot above the turret, arm extends backward/up, shortened on collision.
    const pivotY = gunHeight + 1.2;
    const wantDist = zoom ? TP.distance * 0.65 : TP.distance;
    const bx = pos.x - fx * wantDist * Math.cos(pitch);
    const bz = pos.z - fz * wantDist * Math.cos(pitch);
    const by = pivotY + TP.height - Math.sin(pitch) * wantDist;
    const frac = this.world.cameraRay(pos.x, pivotY, pos.z, bx, by, bz);
    const arm = wantDist * frac;
    // Pull in instantly, ease back out.
    this.arm = arm < this.arm ? arm : lerp(this.arm, arm, damp(4, dt));
    const t = this.arm / wantDist;
    const cx = lerp(pos.x, bx, t);
    const cz = lerp(pos.z, bz, t);
    const desired = new THREE.Vector3(cx, Math.max(this.world.groundY(cx, cz) + 0.8, lerp(pivotY, by, t)), cz);
    if (!this.initialised) {
      this.tpPos.copy(desired);
      this.initialised = true;
    }
    this.tpPos.lerp(desired, damp(14, dt));
    if (frac < 1) this.tpPos.copy(desired);
    this.tpLook.set(
      pos.x + fx * TP.lookAhead * Math.cos(pitch),
      pivotY + Math.sin(pitch) * TP.lookAhead + 1.0,
      pos.z + fz * TP.lookAhead * Math.cos(pitch),
    );

    // First person: at the gun mantlet looking down the barrel.
    this.fpPos.set(pos.x + fx * 1.2, gunHeight + 0.55, pos.z + fz * 1.2);
    this.fpLook.set(
      this.fpPos.x + fx * Math.cos(aimPitch) * 50,
      this.fpPos.y + Math.sin(aimPitch) * 50,
      this.fpPos.z + fz * Math.cos(aimPitch) * 50,
    );

    const b = this.blend * this.blend * (3 - 2 * this.blend);
    this.camera.position.lerpVectors(this.tpPos, this.fpPos, b);
    const look = new THREE.Vector3().lerpVectors(this.tpLook, this.fpLook, b);
    if (this.shakeAmt > 0) {
      const s = this.shakeAmt * 0.35;
      this.camera.position.x += (Math.random() - 0.5) * s;
      this.camera.position.y += (Math.random() - 0.5) * s;
      look.x += (Math.random() - 0.5) * s;
      this.shakeAmt = Math.max(0, this.shakeAmt - dt * 2.5);
    }
    this.camera.lookAt(look);

    const scale = this.baseFov / 70;
    const tpFov = (zoom ? TP.zoomFov : TP.fov) * scale;
    const fpFov = (zoom ? FP.zoomFov : FP.fov) * scale;
    const fov = lerp(tpFov, fpFov, b);
    if (Math.abs(this.camera.fov - fov) > 0.01) {
      this.camera.fov = lerp(this.camera.fov, fov, damp(12, dt));
      this.camera.updateProjectionMatrix();
    }
  }

  get isFirstPerson(): boolean {
    return this.blend > 0.5;
  }

  /** True once the blend is far enough that the camera could clip through the player's own tank. */
  get hidesOwnTank(): boolean {
    return this.blend > 0.15;
  }
}

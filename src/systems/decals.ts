import * as THREE from 'three';
import { radialTexture } from '../world/textures';

const tmpM = new THREE.Matrix4();
const tmpQ = new THREE.Quaternion();
const tmpP = new THREE.Vector3();
const tmpS = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

/** Capped ring buffer of flat ground decals in one instanced draw call. */
export class DecalLayer {
  readonly mesh: THREE.InstancedMesh;
  private next = 0;

  constructor(
    material: THREE.Material,
    private readonly capacity: number,
    private readonly y: number,
  ) {
    this.mesh = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      material,
      capacity,
    );
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.count = 0;
  }

  add(x: number, z: number, yaw: number, sx: number, sz = sx): void {
    tmpQ.setFromAxisAngle(UP, yaw);
    this.mesh.setMatrixAt(this.next, tmpM.compose(tmpP.set(x, this.y, z), tmpQ, tmpS.set(sx, 1, sz)));
    this.next = (this.next + 1) % this.capacity;
    this.mesh.count = Math.min(this.capacity, this.mesh.count + 1);
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    const m = this.mesh.material as THREE.MeshLambertMaterial;
    m.map?.dispose();
    m.dispose();
  }
}

export const treadMarks = (): DecalLayer =>
  new DecalLayer(
    new THREE.MeshLambertMaterial({ color: 0x1a1714, transparent: true, opacity: 0.32, depthWrite: false }),
    500,
    0.03,
  );

export const scorchMarks = (capacity = 120): DecalLayer =>
  new DecalLayer(
    new THREE.MeshLambertMaterial({
      map: radialTexture('rgba(10,8,6,0.85)', 'rgba(10,8,6,0)', true),
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    }),
    capacity,
    0.04,
  );

import * as THREE from 'three';
import { smoothstep, type HeightTerrain } from './terrain';
import { concreteTexture, waterNormalTexture } from './textures';

const GRASS = new THREE.Color(0x4d7a34);
const GRASS_DRY = new THREE.Color(0x7d8a45);
const DIRT = new THREE.Color(0x6e5a3e);
const ROCK = new THREE.Color(0x7d7a73);
const MUD = new THREE.Color(0x4a3d2c);

/**
 * Renders a HeightTerrain: one indexed mesh using the exact triangulation of `HeightTerrain.heightAt`
 * (so what you see is what the tanks drive on), vertex-coloured by height, slope and distance to water,
 * plus a water plane and the bridge. M3 will split this into frustum-culled chunks.
 */
export class TerrainView {
  readonly group = new THREE.Group();
  private readonly waterNormals: THREE.Texture;

  constructor(private readonly t: HeightTerrain) {
    this.group.add(this.buildGround(), this.buildWater(), ...this.buildBridges());
    this.waterNormals = this.group.userData.normals as THREE.Texture;
  }

  update(dt: number): void {
    this.waterNormals.offset.x += dt * 0.012;
    this.waterNormals.offset.y += dt * 0.007;
  }

  private buildGround(): THREE.Mesh {
    const { nx, nz, cell, heights } = this.t;
    const hx = (nx - 1) * cell * 0.5;
    const hz = (nz - 1) * cell * 0.5;
    const pos = new Float32Array(nx * nz * 3);
    const col = new Float32Array(nx * nz * 3);
    const uv = new Float32Array(nx * nz * 2);
    const c = new THREE.Color();
    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nx; i++) {
        const k = j * nx + i;
        const x = i * cell - hx;
        const z = j * cell - hz;
        const h = heights[k];
        pos[k * 3] = x;
        pos[k * 3 + 1] = h;
        pos[k * 3 + 2] = z;
        uv[k * 2] = x / 8;
        uv[k * 2 + 1] = z / 8;
        const slope = this.t.slopeAt(x, z);
        // Grass dries with height, mud and bare dirt hug the waterline, rock takes the steep ground.
        const noise = 0.5 + 0.5 * Math.sin(x * 0.11) * Math.cos(z * 0.13);
        c.copy(GRASS).lerp(GRASS_DRY, Math.min(1, Math.max(0, (h - 6) / 8)) * 0.5 + noise * 0.2);
        const shore = 1 - smoothstep(Math.min(1, Math.max(0, (h - this.t.waterY + 0.5) / 2.5)));
        c.lerp(h < this.t.waterY ? MUD : DIRT, shore);
        c.lerp(ROCK, smoothstep(Math.min(1, Math.max(0, (slope - 0.35) / 0.4))));
        col[k * 3] = c.r;
        col[k * 3 + 1] = c.g;
        col[k * 3 + 2] = c.b;
      }
    }
    const idx = new Uint32Array((nx - 1) * (nz - 1) * 6);
    let n = 0;
    for (let j = 0; j < nz - 1; j++) {
      for (let i = 0; i < nx - 1; i++) {
        const a = j * nx + i;
        const b = a + 1;
        const d = a + nx;
        const e = d + 1;
        // Diagonal a-e, matching HeightTerrain.heightAt.
        idx.set([a, d, e, a, e, b], n);
        n += 6;
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96, metalness: 0 }));
    mesh.receiveShadow = true;
    return mesh;
  }

  private buildWater(): THREE.Mesh {
    const w = (this.t.nx - 1) * this.t.cell;
    const d = (this.t.nz - 1) * this.t.cell;
    const normals = waterNormalTexture();
    normals.wrapS = normals.wrapT = THREE.RepeatWrapping;
    normals.repeat.set(w / 40, d / 40);
    this.group.userData.normals = normals;
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({
        color: 0x1d4a63,
        roughness: 0.07,
        metalness: 0.25,
        normalMap: normals,
        normalScale: new THREE.Vector2(0.45, 0.45),
        transparent: true,
        opacity: 0.88,
        envMapIntensity: 1.6,
      }),
    );
    m.position.y = this.t.waterY;
    m.receiveShadow = true;
    return m;
  }

  /** Bridge: deck slab, parapets and piers standing in the riverbed. */
  private buildBridges(): THREE.Object3D[] {
    const out: THREE.Object3D[] = [];
    const concrete = new THREE.MeshStandardMaterial({ color: 0x8c8a84, roughness: 0.9, map: concreteTexture(5, 2) });
    const steel = new THREE.MeshStandardMaterial({ color: 0x4a4f55, roughness: 0.6, metalness: 0.5 });
    for (const d of this.t.deck) {
      const len = d.x1 - d.x0;
      const wid = d.z1 - d.z0;
      const g = new THREE.Group();
      const deck = new THREE.Mesh(new THREE.BoxGeometry(len, 1, wid), concrete);
      deck.position.set((d.x0 + d.x1) / 2, d.y - 0.5, (d.z0 + d.z1) / 2);
      g.add(deck);
      for (const s of [-1, 1]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(len, 0.9, 0.35), steel);
        rail.position.set((d.x0 + d.x1) / 2, d.y + 0.45, (d.z0 + d.z1) / 2 + (s * (wid - 0.35)) / 2);
        g.add(rail);
      }
      // Piers every ~12 m, reaching down to the riverbed.
      for (let x = d.x0 + 6; x < d.x1 - 3; x += 12) {
        const bed = Math.min(this.t.heightAt(x, d.z0), this.t.heightAt(x, d.z1));
        if (bed > d.y - 1.5) continue;
        const h = d.y - 1 - bed + 0.5;
        const pier = new THREE.Mesh(new THREE.BoxGeometry(1.6, h, wid - 1), concrete);
        pier.position.set(x, bed + h / 2 - 0.5, (d.z0 + d.z1) / 2);
        pier.castShadow = true;
        g.add(pier);
      }
      for (const o of g.children) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
      out.push(g);
    }
    return out;
  }
}

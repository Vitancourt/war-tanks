import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { TILE } from '../config';
import { Rng } from '../core/rng';
import { makeFacadeMaterial } from './facade';
import type { District } from './level';
import {
  concreteTexture,
  radialTexture,
  steelTexture,
  waterNormalTexture,
  type FacadeStyle,
} from './textures';
import type { Prop, World } from './world';
import type { ObjectiveKind } from '../config';
import type { CityAssets, ModelAsset } from './assets';
import { HeightTerrain } from './terrain';
import { TerrainView } from './terrainView';

const PALETTES: Record<
  District,
  {
    ground: string;
    road: string;
    grass: string;
    walk: string;
    buildings: number[];
    roofs: number[];
    styles: [FacadeStyle, FacadeStyle, FacadeStyle];
  }
> = {
  suburb: {
    ground: '#6f6a5c',
    road: '#4f5154',
    grass: '#5a7a37',
    walk: '#a8a497',
    buildings: [0xe3d2b0, 0xd1a27f, 0xf0ebdf, 0xb5c2aa, 0xd8b897, 0xc9d3dc],
    roofs: [0x8a3c2e, 0x5a4b44, 0x6b2f2a, 0x3f4a55],
    styles: ['house', 'office', 'office'],
  },
  downtown: {
    ground: '#5a5c60',
    road: '#424448',
    grass: '#557236',
    walk: '#9a9ca0',
    buildings: [0x9aa6b4, 0xb8b2a6, 0x7c8794, 0xcfc4ae, 0x8a9ba8, 0xd9d4ca],
    roofs: [0x4a4d52],
    styles: ['office', 'office', 'tower'],
  },
  docks: {
    ground: '#5f5a52',
    road: '#48464a',
    grass: '#5a6c3a',
    walk: '#8e887c',
    buildings: [0xa8654a, 0x8a8174, 0x78898a, 0xb88d5c, 0x6c7884, 0x9c5a48],
    roofs: [0x4d4a46],
    styles: ['office', 'office', 'tower'],
  },
};
const CAR_COLORS = [0xc0392b, 0x2f6fbf, 0xeae4d6, 0x2b2b30, 0xe0a83a, 0x3f8a55, 0x9aa0a8, 0x7a2f5a];
const ROAD_CHARS = '.CEPZSG';

const tmpM = new THREE.Matrix4();
const tmpQ = new THREE.Quaternion();
const tmpE = new THREE.Euler();
const tmpP = new THREE.Vector3();
const tmpS = new THREE.Vector3();
const tmpC = new THREE.Color();
const tmpAxis = new THREE.Vector3();
const tmpUp = new THREE.Vector3();
const HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0);

/** InstancedMesh with a tile → instance index map. */
class Instances {
  readonly mesh: THREE.InstancedMesh;
  private index = new Map<number, number>();
  private count = 0;

  constructor(geo: THREE.BufferGeometry, material: THREE.Material, capacity: number, shadows = true) {
    this.mesh = new THREE.InstancedMesh(geo, material, Math.max(1, capacity));
    this.mesh.castShadow = shadows;
    this.mesh.receiveShadow = true;
    this.mesh.count = 0;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  }

  add(tile: number, color: THREE.Color): number {
    const i = this.count++;
    this.index.set(tile, i);
    this.mesh.count = this.count;
    this.mesh.setMatrixAt(i, HIDDEN);
    this.mesh.setColorAt(i, color);
    return i;
  }

  has(tile: number): boolean {
    return this.index.has(tile);
  }

  set(tile: number, pos: THREE.Vector3, rot: THREE.Euler, scale: THREE.Vector3, color?: THREE.Color): void {
    this.setMatrix(tile, tmpM.compose(pos, tmpQ.setFromEuler(rot), scale), color);
  }

  setMatrix(tile: number, m: THREE.Matrix4, color?: THREE.Color): void {
    const i = this.index.get(tile);
    if (i === undefined) return;
    this.mesh.setMatrixAt(i, m);
    if (color) this.mesh.setColorAt(i, color);
    this.dirty();
  }

  hide(tile: number): void {
    const i = this.index.get(tile);
    if (i === undefined) return;
    this.mesh.setMatrixAt(i, HIDDEN);
    this.dirty();
  }

  dirty(): void {
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.mesh.computeBoundingSphere();
  }
}

// ------------------------------------------------------------------ geometry builders

function unitBox(): THREE.BufferGeometry {
  return new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
}

/** Non-indexed copy with a constant vertex colour so parts can be merged into one mesh. */
function tinted(geo: THREE.BufferGeometry, r: number, g: number, b: number): THREE.BufferGeometry {
  const out = geo.index ? geo.toNonIndexed() : geo;
  const n = out.getAttribute('position').count;
  const colors = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) colors.set([r, g, b], i * 3);
  out.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return out;
}

function carGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    tinted(new THREE.BoxGeometry(1.9, 0.62, 4.2).translate(0, 0.58, 0), 1, 1, 1),
    tinted(new THREE.BoxGeometry(1.66, 0.56, 2.2).translate(0, 1.17, 0.25), 0.22, 0.26, 0.3),
    tinted(new THREE.BoxGeometry(1.6, 0.08, 1.95).translate(0, 1.48, 0.25), 1, 1, 1),
    tinted(new THREE.BoxGeometry(1.92, 0.1, 4.24).translate(0, 0.3, 0), 0.15, 0.15, 0.15),
  ];
  for (const sx of [-0.88, 0.88])
    for (const sz of [-1.35, 1.35])
      parts.push(
        tinted(
          new THREE.CylinderGeometry(0.34, 0.34, 0.28, 10).rotateZ(Math.PI / 2).translate(sx, 0.34, sz),
          0.05,
          0.05,
          0.05,
        ),
      );
  for (const sx of [-0.62, 0.62]) {
    parts.push(tinted(new THREE.BoxGeometry(0.36, 0.14, 0.05).translate(sx, 0.7, -2.11), 1.6, 1.6, 1.4));
    parts.push(tinted(new THREE.BoxGeometry(0.36, 0.14, 0.05).translate(sx, 0.72, 2.11), 1.4, 0.15, 0.1));
  }
  return mergeGeometries(parts)!;
}

function canopyGeometry(): THREE.BufferGeometry {
  const blobs: [number, number, number, number][] = [
    [0, 0, 0, 1],
    [0.55, 0.3, 0.2, 0.75],
    [-0.5, 0.2, -0.3, 0.72],
    [0.1, 0.75, -0.1, 0.62],
  ];
  const parts = blobs.map(([x, y, z, r]) => {
    const g = new THREE.IcosahedronGeometry(r, 0).translate(x, y, z);
    const pos = g.getAttribute('position');
    const colors = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const shade = 0.68 + 0.32 * THREE.MathUtils.clamp((pos.getY(i) + 1) / 2.2, 0, 1);
      colors.set([shade, shade, shade], i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return g;
  });
  return mergeGeometries(parts)!;
}

/** A heap of chunks fitting a unit footprint, base at y=0. */
function rubbleGeometry(seed: number): THREE.BufferGeometry {
  const rng = new Rng(seed);
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 6; i++) {
    const r = rng.range(0.16, 0.32);
    const shade = rng.range(0.6, 1.05);
    const g = new THREE.DodecahedronGeometry(r, 0)
      .scale(1, rng.range(0.5, 1), 1)
      .rotateY(rng.range(0, 3))
      .translate(rng.range(-0.32, 0.32), r * 0.5 + (i < 3 ? 0.25 : 0), rng.range(-0.32, 0.32));
    parts.push(tinted(g, shade, shade, shade));
  }
  parts.push(
    tinted(
      new THREE.BoxGeometry(0.7, 0.08, 0.35).rotateZ(0.35).rotateY(0.6).translate(0.05, 0.3, 0.1),
      0.8,
      0.8,
      0.8,
    ),
  );
  parts.push(tinted(new THREE.CylinderGeometry(0.5, 0.48, 0.12, 7).translate(0, 0.06, 0), 0.7, 0.7, 0.7));
  return mergeGeometries(parts)!;
}

/** Triangular prism roof, unit size, base at y=0, ridge along Z. */
function gableGeometry(): THREE.BufferGeometry {
  return new THREE.CylinderGeometry(1, 1, 1, 3, 1)
    .rotateX(-Math.PI / 2)
    .scale(1 / Math.sqrt(3), 1 / 1.5, 1)
    .translate(0, 1 / 3, 0);
}

function lampPoleGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    new THREE.CylinderGeometry(0.07, 0.11, 5.7, 6).translate(0, 2.85, 0),
    new THREE.BoxGeometry(0.08, 0.08, 1.45).translate(0, 5.62, 0.7),
    new THREE.CylinderGeometry(0.18, 0.2, 0.3, 6).translate(0, 0.15, 0),
  ])!;
}

/** Twin fuel tanks with hazard bands, pipework and a pump shed. */
function depotGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    tinted(new THREE.BoxGeometry(4.4, 0.25, 4.4).translate(0, 0.12, 0), 0.45, 0.43, 0.4),
  ];
  for (const x of [-1.1, 1.1]) {
    parts.push(tinted(new THREE.CylinderGeometry(1, 1, 3.2, 12).translate(x, 1.85, -0.5), 0.86, 0.84, 0.78));
    parts.push(
      tinted(new THREE.CylinderGeometry(1.02, 1.02, 0.35, 12).translate(x, 2.6, -0.5), 0.85, 0.22, 0.15),
    );
    parts.push(tinted(new THREE.CylinderGeometry(0.9, 1, 0.3, 12).translate(x, 3.55, -0.5), 0.6, 0.6, 0.58));
  }
  parts.push(
    tinted(
      new THREE.CylinderGeometry(0.12, 0.12, 2.6, 6).rotateZ(Math.PI / 2).translate(0, 0.6, 1.2),
      0.3,
      0.3,
      0.32,
    ),
  );
  parts.push(tinted(new THREE.BoxGeometry(1.4, 1.3, 1.1).translate(1.2, 0.9, 1.5), 0.55, 0.5, 0.42));
  parts.push(tinted(new THREE.BoxGeometry(0.5, 0.15, 0.05).translate(1.2, 1.1, 2.06), 1.4, 0.3, 0.2));
  return mergeGeometries(parts)!;
}

/** Sandbagged gun pit with a raised field gun. */
function artilleryGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    tinted(new THREE.CylinderGeometry(2.3, 2.4, 0.2, 10).translate(0, 0.1, 0), 0.45, 0.4, 0.32),
  ];
  for (let i = 0; i < 10; i++) {
    if (i === 0) continue; // gap facing the gun
    const a = (i / 10) * Math.PI * 2;
    parts.push(
      tinted(
        new THREE.BoxGeometry(1.3, 0.8, 0.6)
          .rotateY(-a)
          .translate(Math.sin(a) * 2.05, 0.5, -Math.cos(a) * 2.05),
        0.66,
        0.6,
        0.45,
      ),
    );
  }
  parts.push(tinted(new THREE.BoxGeometry(1.4, 0.6, 1.8).translate(0, 0.55, 0.3), 0.35, 0.4, 0.3));
  parts.push(tinted(new THREE.BoxGeometry(1.2, 1.1, 0.12).translate(0, 1.2, -0.55), 0.4, 0.45, 0.33));
  parts.push(
    tinted(
      new THREE.CylinderGeometry(0.14, 0.18, 4, 8).rotateX(Math.PI / 2 - 0.65).translate(0, 2.05, -1.6),
      0.25,
      0.27,
      0.25,
    ),
  );
  for (const x of [-0.9, 0.9])
    parts.push(
      tinted(
        new THREE.CylinderGeometry(0.45, 0.45, 0.2, 10).rotateZ(Math.PI / 2).translate(x, 0.5, 0.4),
        0.12,
        0.12,
        0.12,
      ),
    );
  for (const x of [-0.5, 0.5])
    parts.push(tinted(new THREE.BoxGeometry(0.35, 0.5, 0.6).translate(x + 1.3, 0.45, 1.3), 0.5, 0.45, 0.25));
  return mergeGeometries(parts)!;
}

/** Fortified command hut with a radio mast and dish. */
function radioGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    tinted(new THREE.BoxGeometry(4, 2.6, 3.4).translate(0, 1.3, 0.3), 0.55, 0.58, 0.5),
    tinted(new THREE.BoxGeometry(4.3, 0.3, 3.7).translate(0, 2.75, 0.3), 0.38, 0.4, 0.36),
    tinted(new THREE.BoxGeometry(2.4, 0.22, 0.05).translate(0, 1.7, -1.43), 0.1, 0.12, 0.12),
    tinted(new THREE.BoxGeometry(4.4, 0.7, 0.6).translate(0, 0.35, -1.9), 0.66, 0.6, 0.45),
    tinted(new THREE.CylinderGeometry(0.08, 0.14, 6.5, 6).translate(1.4, 6, 1.2), 0.3, 0.3, 0.32),
    tinted(new THREE.CylinderGeometry(0.02, 0.02, 4, 4).rotateZ(0.55).translate(0.4, 5, 1.2), 0.3, 0.3, 0.32),
    tinted(
      new THREE.ConeGeometry(0.75, 0.4, 12, 1, true).rotateX(-Math.PI / 2 + 0.4).translate(-0.9, 3.4, 0.8),
      0.85,
      0.85,
      0.82,
    ),
    tinted(new THREE.SphereGeometry(0.12, 6, 4).translate(1.4, 9.3, 1.2), 1.6, 0.25, 0.2),
  ];
  return mergeGeometries(parts)!;
}

/**
 * Instanced third-party models with a per-tile variant. Instance buffers are rebuilt compactly so
 * only tiles that pass the current filter (e.g. near the camera) are drawn at all.
 */
class ModelLayer {
  readonly meshes: THREE.InstancedMesh[];
  private tiles = new Map<
    number,
    { variant: number; matrix: THREE.Matrix4; color: THREE.Color; visible: boolean }
  >();
  private dirty = true;

  constructor(
    readonly assets: ModelAsset[],
    capacities: number[],
    group: THREE.Group,
    shadows = true,
  ) {
    this.meshes = assets.map((a, i) => {
      const m = new THREE.InstancedMesh(a.geometry, a.material, Math.max(1, capacities[i]));
      m.count = 0;
      m.castShadow = shadows;
      m.receiveShadow = true;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      group.add(m);
      return m;
    });
  }

  add(tile: number, variant: number): void {
    this.tiles.set(tile, {
      variant,
      matrix: new THREE.Matrix4(),
      color: new THREE.Color(1, 1, 1),
      visible: false,
    });
  }

  variant(tile: number): ModelAsset | null {
    const t = this.tiles.get(tile);
    return t ? this.assets[t.variant] : null;
  }

  set(tile: number, matrix: THREE.Matrix4, color?: THREE.Color): void {
    const t = this.tiles.get(tile);
    if (!t) return;
    t.matrix.copy(matrix);
    if (color) t.color.copy(color);
    t.visible = true;
    this.dirty = true;
  }

  hide(tile: number): void {
    const t = this.tiles.get(tile);
    if (t && t.visible) {
      t.visible = false;
      this.dirty = true;
    }
  }

  /** Writes visible tiles (passing `filter`) contiguously into each variant's buffers. */
  rebuild(filter: (tile: number) => boolean = () => true, force = false): void {
    if (!this.dirty && !force) return;
    this.dirty = false;
    const counts = this.meshes.map(() => 0);
    for (const [tile, t] of this.tiles) {
      if (!t.visible || !filter(tile)) continue;
      const m = this.meshes[t.variant];
      const i = counts[t.variant]++;
      m.setMatrixAt(i, t.matrix);
      m.setColorAt(i, t.color);
    }
    this.meshes.forEach((m, v) => {
      m.count = counts[v];
      m.visible = counts[v] > 0; // no empty draw calls
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
      m.computeBoundingSphere();
    });
  }

  markDirty(): void {
    this.dirty = true;
  }
}

/** Buildings and cars swap to detailed models within these distances of the camera. */
const BUILDING_LOD = 110;
const CAR_LOD = 80;
/** A prop already drawn detailed stays so until it is this much farther, so it never flickers at the edge. */
const LOD_HYSTERESIS = 1.25;

interface FallingTree {
  prop: Prop;
  t: number;
}

/** Renders the city described by a World and keeps it in sync with prop state. */
export class CityView {
  readonly group = new THREE.Group();
  private objectives: Record<ObjectiveKind, Instances>;
  /** Detailed CC0 models (null = procedural only). */
  private buildingModels: ModelLayer | null = null;
  private carModels: ModelLayer | null = null;
  private treeModels: ModelLayer | null = null;
  /** Tiles currently drawn with detailed models. */
  private nearBuildings = new Set<number>();
  private nearCars = new Set<number>();
  /** Per-building model scale (x/z footprint, y height) and facing. */
  private modelFit = new Map<number, { s: number; sy: number; yaw: number }>();
  /** Model geometry/materials shared across levels: never disposed with the city. */
  private shared = new Set<unknown>();
  private buildings: Instances[] = [];
  private buildingBaseColor = new Map<number, THREE.Color>();
  private parapets: Instances;
  private gables: Instances;
  private roofUnits: Instances;
  private lampPoles: Instances;
  private lampHeads: Instances;
  private lampPools: Instances | null = null;
  private rubble: Instances;
  private trunks: Instances;
  private canopies: Instances;
  private cars: Instances;
  private barriers: Instances;
  private steel: Instances;
  private falling: FallingTree[] = [];
  private waterNormals: THREE.Texture | null = null;
  /** Present on heightmap maps, replacing the painted ground and perimeter wall. */
  private terrainView: TerrainView | null = null;
  private roofColor = new Map<number, THREE.Color>();
  private gableTiles = new Set<number>();
  private carColor = new Map<number, THREE.Color>();
  private rubbleColor = new Map<number, THREE.Color>();

  constructor(
    private readonly world: World,
    district: District,
    windowGlow: number,
    streetLights: boolean,
    assets: CityAssets | null = null,
  ) {
    const rng = new Rng(world.level.def.seed * 7 + 3);
    const pal = PALETTES[district];
    const props = world.props.filter((p): p is Prop => !!p);
    const count = (k: Prop['kind']): number => props.filter((p) => p.kind === k).length;
    const nBuildings = count('building');

    if (world.terrain instanceof HeightTerrain) {
      this.terrainView = new TerrainView(world.terrain);
      this.group.add(this.terrainView.group);
    } else this.group.add(this.makeGround(pal));

    const facades = pal.styles.map((style, i) =>
      makeFacadeMaterial(style, world.level.def.seed + i * 13, windowGlow),
    );
    for (let size = 0; size < 3; size++) {
      const inst = new Instances(
        unitBox(),
        facades[size],
        props.filter((p) => p.kind === 'building' && p.size === size).length,
      );
      this.buildings.push(inst);
      this.group.add(inst.mesh);
    }
    if (!this.terrainView) this.group.add(this.makePerimeter(rng, pal.buildings, facades[2]));

    const roofMat = new THREE.MeshLambertMaterial({ flatShading: true });
    this.parapets = this.addInst(unitBox(), roofMat, nBuildings);
    this.gables = this.addInst(
      gableGeometry(),
      new THREE.MeshLambertMaterial({ flatShading: true }),
      nBuildings,
    );
    this.roofUnits = this.addInst(
      unitBox(),
      new THREE.MeshLambertMaterial({ flatShading: true }),
      nBuildings,
    );
    this.lampPoles = this.addInst(
      lampPoleGeometry(),
      new THREE.MeshStandardMaterial({ color: 0x3a3d42, roughness: 0.4, metalness: 0.7 }),
      nBuildings,
    );
    const headGeo = new THREE.BoxGeometry(0.34, 0.12, 0.62).translate(0, 5.56, 1.35);
    this.lampHeads = this.addInst(
      headGeo,
      new THREE.MeshBasicMaterial({ color: streetLights ? 0xffe0a8 : 0x8c8c86 }),
      nBuildings,
      false,
    );
    if (streetLights) {
      const pool = new THREE.MeshBasicMaterial({
        map: radialTexture('rgba(255,214,150,0.32)', 'rgba(255,214,150,0)'),
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      this.lampPools = this.addInst(
        new THREE.PlaneGeometry(9, 9).rotateX(-Math.PI / 2).translate(0, 0.06, 1.6),
        pool,
        nBuildings,
        false,
      );
      this.lampPools.mesh.receiveShadow = false;
    }

    this.rubble = this.addInst(
      rubbleGeometry(world.level.def.seed),
      new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }),
      props.length,
    );
    this.trunks = this.addInst(
      new THREE.CylinderGeometry(0.2, 0.32, 1, 6).translate(0, 0.5, 0),
      new THREE.MeshLambertMaterial({ color: 0x5a3f2a, flatShading: true }),
      count('tree'),
    );
    this.canopies = this.addInst(
      canopyGeometry(),
      new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }),
      count('tree'),
    );
    // Glossy car paint reflects the sky.
    this.cars = this.addInst(
      carGeometry(),
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        flatShading: true,
        roughness: 0.3,
        metalness: 0.55,
      }),
      count('car'),
    );
    const barrierTex = concreteTexture(31, 3);
    this.barriers = this.addInst(
      unitBox(),
      new THREE.MeshLambertMaterial({ map: barrierTex }),
      count('barrier'),
    );
    this.steel = this.addInst(
      unitBox(),
      new THREE.MeshStandardMaterial({
        map: steelTexture(),
        color: 0x9aa4ae,
        roughness: 0.45,
        metalness: 0.65,
      }),
      count('steel'),
    );

    const objMat = (): THREE.Material =>
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        flatShading: true,
        roughness: 0.6,
        metalness: 0.35,
      });
    this.objectives = {
      depot: this.addInst(depotGeometry(), objMat(), count('depot')),
      artillery: this.addInst(artilleryGeometry(), objMat(), count('artillery')),
      radio: this.addInst(radioGeometry(), objMat(), count('radio')),
    };

    const water = props.filter((p) => p.kind === 'water');
    if (water.length) {
      const normals = waterNormalTexture();
      normals.repeat.set(0.25, 0.25);
      this.waterNormals = normals;
      const wm = new THREE.InstancedMesh(
        new THREE.PlaneGeometry(TILE, TILE).rotateX(-Math.PI / 2),
        new THREE.MeshStandardMaterial({
          color: 0x1d4a63,
          roughness: 0.07,
          metalness: 0.25,
          normalMap: normals,
          normalScale: new THREE.Vector2(0.45, 0.45),
          transparent: true,
          opacity: 0.92,
          envMapIntensity: 1.6,
        }),
        water.length,
      );
      water.forEach((p, i) => wm.setMatrixAt(i, tmpM.makeTranslation(p.x, -0.35, p.z)));
      wm.receiveShadow = true;
      this.group.add(wm);
    }

    if (assets) this.setupModels(assets, district, props, rng);

    for (const p of props) {
      switch (p.kind) {
        case 'building': {
          const c = new THREE.Color(rng.pick(pal.buildings)).offsetHSL(
            0,
            rng.range(-0.03, 0.03),
            rng.range(-0.05, 0.05),
          );
          this.buildingBaseColor.set(p.tile, c);
          this.buildings[p.size].add(p.tile, c);
          this.rubbleColor.set(p.tile, c.clone().multiplyScalar(0.75));
          const roof = new THREE.Color(rng.pick(pal.roofs));
          this.roofColor.set(p.tile, roof);
          if (pal.styles[p.size] === 'house') {
            this.gables.add(p.tile, roof);
            this.gableTiles.add(p.tile);
          } else {
            this.parapets.add(p.tile, c.clone().multiplyScalar(0.8));
            this.roofUnits.add(p.tile, tmpC.set(0x8d9196));
          }
          this.placeLamp(p, rng);
          break;
        }
        case 'tree':
          this.trunks.add(p.tile, tmpC.set(0xffffff));
          this.canopies.add(p.tile, tmpC.set(rng.pick([0x4c7d33, 0x5a8a3a, 0x416d2c, 0x6a9142, 0x52803a])));
          break;
        case 'car': {
          const c = new THREE.Color(rng.pick(CAR_COLORS));
          this.carColor.set(p.tile, c);
          this.cars.add(p.tile, c);
          break;
        }
        case 'barrier':
          this.barriers.add(p.tile, tmpC.set(0xc9c5bb));
          this.rubbleColor.set(p.tile, new THREE.Color(0x9a968c));
          break;
        case 'depot':
        case 'artillery':
        case 'radio':
          this.objectives[p.kind].add(p.tile, tmpC.set(0xffffff));
          this.rubbleColor.set(p.tile, new THREE.Color(0x4a4038));
          break;
        case 'steel':
          this.steel.add(p.tile, tmpC.set(0xffffff));
          this.rubbleColor.set(p.tile, new THREE.Color(0x5a636c));
          break;
      }
      this.refresh(p);
    }
  }

  /**
   * Assigns a model variant to every building, car and tree; fits buildings to their tile (and sets
   * the logical height to the model's so collision and sightlines match what you see).
   */
  private setupModels(assets: CityAssets, district: District, props: Prop[], rng: Rng): void {
    for (const a of Object.values(assets).flat() as ModelAsset[]) {
      this.shared.add(a.geometry);
      this.shared.add(a.material);
    }
    const buildingSets: ModelAsset[][] =
      district === 'suburb'
        ? [assets.houses, assets.houses, assets.offices]
        : [assets.offices, assets.offices, assets.towers];
    const all = [...new Set(buildingSets.flat())];
    const bVariant = new Map<number, number>();
    for (const p of props.filter((q) => q.kind === 'building')) {
      const set = buildingSets[p.size];
      const asset = rng.pick(set);
      const v = all.indexOf(asset);
      bVariant.set(p.tile, v);
      const s = 4.6 / Math.max(asset.size.x, asset.size.z);
      // Towers are stretched a little toward the intended height; houses keep their proportions.
      const sy = p.size === 2 ? s * Math.min(1.8, Math.max(1, p.height / (asset.size.y * s))) : s;
      p.height = asset.size.y * sy;
      // Face the street: front of Kenney buildings is +Z.
      const c = p.tile % this.world.cols;
      const r = (p.tile / this.world.cols) | 0;
      const dirs = [
        [0, 1],
        [1, 0],
        [-1, 0],
        [0, -1],
      ].filter(([dc, dr]) => this.isRoad(c + dc, r + dr));
      const [dc, dr] = dirs.length ? dirs[0] : [0, 1];
      this.modelFit.set(p.tile, { s, sy, yaw: Math.atan2(dc, dr) });
    }
    const counts = (list: ModelAsset[], map: Map<number, number>) =>
      list.map((_, i) => [...map.values()].filter((v) => v === i).length);
    this.buildingModels = new ModelLayer(all, counts(all, bVariant), this.group);
    for (const [tile, v] of bVariant) this.buildingModels.add(tile, v);

    const cVariant = new Map<number, number>();
    for (const p of props.filter((q) => q.kind === 'car'))
      cVariant.set(p.tile, rng.int(0, assets.cars.length));
    this.carModels = new ModelLayer(assets.cars, counts(assets.cars, cVariant), this.group);
    for (const [tile, v] of cVariant) this.carModels.add(tile, v);

    const tVariant = new Map<number, number>();
    for (const p of props.filter((q) => q.kind === 'tree'))
      tVariant.set(p.tile, rng.int(0, assets.trees.length));
    this.treeModels = new ModelLayer(assets.trees, counts(assets.trees, tVariant), this.group);
    for (const [tile, v] of tVariant) this.treeModels.add(tile, v);
  }

  /** Swaps buildings and cars between detailed models (near) and lightweight versions (far). */
  updateLod(cx: number, cz: number): void {
    if (!this.buildingModels || !this.carModels) return;
    for (const p of this.world.props) {
      if (!p || (p.kind !== 'building' && p.kind !== 'car')) continue;
      const set = p.kind === 'building' ? this.nearBuildings : this.nearCars;
      const lod = p.kind === 'building' ? BUILDING_LOD : CAR_LOD;
      const was = set.has(p.tile);
      const near = Math.hypot(p.x - cx, p.z - cz) < (was ? lod * LOD_HYSTERESIS : lod);
      if (near === was) continue;
      if (near) set.add(p.tile);
      else set.delete(p.tile);
      this.refresh(p);
    }
    this.buildingModels.rebuild((t) => this.nearBuildings.has(t));
    this.carModels.rebuild((t) => this.nearCars.has(t));
  }

  private addInst(geo: THREE.BufferGeometry, m: THREE.Material, n: number, shadows = true): Instances {
    const inst = new Instances(geo, m, n, shadows);
    this.group.add(inst.mesh);
    return inst;
  }

  private isRoad(col: number, row: number): boolean {
    const w = this.world;
    if (col < 0 || row < 0 || col >= w.cols || row >= w.rows) return false;
    return ROAD_CHARS.includes(w.level.tiles[row][col]);
  }

  /** Street lamp on the building's edge facing a road, arm reaching over the street. */
  private placeLamp(p: Prop, rng: Rng): void {
    if (!rng.chance(0.45)) return;
    const c = p.tile % this.world.cols;
    const r = (p.tile / this.world.cols) | 0;
    const dirs = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ].filter(([dc, dr]) => this.isRoad(c + dc, r + dr));
    if (!dirs.length) return;
    const [nx, nz] = rng.pick(dirs);
    const side = rng.pick([-1.5, 1.5]);
    const x = p.x + nx * 2.42 + nz * side;
    const z = p.z + nz * 2.42 + nx * side;
    tmpM.compose(tmpP.set(x, 0, z), tmpQ.setFromEuler(tmpE.set(0, Math.atan2(nx, nz), 0)), tmpS.set(1, 1, 1));
    for (const inst of [this.lampPoles, this.lampHeads, this.lampPools]) {
      if (!inst) continue;
      inst.add(p.tile, tmpC.set(0xffffff));
      inst.setMatrix(p.tile, tmpM);
    }
  }

  private makeGround(pal: (typeof PALETTES)[District]): THREE.Object3D {
    const w = this.world;
    const px = 48;
    const c = document.createElement('canvas');
    c.width = w.cols * px;
    c.height = w.rows * px;
    const g = c.getContext('2d')!;
    const rng = new Rng(w.level.def.seed);
    const tile = (col: number, row: number): string =>
      col < 0 || row < 0 || col >= w.cols || row >= w.rows ? '#' : w.level.tiles[row][col];

    for (let r = 0; r < w.rows; r++)
      for (let col = 0; col < w.cols; col++) {
        const ch = tile(col, r);
        const x0 = col * px;
        const y0 = r * px;
        const road = ROAD_CHARS.includes(ch);
        const n = {
          up: this.isRoad(col, r - 1),
          down: this.isRoad(col, r + 1),
          left: this.isRoad(col - 1, r),
          right: this.isRoad(col + 1, r),
        };
        if (road) {
          g.fillStyle = pal.road;
          g.fillRect(x0, y0, px, px);
          for (let i = 0; i < 70; i++) {
            g.fillStyle = rng.chance(0.5)
              ? `rgba(0,0,0,${rng.range(0.05, 0.18)})`
              : `rgba(255,255,255,${rng.range(0.03, 0.08)})`;
            g.fillRect(x0 + rng.range(0, px), y0 + rng.range(0, px), 1.5, 1.5);
          }
          if (rng.chance(0.3)) {
            g.strokeStyle = 'rgba(0,0,0,0.35)';
            g.lineWidth = 1;
            g.beginPath();
            let cx = x0 + rng.range(0, px);
            let cy = y0 + rng.range(0, px);
            g.moveTo(cx, cy);
            for (let k = 0; k < 5; k++) g.lineTo((cx += rng.range(-8, 8)), (cy += rng.range(-8, 8)));
            g.stroke();
          }
          if (rng.chance(0.12)) {
            const ox = x0 + rng.range(10, px - 10);
            const oy = y0 + rng.range(10, px - 10);
            const grad = g.createRadialGradient(ox, oy, 0, ox, oy, 9);
            grad.addColorStop(0, 'rgba(0,0,0,0.35)');
            grad.addColorStop(1, 'rgba(0,0,0,0)');
            g.fillStyle = grad;
            g.fillRect(ox - 10, oy - 10, 20, 20);
          }
          // Centre-line dashes only on straight road segments.
          g.fillStyle = 'rgba(235,220,160,0.4)';
          if (n.left && n.right && !n.up && !n.down) g.fillRect(x0 + 10, y0 + px / 2 - 1, px / 2.6, 2);
          else if (n.up && n.down && !n.left && !n.right) g.fillRect(x0 + px / 2 - 1, y0 + 10, 2, px / 2.6);
          if (ch === 'E') {
            for (let s = -px; s < px; s += 10) {
              g.fillStyle = (s / 10) % 2 ? 'rgba(220,60,40,0.75)' : 'rgba(240,200,60,0.75)';
              g.beginPath();
              g.moveTo(x0 + s, y0 + px);
              g.lineTo(x0 + s + 5, y0 + px);
              g.lineTo(x0 + s + 5 + px, y0);
              g.lineTo(x0 + s + px, y0);
              g.fill();
            }
          }
        } else if (ch === 'g' || ch === 'T') {
          g.fillStyle = pal.grass;
          g.fillRect(x0, y0, px, px);
          for (let i = 0; i < 160; i++) {
            g.fillStyle = rng.pick(['rgba(30,60,20,0.35)', 'rgba(120,160,70,0.3)', 'rgba(70,100,40,0.4)']);
            g.fillRect(x0 + rng.range(0, px), y0 + rng.range(0, px), 1.5, 3);
          }
        } else if (ch === 'W') {
          g.fillStyle = '#16262e';
          g.fillRect(x0, y0, px, px);
        } else {
          // Sidewalk / plaza paving with curbs facing roads.
          g.fillStyle = pal.walk;
          g.fillRect(x0, y0, px, px);
          g.fillStyle = 'rgba(0,0,0,0.08)';
          for (let s = 0; s < px; s += 12) {
            g.fillRect(x0 + s, y0, 1, px);
            g.fillRect(x0, y0 + s, px, 1);
          }
          for (let i = 0; i < 30; i++) {
            g.fillStyle = `rgba(0,0,0,${rng.range(0.03, 0.1)})`;
            g.fillRect(x0 + rng.range(0, px), y0 + rng.range(0, px), 2, 2);
          }
          g.fillStyle = 'rgba(255,255,255,0.35)';
          if (n.up) g.fillRect(x0, y0, px, 3);
          if (n.down) g.fillRect(x0, y0 + px - 3, px, 3);
          if (n.left) g.fillRect(x0, y0, 3, px);
          if (n.right) g.fillRect(x0 + px - 3, y0, 3, px);
          if ('FAR'.includes(ch)) {
            // Enemy compound: sandy ground and a painted hazard border.
            g.fillStyle = 'rgba(150,128,90,0.55)';
            g.fillRect(x0 + 3, y0 + 3, px - 6, px - 6);
            g.strokeStyle = 'rgba(200,60,40,0.7)';
            g.setLineDash([6, 4]);
            g.lineWidth = 2;
            g.strokeRect(x0 + 4, y0 + 4, px - 8, px - 8);
            g.setLineDash([]);
          }
        }
      }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(w.width, w.depth).rotateX(-Math.PI / 2),
      new THREE.MeshLambertMaterial({ map: tex }),
    );
    ground.receiveShadow = true;

    const outerTex = concreteTexture(91, 1);
    outerTex.repeat.set(60, 60);
    const outer = new THREE.Mesh(
      new THREE.PlaneGeometry(w.width * 6, w.depth * 6).rotateX(-Math.PI / 2),
      new THREE.MeshLambertMaterial({ color: pal.ground, map: outerTex }),
    );
    outer.position.y = -0.05;
    outer.receiveShadow = true;
    const grp = new THREE.Group();
    grp.add(ground, outer);
    return grp;
  }

  private makePerimeter(rng: Rng, colors: number[], facade: THREE.Material): THREE.Object3D {
    const w = this.world;
    const grp = new THREE.Group();
    const tex = concreteTexture(55, 2);
    tex.repeat.set(24, 1);
    const wallMat = new THREE.MeshLambertMaterial({ color: 0xb4b0a6, map: tex });
    const t = 1.2;
    const h = 3.2;
    const sides: [number, number, number, number][] = [
      [0, -w.depth / 2 - t / 2, w.width + 2 * t, t],
      [0, w.depth / 2 + t / 2, w.width + 2 * t, t],
      [-w.width / 2 - t / 2, 0, t, w.depth],
      [w.width / 2 + t / 2, 0, t, w.depth],
    ];
    for (const [x, z, sx, sz] of sides) {
      const m = new THREE.Mesh(unitBox(), wallMat);
      m.position.set(x, 0, z);
      m.scale.set(sx, h, sz);
      m.castShadow = m.receiveShadow = true;
      grp.add(m);
    }
    // Skyline beyond the wall so the horizon reads as a city (shares the facade shader).
    const n = 90;
    const sky = new THREE.InstancedMesh(unitBox(), facade, n);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + rng.range(-0.02, 0.02);
      const r = Math.max(w.width, w.depth) * rng.range(0.65, 1.1);
      tmpP.set(Math.cos(a) * r, 0, Math.sin(a) * r);
      tmpS.set(rng.range(8, 16), rng.range(10, 48), rng.range(8, 16));
      sky.setMatrixAt(i, tmpM.compose(tmpP, tmpQ.setFromEuler(tmpE.set(0, a, 0)), tmpS));
      sky.setColorAt(i, tmpC.set(rng.pick(colors)).multiplyScalar(0.85));
    }
    grp.add(sky);
    return grp;
  }

  /** Applies a prop's current logical state to its instances. */
  refresh(p: Prop): void {
    const s = tmpS;
    const e = tmpE.set(0, 0, 0);
    const pos = tmpP.set(p.x, 0, p.z);
    switch (p.kind) {
      case 'building': {
        const inst = this.buildings[p.size];
        const base = this.buildingBaseColor.get(p.tile)!;
        const fit = this.modelFit.get(p.tile);
        if (this.buildingModels && fit && p.state !== 'destroyed' && this.nearBuildings.has(p.tile)) {
          // Detailed model: damaged buildings are slumped and scorched.
          const damaged = p.state === 'damaged';
          tmpQ.setFromEuler(tmpE.set(damaged ? 0.04 : 0, fit.yaw, damaged ? -0.05 : 0));
          tmpM.compose(pos, tmpQ, s.set(fit.s, fit.sy * (damaged ? 0.6 : 1), fit.s));
          this.buildingModels.set(p.tile, tmpM, tmpC.setScalar(damaged ? 0.5 : 1));
          inst.hide(p.tile);
          this.hideRoof(p);
          if (damaged) this.showRubble(p, 5.2, 0.9);
          break;
        }
        this.buildingModels?.hide(p.tile);
        if (p.state === 'destroyed') {
          inst.hide(p.tile);
          this.hideRoof(p);
          this.lampPoles.hide(p.tile);
          this.lampHeads.hide(p.tile);
          this.lampPools?.hide(p.tile);
          this.showRubble(p, 5, 1.6);
        } else if (p.state === 'damaged') {
          e.set(0.04, 0, -0.05);
          inst.set(p.tile, pos, e, s.set(4.4, p.height * 0.6, 4.4), tmpC.copy(base).multiplyScalar(0.55));
          this.hideRoof(p);
          this.showRubble(p, 5.2, 0.9);
        } else {
          inst.set(p.tile, pos, e, s.set(4.6, p.height, 4.6), base);
          this.placeRoof(p);
        }
        break;
      }
      case 'tree':
        if (p.state === 'intact') this.placeTree(p, 0, 1);
        break;
      case 'car': {
        const color = this.carColor.get(p.tile)!;
        const model = this.carModels?.variant(p.tile);
        if (this.carModels && model && this.nearCars.has(p.tile)) {
          const k = 4.2 / Math.max(model.size.x, model.size.z);
          const turn = model.size.x > model.size.z ? Math.PI / 2 : 0;
          if (p.crushed) tmpQ.setFromEuler(tmpE.set(0, p.yaw + turn, 0));
          else if (p.state === 'destroyed') tmpQ.setFromEuler(tmpE.set(0.1, p.yaw + turn, 0.07));
          else tmpQ.setFromEuler(tmpE.set(0, p.yaw + turn, 0));
          tmpM.compose(pos, tmpQ, s.set(k, k * (p.crushed ? 0.35 : p.state === 'destroyed' ? 0.85 : 1), k));
          this.carModels.set(
            p.tile,
            tmpM,
            p.crushed || p.state === 'destroyed' ? tmpC.set(0x2a2522) : tmpC.setScalar(1),
          );
          this.cars.hide(p.tile);
          break;
        }
        this.carModels?.hide(p.tile);
        if (p.crushed)
          this.cars.set(
            p.tile,
            pos,
            e.set(0, p.yaw, 0),
            s.set(1.06, 0.32, 1.03),
            tmpC.copy(color).multiplyScalar(0.7),
          );
        else if (p.state === 'destroyed')
          this.cars.set(p.tile, pos, e.set(0.1, p.yaw, 0.07), s.set(1, 0.82, 1), tmpC.set(0x2a2522));
        else this.cars.set(p.tile, pos, e.set(0, p.yaw, 0), s.set(1, 1, 1));
        break;
      }
      case 'barrier':
        if (p.state === 'destroyed') {
          this.barriers.hide(p.tile);
          this.showRubble(p, 4.6, 1.1);
          return;
        } else
          this.barriers.set(
            p.tile,
            pos,
            e,
            s.set(4.8, p.height, 4.8),
            tmpC.set(p.hits < p.maxHits ? (p.hits <= 1 ? 0x7a756b : 0x9e998e) : 0xc9c5bb),
          );
        this.rubble.hide(p.tile);
        break;
      case 'depot':
      case 'artillery':
      case 'radio': {
        const inst = this.objectives[p.kind];
        if (p.state === 'destroyed') {
          inst.hide(p.tile);
          this.showRubble(p, 5, 1.3);
        } else {
          const wear = p.hits / p.maxHits;
          inst.set(
            p.tile,
            pos,
            e.set(0, p.yaw, 0),
            s.set(1, 1, 1),
            tmpC.setRGB(0.45 + 0.55 * wear, 0.42 + 0.58 * wear, 0.4 + 0.6 * wear),
          );
        }
        break;
      }
      case 'steel':
        if (p.state === 'destroyed') {
          this.steel.hide(p.tile);
          this.showRubble(p, 4.6, 1);
        } else
          this.steel.set(
            p.tile,
            pos,
            e,
            s.set(4.8, p.height, 4.8),
            tmpC.set(p.hits < p.maxHits ? 0x9a9a9a : 0xffffff),
          );
        break;
    }
  }

  private placeRoof(p: Prop): void {
    const h = p.height;
    const roof = this.roofColor.get(p.tile)!;
    if (this.gableTiles.has(p.tile)) {
      this.gables.set(
        p.tile,
        tmpP.set(p.x, h, p.z),
        tmpE.set(0, (p.tile % 2) * (Math.PI / 2), 0),
        tmpS.set(5, 2.2, 5),
      );
      return;
    }
    this.parapets.set(p.tile, tmpP.set(p.x, h - 0.05, p.z), tmpE.set(0, 0, 0), tmpS.set(4.85, 0.45, 4.85));
    const off = ((p.tile * 7) % 5) / 5 - 0.4;
    this.roofUnits.set(
      p.tile,
      tmpP.set(p.x + off * 2.2, h, p.z - off * 1.6),
      tmpE.set(0, 0, 0),
      tmpS.set(1.4 + (p.size === 2 ? 0.8 : 0), 1 + p.size * 0.4, 1.2),
      roof.clone().lerp(tmpC.set(0x9aa0a6), 0.6),
    );
  }

  private hideRoof(p: Prop): void {
    this.gables.hide(p.tile);
    this.parapets.hide(p.tile);
    this.roofUnits.hide(p.tile);
  }

  private showRubble(p: Prop, size: number, height: number): void {
    if (!this.rubble.has(p.tile)) this.rubble.add(p.tile, this.rubbleColor.get(p.tile) ?? tmpC.set(0x888888));
    tmpE.set(0, (p.tile * 1.37) % Math.PI, 0);
    this.rubble.set(p.tile, tmpP.set(p.x, 0, p.z), tmpE, tmpS.set(size, height, size));
  }

  private placeTree(p: Prop, fall: number, canopyScale: number): void {
    // p.yaw holds the fall direction (sin, cos); rotate about the horizontal axis perpendicular to it.
    tmpQ.setFromAxisAngle(tmpAxis.set(Math.cos(p.yaw), 0, -Math.sin(p.yaw)), fall);
    const h = p.height;
    const model = this.treeModels?.variant(p.tile);
    if (this.treeModels && model) {
      const k = h / model.size.y;
      // Random spin about the trunk, then the fall rotation about the base.
      const spin = new THREE.Quaternion().setFromAxisAngle(tmpUp.set(0, 1, 0), p.tile * 0.7);
      tmpM.compose(
        tmpP.set(p.x, 0, p.z),
        tmpQ.clone().multiply(spin),
        tmpS.set(k, k * (0.7 + 0.3 * canopyScale), k),
      );
      // Kenney foliage is teal; tint it toward a natural green (felled trees look drier).
      this.treeModels.set(
        p.tile,
        tmpM,
        p.state === 'intact' ? tmpC.setRGB(0.78, 1, 0.6) : tmpC.setRGB(0.6, 0.7, 0.45),
      );
      this.trunks.hide(p.tile);
      this.canopies.hide(p.tile);
      return;
    }
    this.trunks.setMatrix(p.tile, tmpM.compose(tmpP.set(p.x, 0, p.z), tmpQ, tmpS.set(1, h * 0.55, 1)));
    const up = tmpUp.set(0, h * 0.68, 0).applyQuaternion(tmpQ);
    tmpE.set(0, p.tile * 0.7, 0);
    this.canopies.set(
      p.tile,
      tmpP.set(p.x + up.x, up.y + 0.3, p.z + up.z),
      tmpE,
      tmpS.setScalar(1.7 * canopyScale),
    );
  }

  /** Starts the fall animation for a destroyed tree, falling toward (dirX, dirZ). */
  fellTree(p: Prop, dirX: number, dirZ: number): void {
    p.yaw = Math.atan2(dirX, dirZ);
    this.falling.push({ prop: p, t: 0 });
  }

  update(dt: number): void {
    for (let i = this.falling.length - 1; i >= 0; i--) {
      const f = this.falling[i];
      f.t = Math.min(1, f.t + dt / 0.7);
      const ease = f.t * f.t;
      this.placeTree(f.prop, ease * (Math.PI / 2 - 0.08), 1 - 0.3 * ease);
      if (f.t >= 1) this.falling.splice(i, 1);
    }
    this.treeModels?.rebuild();
    this.buildingModels?.rebuild((t) => this.nearBuildings.has(t));
    this.carModels?.rebuild((t) => this.nearCars.has(t));
    this.terrainView?.update(dt);
    if (this.waterNormals) {
      this.waterNormals.offset.x += dt * 0.012;
      this.waterNormals.offset.y += dt * 0.007;
    }
  }

  dispose(): void {
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry && !this.shared.has(m.geometry)) m.geometry.dispose();
      const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
      for (const mt of mats) {
        if (this.shared.has(mt)) continue;
        for (const v of Object.values(mt)) if (v instanceof THREE.Texture) v.dispose();
        mt.dispose();
      }
    });
  }
}

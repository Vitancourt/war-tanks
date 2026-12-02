import * as THREE from 'three';
import { puffTexture } from '../world/textures';

export type ParticleKind =
  | 'spark'
  | 'smoke'
  | 'dust'
  | 'debris'
  | 'fire'
  | 'flash'
  | 'spawn'
  | 'sparkle'
  | 'water'
  | 'column'
  | 'ash'
  | 'ember';

type Layer = 'soft' | 'glow' | 'chunk';

interface Preset {
  layer: Layer;
  colors: number[];
  size: [number, number];
  speed: [number, number];
  up: [number, number];
  life: [number, number];
  gravity: number;
  drag: number;
  /** Size multiplier change over life (e.g. 1.5 = grows to 2.5×). */
  grow: number;
  alpha: number;
}

const PRESETS: Record<ParticleKind, Preset> = {
  spark: {
    layer: 'glow',
    colors: [0xffe9a0, 0xffc860],
    size: [0.25, 0.45],
    speed: [6, 18],
    up: [2, 9],
    life: [0.15, 0.45],
    gravity: 18,
    drag: 1,
    grow: -0.8,
    alpha: 1,
  },
  flash: {
    layer: 'glow',
    colors: [0xfff1c4, 0xffc25a],
    size: [2.4, 3.6],
    speed: [0.5, 2],
    up: [0, 1],
    life: [0.06, 0.12],
    gravity: 0,
    drag: 6,
    grow: 0.8,
    alpha: 1,
  },
  fire: {
    layer: 'glow',
    colors: [0xff7a2e, 0xffb347, 0xff5520],
    size: [1.2, 2.4],
    speed: [1, 4],
    up: [2, 5],
    life: [0.3, 0.7],
    gravity: -2,
    drag: 2,
    grow: -0.5,
    alpha: 0.9,
  },
  spawn: {
    layer: 'glow',
    colors: [0xff4d3d, 0xff8a6b],
    size: [0.5, 0.9],
    speed: [5, 9],
    up: [0, 2],
    life: [0.4, 0.8],
    gravity: -1,
    drag: 2,
    grow: -0.7,
    alpha: 1,
  },
  sparkle: {
    layer: 'glow',
    colors: [0xffffff, 0xfff2a0, 0x9fe8ff],
    size: [0.35, 0.6],
    speed: [2, 6],
    up: [3, 7],
    life: [0.4, 0.9],
    gravity: 6,
    drag: 1,
    grow: -0.8,
    alpha: 1,
  },
  smoke: {
    layer: 'soft',
    colors: [0x3a3936, 0x504c47, 0x2a2927, 0x5e5a54],
    size: [1.6, 3],
    speed: [0.3, 1.5],
    up: [1.2, 3],
    life: [1.6, 3],
    gravity: -0.4,
    drag: 1.1,
    grow: 1.6,
    alpha: 0.6,
  },
  dust: {
    layer: 'soft',
    colors: [0xa89f8f, 0x8f887a, 0xbfb6a5],
    size: [2, 3.6],
    speed: [2, 7],
    up: [0.4, 2.5],
    life: [1.2, 2.4],
    gravity: -0.2,
    drag: 2.2,
    grow: 1.2,
    alpha: 0.5,
  },
  water: {
    layer: 'soft',
    colors: [0xd4ecf7, 0x9fcbe0],
    size: [0.6, 1.2],
    speed: [1, 4],
    up: [5, 9],
    life: [0.5, 0.9],
    gravity: 20,
    drag: 0.5,
    grow: 0.5,
    alpha: 0.8,
  },
  column: {
    layer: 'soft',
    colors: [0x2b2a28, 0x3a3835, 0x4a4642, 0x24221f],
    size: [3.5, 6],
    speed: [0.2, 0.8],
    up: [2, 3.4],
    life: [7, 10],
    gravity: -0.12,
    drag: 0.15,
    grow: 2.4,
    alpha: 0.45,
  },
  ash: {
    layer: 'soft',
    colors: [0x9a9690, 0xb8b2a8, 0x7f7a74],
    size: [0.12, 0.22],
    speed: [0.3, 1],
    up: [-0.7, -0.2],
    life: [5, 8],
    gravity: 0.03,
    drag: 0.05,
    grow: 0,
    alpha: 0.85,
  },
  ember: {
    layer: 'glow',
    colors: [0xff8a3d, 0xffb347, 0xff6a2a],
    size: [0.1, 0.18],
    speed: [0.3, 1.2],
    up: [0.4, 1.4],
    life: [2.5, 4.5],
    gravity: -0.08,
    drag: 0.2,
    grow: -0.3,
    alpha: 1,
  },
  debris: {
    layer: 'chunk',
    colors: [0x6e6a62, 0x8d877c, 0x4a4743, 0x5a4a3a],
    size: [0.18, 0.5],
    speed: [4, 12],
    up: [5, 12],
    life: [1, 1.8],
    gravity: 22,
    drag: 0.3,
    grow: 0,
    alpha: 1,
  },
};

const tmpM = new THREE.Matrix4();
const tmpQ = new THREE.Quaternion();
const tmpP = new THREE.Vector3();
const tmpS = new THREE.Vector3();
const tmpC = new THREE.Color();
const AXIS = new THREE.Vector3(0.3, 1, 0.2).normalize();
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

/** Shared particle simulation state for one layer. */
class Pool {
  readonly px: Float32Array;
  readonly py: Float32Array;
  readonly pz: Float32Array;
  readonly vx: Float32Array;
  readonly vy: Float32Array;
  readonly vz: Float32Array;
  readonly life: Float32Array;
  readonly maxLife: Float32Array;
  readonly size: Float32Array;
  readonly rot: Float32Array;
  readonly kind: Uint8Array;
  next = 0;

  constructor(readonly capacity: number) {
    const f = (): Float32Array => new Float32Array(capacity);
    this.px = f();
    this.py = f();
    this.pz = f();
    this.vx = f();
    this.vy = f();
    this.vz = f();
    this.life = f();
    this.maxLife = f();
    this.size = f();
    this.rot = f();
    this.kind = new Uint8Array(capacity);
  }

  alloc(): number {
    const i = this.next;
    this.next = (this.next + 1) % this.capacity;
    return i;
  }

  /** Integrates particle i; returns its life fraction t in [0,1] or -1 when dead. */
  step(i: number, p: Preset, dt: number): number {
    if (this.life[i] <= 0) return -1;
    this.life[i] -= dt;
    if (this.life[i] <= 0) return -1;
    const drag = Math.exp(-p.drag * dt);
    this.vx[i] *= drag;
    this.vz[i] *= drag;
    this.vy[i] = this.vy[i] * drag - p.gravity * dt;
    this.px[i] += this.vx[i] * dt;
    this.py[i] += this.vy[i] * dt;
    this.pz[i] += this.vz[i] * dt;
    if (this.py[i] < 0.05) {
      this.py[i] = 0.05;
      this.vy[i] *= -0.3;
      this.vx[i] *= 0.6;
      this.vz[i] *= 0.6;
    }
    this.rot[i] += dt * (p.layer === 'chunk' ? 4 : 0.6);
    return 1 - this.life[i] / this.maxLife[i];
  }
}

const SPRITE_VERT = `
  attribute float aSize;
  attribute float aAlpha;
  attribute float aRot;
  attribute vec3 aColor;
  uniform float uScale;
  uniform float uFogNear;
  uniform float uFogFar;
  varying vec3 vColor;
  varying float vAlpha;
  varying float vRot;
  varying float vFog;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = aAlpha <= 0.0 ? 0.0 : aSize * uScale / max(0.1, -mv.z);
    vColor = aColor;
    vAlpha = aAlpha;
    vRot = aRot;
    vFog = smoothstep(uFogNear, uFogFar, -mv.z);
  }`;

const SPRITE_FRAG = (additive: boolean) => `
  uniform sampler2D uMap;
  uniform vec3 uFogColor;
  varying vec3 vColor;
  varying float vAlpha;
  varying float vRot;
  varying float vFog;
  void main() {
    vec2 p = gl_PointCoord - 0.5;
    float c = cos(vRot), s = sin(vRot);
    p = vec2(c * p.x - s * p.y, s * p.x + c * p.y) + 0.5;
    ${
      additive
        ? `float d = length(gl_PointCoord - 0.5) * 2.0;
           float a = pow(max(0.0, 1.0 - d), 1.6) * vAlpha * (1.0 - vFog);
           gl_FragColor = vec4(vColor * (1.0 + (1.0 - d) * 1.5), a);`
        : `float a = texture2D(uMap, p).a * vAlpha;
           gl_FragColor = vec4(mix(vColor, uFogColor, vFog), a);`
    }
    if (gl_FragColor.a < 0.004) discard;
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

/** Camera-facing soft sprites rendered as one Points draw call. */
class SpriteLayer {
  readonly points: THREE.Points;
  readonly pool: Pool;
  private pos: THREE.BufferAttribute;
  private color: THREE.BufferAttribute;
  private sizeAttr: THREE.BufferAttribute;
  private alphaAttr: THREE.BufferAttribute;
  private rotAttr: THREE.BufferAttribute;
  readonly material: THREE.ShaderMaterial;

  constructor(capacity: number, additive: boolean, map: THREE.Texture) {
    this.pool = new Pool(capacity);
    const geo = new THREE.BufferGeometry();
    const attr = (n: number): THREE.BufferAttribute =>
      new THREE.BufferAttribute(new Float32Array(capacity * n), n).setUsage(THREE.DynamicDrawUsage);
    this.pos = attr(3);
    this.color = attr(3);
    this.sizeAttr = attr(1);
    this.alphaAttr = attr(1);
    this.rotAttr = attr(1);
    geo.setAttribute('position', this.pos);
    geo.setAttribute('aColor', this.color);
    geo.setAttribute('aSize', this.sizeAttr);
    geo.setAttribute('aAlpha', this.alphaAttr);
    geo.setAttribute('aRot', this.rotAttr);
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uMap: { value: map },
        uScale: { value: 600 },
        uFogColor: { value: new THREE.Color() },
        uFogNear: { value: 50 },
        uFogFar: { value: 200 },
      },
      vertexShader: SPRITE_VERT,
      fragmentShader: SPRITE_FRAG(additive),
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(geo, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 3 : 2;
  }

  write(i: number, p: Preset, t: number, colorHex: number): void {
    const pl = this.pool;
    this.pos.setXYZ(i, pl.px[i], pl.py[i], pl.pz[i]);
    this.sizeAttr.setX(i, pl.size[i] * (1 + p.grow * t));
    // Quick fade in, smooth fade out.
    this.alphaAttr.setX(i, p.alpha * Math.min(1, t * 10) * (1 - t) * (1 - t * 0.3));
    this.rotAttr.setX(i, pl.rot[i]);
    if (colorHex >= 0) {
      tmpC.setHex(colorHex);
      this.color.setXYZ(i, tmpC.r, tmpC.g, tmpC.b);
    }
  }

  kill(i: number): void {
    this.alphaAttr.setX(i, 0);
  }

  flush(): void {
    this.pos.needsUpdate = true;
    this.sizeAttr.needsUpdate = true;
    this.alphaAttr.needsUpdate = true;
    this.rotAttr.needsUpdate = true;
    this.color.needsUpdate = true;
  }
}

/**
 * Pooled particle effects: soft smoke/dust sprites, additive glow sprites (fire, flashes, sparks)
 * and lit debris chunks, three draw calls in total.
 */
export class Particles {
  readonly group = new THREE.Group();
  private kinds = Object.keys(PRESETS) as ParticleKind[];
  private soft: SpriteLayer;
  private glow: SpriteLayer;
  private chunkMesh: THREE.InstancedMesh;
  private chunks: Pool;
  private puff = puffTexture();

  constructor(capacity: number) {
    this.soft = new SpriteLayer(Math.round(capacity * 0.5), false, this.puff);
    this.glow = new SpriteLayer(Math.round(capacity * 0.5), true, this.puff);
    const nChunks = Math.max(64, Math.round(capacity * 0.25));
    this.chunks = new Pool(nChunks);
    this.chunkMesh = new THREE.InstancedMesh(
      new THREE.DodecahedronGeometry(0.6, 0),
      new THREE.MeshLambertMaterial({ flatShading: true }),
      nChunks,
    );
    this.chunkMesh.frustumCulled = false;
    this.chunkMesh.castShadow = true;
    this.chunkMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < nChunks; i++) {
      this.chunkMesh.setMatrixAt(i, ZERO);
      this.chunkMesh.setColorAt(i, tmpC.set(0xffffff));
    }
    this.group.add(this.soft.points, this.glow.points, this.chunkMesh);
  }

  /** Must be called when the viewport or FOV changes: converts metres to pixels for point sprites. */
  setView(camera: THREE.PerspectiveCamera, pixelHeight: number, fog: THREE.Fog | null): void {
    const scale = pixelHeight / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
    for (const l of [this.soft, this.glow]) {
      const u = l.material.uniforms;
      u.uScale.value = scale;
      if (fog) {
        (u.uFogColor.value as THREE.Color).copy(fog.color);
        u.uFogNear.value = fog.near;
        u.uFogFar.value = fog.far;
      }
    }
  }

  private layerOf(p: Preset): { pool: Pool; sprite: SpriteLayer | null } {
    if (p.layer === 'chunk') return { pool: this.chunks, sprite: null };
    const sprite = p.layer === 'soft' ? this.soft : this.glow;
    return { pool: sprite.pool, sprite };
  }

  emit(
    kind: ParticleKind,
    x: number,
    y: number,
    z: number,
    count: number,
    spread = 0.5,
    scale = 1,
  ): number[] {
    const p = PRESETS[kind];
    const ki = this.kinds.indexOf(kind);
    const { pool, sprite } = this.layerOf(p);
    const ids: number[] = [];
    for (let n = 0; n < count; n++) {
      const i = pool.alloc();
      ids.push(i);
      const a = Math.random() * Math.PI * 2;
      const sp = (p.speed[0] + Math.random() * (p.speed[1] - p.speed[0])) * scale;
      pool.px[i] = x + (Math.random() - 0.5) * spread;
      pool.py[i] = y + (Math.random() - 0.5) * spread * 0.5;
      pool.pz[i] = z + (Math.random() - 0.5) * spread;
      pool.vx[i] = Math.cos(a) * sp;
      pool.vz[i] = Math.sin(a) * sp;
      pool.vy[i] = (p.up[0] + Math.random() * (p.up[1] - p.up[0])) * scale;
      pool.maxLife[i] = pool.life[i] = p.life[0] + Math.random() * (p.life[1] - p.life[0]);
      pool.size[i] = (p.size[0] + Math.random() * (p.size[1] - p.size[0])) * Math.sqrt(scale);
      pool.rot[i] = Math.random() * 6.28;
      pool.kind[i] = ki;
      const color = p.colors[(Math.random() * p.colors.length) | 0];
      if (sprite) sprite.write(i, p, 0, color);
      else this.chunkMesh.setColorAt(i, tmpC.setHex(color));
    }
    if (!sprite && this.chunkMesh.instanceColor) this.chunkMesh.instanceColor.needsUpdate = true;
    return ids;
  }

  /** Directional burst (muzzle blast). */
  emitDir(
    kind: ParticleKind,
    x: number,
    y: number,
    z: number,
    dx: number,
    dz: number,
    count: number,
    speed: number,
  ): void {
    const { pool } = this.layerOf(PRESETS[kind]);
    for (const i of this.emit(kind, x, y, z, count, 0.2)) {
      const s = speed * (0.4 + Math.random() * 0.6);
      pool.vx[i] = pool.vx[i] * 0.3 + dx * s;
      pool.vz[i] = pool.vz[i] * 0.3 + dz * s;
    }
  }

  explosion(x: number, y: number, z: number, size: number): void {
    this.emit('flash', x, y, z, 3, size * 0.5, size);
    this.emit('fire', x, y, z, Math.round(16 * size), size, size);
    this.emit('smoke', x, y + 0.5, z, Math.round(12 * size), size * 1.5, size);
    this.emit('debris', x, y, z, Math.round(9 * size), size * 0.5, Math.min(size, 1.5));
    this.emit('spark', x, y, z, Math.round(14 * size), 0.3, size);
  }

  update(dt: number): void {
    for (const sprite of [this.soft, this.glow]) {
      const pool = sprite.pool;
      for (let i = 0; i < pool.capacity; i++) {
        if (pool.life[i] <= 0) continue;
        const p = PRESETS[this.kinds[pool.kind[i]]];
        const t = pool.step(i, p, dt);
        if (t < 0) sprite.kill(i);
        else sprite.write(i, p, t, -1);
      }
      sprite.flush();
    }
    const pool = this.chunks;
    for (let i = 0; i < pool.capacity; i++) {
      if (pool.life[i] <= 0) continue;
      const p = PRESETS[this.kinds[pool.kind[i]]];
      const t = pool.step(i, p, dt);
      if (t < 0) {
        this.chunkMesh.setMatrixAt(i, ZERO);
        continue;
      }
      const s = pool.size[i] * (t > 0.8 ? (1 - t) * 5 : 1);
      tmpQ.setFromAxisAngle(AXIS, pool.rot[i]);
      this.chunkMesh.setMatrixAt(
        i,
        tmpM.compose(tmpP.set(pool.px[i], pool.py[i], pool.pz[i]), tmpQ, tmpS.setScalar(s)),
      );
    }
    this.chunkMesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      (m.material as THREE.Material | undefined)?.dispose();
    });
    this.puff.dispose();
  }
}

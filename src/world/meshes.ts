import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { EnemyType } from '../config';
import { SHAPES } from '../entities/tankShapes';
import { camoTexture, grimeTexture, radialTexture, trackTexture } from './textures';

/** Physically based, flat-shaded material: painted metal by default. */
const mat = (color: number, extra: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial =>
  new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.6, metalness: 0.3, ...extra });

const box = (w: number, h: number, d: number, m: THREE.Material): THREE.Mesh => {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
};

export interface TankMesh {
  root: THREE.Group;
  /** Visual model (hidden in the gunner view; lights stay on the root). */
  body: THREE.Group;
  /** Soft contact shadow under the hull. */
  blob: THREE.Mesh;
  turret: THREE.Group;
  gun: THREE.Group;
  bonusMarker: THREE.Mesh;
  shield: THREE.Mesh;
  /** Materials tinted when the tank is hit or destroyed. */
  paint: THREE.MeshStandardMaterial;
  /** Per-tank track texture; scroll offset.x to animate the treads. */
  trackTex: THREE.Texture;
  baseColor: THREE.Color;
  /** Distance from turret pivot to muzzle along the barrel. */
  barrelLength: number;
  /** Height of the gun pivot above ground. */
  gunHeight: number;
}

let shared: { track: THREE.Texture; grime: THREE.Texture; camo: THREE.Texture; blob: THREE.Texture } | null =
  null;
const textures = () =>
  (shared ??= {
    track: trackTexture(),
    grime: grimeTexture(),
    camo: camoTexture(),
    blob: radialTexture('rgba(0,0,0,0.6)', 'rgba(0,0,0,0)'),
  });
const metalMat = mat(0x3a3d40, { roughness: 0.35, metalness: 0.8 });
const glowMat = new THREE.MeshBasicMaterial({ color: 0xffe14d });
const lampMat = new THREE.MeshBasicMaterial({ color: 0xfff2c0 });

/**
 * Merges a group's direct mesh children that share a material into one mesh (one draw call per
 * material instead of one per part). Objects in `keep` are left alone (e.g. toggled overlays).
 */
function mergeByMaterial(group: THREE.Object3D, keep: Set<THREE.Object3D>): void {
  const buckets = new Map<THREE.Material, THREE.Mesh[]>();
  for (const child of [...group.children]) {
    if (!(child instanceof THREE.Mesh) || keep.has(child)) continue;
    const m = child.material as THREE.Material;
    if (!buckets.has(m)) buckets.set(m, []);
    buckets.get(m)!.push(child);
  }
  for (const [material, meshes] of buckets) {
    if (meshes.length < 2) continue;
    const geos = meshes.map((mesh) => {
      mesh.updateMatrix();
      const g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
      return g.applyMatrix4(mesh.matrix);
    });
    const merged = new THREE.Mesh(mergeGeometries(geos)!, material);
    merged.castShadow = merged.receiveShadow = true;
    for (const mesh of meshes) {
      group.remove(mesh);
      mesh.geometry.dispose();
    }
    geos.forEach((g) => g !== merged.geometry && g.dispose());
    group.add(merged);
  }
}

/** Builds a low-poly tank out of primitives. Faces -Z (yaw 0). */
export function makeTankMesh(kind: 'player' | EnemyType, color: number, scale = 1): TankMesh {
  const s = SHAPES[kind];
  const root = new THREE.Group();
  const tex = textures();
  const isPlayer = kind === 'player';
  // The player's camo texture carries its colour; enemies tint a grime texture.
  const paint = mat(isPlayer ? 0xffffff : color, {
    map: isPlayer ? tex.camo : tex.grime,
    roughness: 0.55,
    metalness: 0.35,
  });
  const trackTex = tex.track.clone();
  const trackMat = new THREE.MeshStandardMaterial({ map: trackTex, roughness: 0.9, metalness: 0.2 });
  const body = new THREE.Group();
  body.scale.setScalar(scale);
  root.add(body);

  const [hw, hh, hl] = s.hull;
  const blob = new THREE.Mesh(
    new THREE.PlaneGeometry(hw * 1.9, hl * 1.45).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: tex.blob, transparent: true, depthWrite: false }),
  );
  blob.position.y = 0.035;
  blob.renderOrder = 1;
  body.add(blob);
  const hull = box(hw, hh, hl, paint);
  hull.position.y = 0.55 + hh / 2;
  body.add(hull);
  // Sloped glacis plate.
  const glacis = box(hw * 0.98, hh * 0.6, 0.9, paint);
  glacis.position.set(0, 0.55 + hh * 0.55, -hl / 2 - 0.25);
  glacis.rotation.x = -0.6;
  body.add(glacis);
  // Spare track links on the glacis, engine-deck grille and twin exhausts at the rear.
  const spare = box(hw * 0.6, 0.06, 0.45, trackMat);
  spare.position.set(0, 0.55 + hh * 0.75, -hl / 2 - 0.15);
  spare.rotation.x = -0.6;
  body.add(spare);
  const grille = box(hw * 0.7, 0.04, 1.0, metalMat);
  grille.position.set(0, 0.55 + hh + 0.02, hl / 2 - 0.75);
  body.add(grille);
  for (const side of [-1, 1]) {
    const exhaust = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 0.5, 8), metalMat);
    exhaust.rotation.x = Math.PI / 2;
    exhaust.position.set(side * hw * 0.28, 0.55 + hh * 0.75, hl / 2 + 0.18);
    body.add(exhaust);
  }

  for (const side of [-1, 1]) {
    const fender = box(0.85, 0.06, hl + 0.55, paint);
    fender.position.set(side * (hw / 2 + 0.2), 0.9, 0);
    body.add(fender);
    const track = box(0.75, 0.85, hl + 0.4, trackMat);
    track.position.set(side * (hw / 2 + 0.2), 0.45, 0);
    body.add(track);
    for (let i = 0; i < 4; i++) {
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.8, 8), metalMat);
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(side * (hw / 2 + 0.22), 0.36, -hl / 2 + 0.6 + (i * (hl - 1.2)) / 3);
      body.add(wheel);
    }
    if (s.skirts) {
      const skirt = box(0.15, 0.6, hl, paint);
      skirt.position.set(side * (hw / 2 + 0.62), 0.75, 0);
      body.add(skirt);
    }
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.2, 0.1), lampMat);
    lamp.position.set(side * (hw / 2 - 0.35), 0.55 + hh * 0.7, -hl / 2 - 0.02);
    body.add(lamp);
  }

  const turret = new THREE.Group();
  const gunHeight = 0.55 + hh + s.turret[1] / 2;
  turret.position.y = 0.55 + hh;
  body.add(turret);
  const [tw, th, tl] = s.turret;
  const turretGeo = new THREE.CylinderGeometry(tw * 0.42, tw * 0.55, th, 7);
  turretGeo.scale(1, 1, tl / tw);
  const tMesh = new THREE.Mesh(turretGeo, paint);
  tMesh.castShadow = true;
  tMesh.position.y = th / 2;
  turret.add(tMesh);
  const hatch = box(0.55, 0.2, 0.55, metalMat);
  hatch.position.set(0.3, th + 0.1, 0.3);
  turret.add(hatch);
  const periscope = box(0.22, 0.22, 0.2, metalMat);
  periscope.position.set(-tw * 0.22, th + 0.11, -tl * 0.15);
  turret.add(periscope);
  const stowage = box(tw * 0.75, th * 0.55, 0.45, paint);
  stowage.position.set(0, th * 0.45, tl * 0.48);
  turret.add(stowage);
  const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.03, 2.4, 4), metalMat);
  antenna.position.set(-tw * 0.3, th + 1.2, tl * 0.3);
  antenna.rotation.x = 0.12;
  turret.add(antenna);
  if (s.accent !== null) {
    const stripe = box(tw * 0.9, 0.08, 0.3, mat(s.accent));
    stripe.position.set(0, th + 0.01, -0.2);
    turret.add(stripe);
  }

  const gun = new THREE.Group();
  gun.position.set(0, th / 2, -tl * 0.4);
  turret.add(gun);
  const barrel = new THREE.Mesh(
    new THREE.CylinderGeometry(s.barrelRadius, s.barrelRadius * 1.2, s.barrel, 6),
    metalMat,
  );
  barrel.rotation.x = Math.PI / 2;
  barrel.position.z = -s.barrel / 2;
  barrel.castShadow = true;
  gun.add(barrel);
  // Bare-metal mantlet: the whole gun assembly merges into one draw call.
  const mantlet = box(tw * 0.42, th * 0.7, 0.35, metalMat);
  mantlet.position.z = 0.05;
  gun.add(mantlet);
  const extractor = new THREE.Mesh(
    new THREE.CylinderGeometry(s.barrelRadius * 1.45, s.barrelRadius * 1.45, 0.45, 8),
    metalMat,
  );
  extractor.rotation.x = Math.PI / 2;
  extractor.position.z = -s.barrel * 0.55;
  gun.add(extractor);
  const brake = new THREE.Mesh(
    new THREE.CylinderGeometry(s.barrelRadius * 1.6, s.barrelRadius * 1.6, 0.35, 6),
    metalMat,
  );
  brake.rotation.x = Math.PI / 2;
  brake.position.z = -s.barrel;
  gun.add(brake);

  const bonusMarker = new THREE.Mesh(new THREE.TorusGeometry(1.3, 0.12, 6, 16), glowMat);
  bonusMarker.rotation.x = Math.PI / 2;
  bonusMarker.position.y = th + 1.2;
  bonusMarker.visible = false;
  turret.add(bonusMarker);

  const shield = new THREE.Mesh(
    new THREE.IcosahedronGeometry(3.4, 1),
    new THREE.MeshBasicMaterial({ color: 0x6fc8ff, transparent: true, opacity: 0.18, wireframe: true }),
  );
  shield.position.y = 1.3;
  shield.visible = false;
  body.add(shield);

  mergeByMaterial(gun, new Set());
  mergeByMaterial(turret, new Set([bonusMarker]));
  mergeByMaterial(body, new Set([blob, shield]));

  return {
    root,
    body,
    blob,
    turret,
    gun,
    bonusMarker,
    shield,
    paint,
    trackTex,
    baseColor: paint.color.clone(),
    barrelLength: (tl * 0.4 + s.barrel) * scale,
    gunHeight: gunHeight * scale,
  };
}

export interface PickupMesh {
  root: THREE.Group;
}

export function makePickupMesh(color: number): PickupMesh {
  const root = new THREE.Group();
  const crate = new THREE.Mesh(
    new THREE.BoxGeometry(1.4, 1.4, 1.4),
    new THREE.MeshLambertMaterial({ color, emissive: color, emissiveIntensity: 0.6 }),
  );
  crate.castShadow = true;
  root.add(crate);
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(1.4, 0.08, 6, 20),
    new THREE.MeshBasicMaterial({ color }),
  );
  ring.rotation.x = Math.PI / 2;
  ring.position.y = -0.8;
  root.add(ring);
  return { root };
}

/** Canvas texture of building windows; lit windows double as the emissive map. */
export function windowTexture(lit: boolean, floors: number, seed: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64 * floors;
  const g = c.getContext('2d')!;
  g.fillStyle = lit ? '#000' : '#fff';
  g.fillRect(0, 0, c.width, c.height);
  let s = seed;
  const rnd = (): number => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let f = 0; f < floors; f++)
    for (let w = 0; w < 4; w++) {
      const on = rnd() < 0.45;
      g.fillStyle = lit ? (on ? '#ffd890' : '#000') : on ? '#9aa4ae' : '#5c646c';
      g.fillRect(6 + w * 15, f * 64 + 14, 9, 30);
    }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Stacked supply crates with an ammo stencil and a beacon ring. */
export function makeSupplyMesh(): THREE.Group {
  const root = new THREE.Group();
  const wood = new THREE.MeshLambertMaterial({ color: 0x7a6a3c, flatShading: true });
  const olive = new THREE.MeshLambertMaterial({ color: 0x55632f, flatShading: true });
  const a = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.9, 1.1), olive);
  a.position.y = 0.45;
  const b = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.7, 0.9), wood);
  b.position.set(0.15, 1.25, 0.05);
  b.rotation.y = 0.3;
  const stripe = new THREE.Mesh(
    new THREE.BoxGeometry(1.62, 0.18, 1.12),
    new THREE.MeshBasicMaterial({ color: 0xe0c341 }),
  );
  stripe.position.y = 0.6;
  for (const m of [a, b]) m.castShadow = m.receiveShadow = true;
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(1.7, 0.07, 6, 24),
    new THREE.MeshBasicMaterial({ color: 0x8fd3ff, transparent: true, opacity: 0.8 }),
  );
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.06;
  root.add(a, b, stripe, ring);
  return root;
}

/** Extraction marker: ground ring plus a tall light column (shown once the targets are down). */
export function makeExtractionMesh(): { root: THREE.Group; setActive(on: boolean, t: number): void } {
  const root = new THREE.Group();
  const ringMat = new THREE.MeshBasicMaterial({ color: 0x5eff7a, transparent: true, opacity: 0.5 });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(4, 0.12, 6, 40), ringMat);
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.08;
  const beamMat = new THREE.MeshBasicMaterial({
    color: 0x5eff7a,
    transparent: true,
    opacity: 0.18,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const beam = new THREE.Mesh(
    new THREE.CylinderGeometry(1.2, 2.2, 60, 16, 1, true).translate(0, 30, 0),
    beamMat,
  );
  root.add(ring, beam);
  return {
    root,
    setActive(on, t) {
      beam.visible = on;
      ringMat.opacity = on ? 0.55 + 0.3 * Math.sin(t * 4) : 0.25;
      ringMat.color.setHex(on ? 0x5eff7a : 0x9aa0a6);
    },
  };
}

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Third-party CC0 models (Kenney: Car Kit, City Kit Suburban/Commercial, Nature Kit — see
 * docs/CREDITS.md and public/models/<kit>/License.txt), prepared for instancing: every model is baked
 * into a single geometry (vertex colours for untextured materials), centred on the ground, with its
 * real dimensions recorded so the city can scale it to a tile.
 */
export interface ModelAsset {
  name: string;
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  /** Size after centring: x width, y height, z depth (model units). */
  size: THREE.Vector3;
}

export interface CityAssets {
  cars: ModelAsset[];
  trees: ModelAsset[];
  houses: ModelAsset[];
  offices: ModelAsset[];
  towers: ModelAsset[];
}

const MODELS = {
  cars: ['sedan', 'taxi', 'van', 'hatchback-sports', 'suv-luxury', 'police'].map((n) => `cars/${n}.glb`),
  trees: ['tree_default', 'tree_oak', 'tree_detailed', 'tree_cone', 'tree_pineRoundA'].map(
    (n) => `trees/${n}.glb`,
  ),
  houses: ['h', 'i', 'k', 'r', 'g', 'm'].map((n) => `suburban/building-type-${n}.glb`),
  offices: ['a', 'b', 'c', 'd', 'e', 'h'].map((n) => `commercial/building-${n}.glb`),
  towers: ['skyscraper-a', 'skyscraper-e'].map((n) => `commercial/building-${n}.glb`),
};

/** Bakes a loaded glTF scene into one geometry + material. */
function prepare(name: string, root: THREE.Object3D): ModelAsset {
  root.updateMatrixWorld(true);
  const geos: THREE.BufferGeometry[] = [];
  let textured: THREE.MeshStandardMaterial | null = null;
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const src = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
    src.applyMatrix4(mesh.matrixWorld);
    // Split by material group so each part keeps its colour.
    const groups = src.groups.length
      ? src.groups
      : [{ start: 0, count: src.getAttribute('position').count, materialIndex: 0 }];
    for (const grp of groups) {
      const m = mats[grp.materialIndex ?? 0] as THREE.MeshStandardMaterial;
      const part = new THREE.BufferGeometry();
      for (const key of ['position', 'normal', 'uv']) {
        const a = src.getAttribute(key) as THREE.BufferAttribute | undefined;
        const size = key === 'uv' ? 2 : 3;
        const arr = new Float32Array(grp.count * size);
        if (a)
          for (let i = 0; i < grp.count; i++)
            for (let k = 0; k < size; k++) arr[i * size + k] = a.array[(grp.start + i) * a.itemSize + k];
        part.setAttribute(key, new THREE.BufferAttribute(arr, size));
      }
      if (m.map) textured = m;
      const c = m.map ? new THREE.Color(1, 1, 1) : m.color.clone();
      const colors = new Float32Array(grp.count * 3);
      for (let i = 0; i < grp.count; i++) colors.set([c.r, c.g, c.b], i * 3);
      part.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      geos.push(part);
    }
    src.dispose();
  });
  const geometry = mergeGeometries(geos)!;
  geos.forEach((g) => g.dispose());
  geometry.computeBoundingBox();
  const bb = geometry.boundingBox!;
  const size = bb.getSize(new THREE.Vector3());
  // Centre on x/z, base on the ground.
  geometry.translate(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2);
  geometry.computeBoundingSphere();
  const tex = (textured as THREE.MeshStandardMaterial | null)?.map ?? null;
  if (tex) {
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
  }
  // Untextured models (foliage) are matte and reflect little sky; textured kits keep a slight sheen.
  const material = new THREE.MeshStandardMaterial({
    map: tex,
    vertexColors: true,
    roughness: tex ? 0.7 : 0.95,
    metalness: 0,
    envMapIntensity: tex ? 0.8 : 0.35,
  });
  return { name, geometry, material, size };
}

let cache: Promise<CityAssets | null> | null = null;

/** Loads every model once. Resolves to null (procedural fallback) if anything fails to load. */
export function loadCityAssets(): Promise<CityAssets | null> {
  if (cache) return cache;
  const loader = new GLTFLoader();
  const base = `${import.meta.env.BASE_URL}models/`;
  const load = (path: string): Promise<ModelAsset> =>
    loader.loadAsync(base + path).then((gltf) => prepare(path, gltf.scene));
  cache = Promise.all(
    (Object.keys(MODELS) as (keyof typeof MODELS)[]).map((k) =>
      Promise.all(MODELS[k].map(load)).then((list) => [k, list] as const),
    ),
  )
    .then((entries) => Object.fromEntries(entries) as unknown as CityAssets)
    .catch((err: unknown) => {
      console.warn('City models failed to load; using procedural props.', err);
      return null;
    });
  return cache;
}

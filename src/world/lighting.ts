import * as THREE from 'three';
import type { TimeOfDay } from './level';
import { makeSky } from './sky';

interface Preset {
  sky: number;
  fog: number;
  fogNear: number;
  fogFar: number;
  sun: number;
  sunIntensity: number;
  sunDir: [number, number, number];
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  windowGlow: number;
  headlights: boolean;
  skyTop: number;
  stars: number;
  /** Street lamps and their light pools are lit. */
  streetLights: boolean;
  /** Strength of sky reflections / image-based lighting on PBR materials. */
  envIntensity: number;
}

const PRESETS: Record<TimeOfDay, Preset> = {
  dawn: {
    sky: 0xe7b9a0,
    fog: 0xd9b4a2,
    fogNear: 50,
    fogFar: 190,
    sun: 0xffc59a,
    sunIntensity: 2.0,
    sunDir: [-0.7, 0.45, -0.5],
    hemiSky: 0xffe0cc,
    hemiGround: 0x4a4038,
    hemiIntensity: 1.3,
    windowGlow: 0.35,
    headlights: false,
    skyTop: 0x7d93c4,
    stars: 0,
    streetLights: false,
    envIntensity: 0.6,
  },
  noon: {
    sky: 0x9cc8e8,
    fog: 0xb3d0e3,
    fogNear: 70,
    fogFar: 230,
    sun: 0xfff6e6,
    sunIntensity: 2.6,
    sunDir: [0.35, 1, 0.25],
    hemiSky: 0xdfefff,
    hemiGround: 0x55504a,
    hemiIntensity: 1.4,
    windowGlow: 0,
    headlights: false,
    skyTop: 0x3d7ed6,
    stars: 0,
    streetLights: false,
    envIntensity: 0.75,
  },
  dusk: {
    sky: 0xd27a5a,
    fog: 0x9b6a63,
    fogNear: 45,
    fogFar: 170,
    sun: 0xff9b5e,
    sunIntensity: 1.8,
    sunDir: [0.8, 0.3, -0.4],
    hemiSky: 0xffb08a,
    hemiGround: 0x3a2e33,
    hemiIntensity: 1.1,
    windowGlow: 0.55,
    headlights: false,
    skyTop: 0x3a3c6e,
    stars: 0.15,
    streetLights: true,
    envIntensity: 0.5,
  },
  night: {
    sky: 0x0d1226,
    fog: 0x0f1428,
    fogNear: 30,
    fogFar: 140,
    sun: 0x8fa6ff,
    sunIntensity: 0.9,
    sunDir: [-0.4, 1, 0.3],
    hemiSky: 0x5568a0,
    hemiGround: 0x101018,
    hemiIntensity: 1.15,
    windowGlow: 0.85,
    headlights: true,
    skyTop: 0x02040b,
    stars: 1,
    streetLights: true,
    envIntensity: 0.45,
  },
};

export interface Lighting {
  preset: Preset;
  sun: THREE.DirectionalLight;
  sky: THREE.Mesh;
  /** Re-centres the shadow frustum on the focus point so shadows stay crisp around the player. */
  follow(x: number, z: number): void;
}

/**
 * Image-based lighting: renders the mission's sky (and a dark ground hemisphere) into a PMREM so
 * metal, glass and water reflect the actual sky.
 */
function skyEnvironment(renderer: THREE.WebGLRenderer, p: Preset, sunDir: THREE.Vector3): THREE.Texture {
  const envScene = new THREE.Scene();
  const sky = makeSky({ top: p.skyTop, horizon: p.fog, ground: p.hemiGround, sun: p.sun, sunDir, stars: 0 });
  sky.scale.setScalar(0.1);
  envScene.add(sky);
  const ground = new THREE.Mesh(
    new THREE.CircleGeometry(30, 24).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: p.hemiGround }),
  );
  ground.position.y = -2;
  envScene.add(ground);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const rt = pmrem.fromScene(envScene, 0.02, 0.1, 100);
  pmrem.dispose();
  sky.geometry.dispose();
  (sky.material as THREE.Material).dispose();
  ground.geometry.dispose();
  (ground.material as THREE.Material).dispose();
  return rt.texture;
}

export function createLighting(
  scene: THREE.Scene,
  tod: TimeOfDay,
  shadows: boolean,
  shadowSize: number,
  renderer?: THREE.WebGLRenderer,
): Lighting {
  const p = PRESETS[tod];
  scene.background = new THREE.Color(p.sky);
  scene.fog = new THREE.Fog(p.fog, p.fogNear, p.fogFar);
  scene.add(new THREE.HemisphereLight(p.hemiSky, p.hemiGround, p.hemiIntensity));
  const sun = new THREE.DirectionalLight(p.sun, p.sunIntensity);
  const dir = new THREE.Vector3(...p.sunDir).normalize();
  sun.castShadow = shadows;
  if (shadows) {
    sun.shadow.mapSize.set(shadowSize, shadowSize);
    const cam = sun.shadow.camera;
    cam.left = cam.bottom = -45;
    cam.right = cam.top = 45;
    cam.near = 1;
    cam.far = 220;
    sun.shadow.bias = -0.0008;
    sun.shadow.normalBias = 0.04;
  }
  scene.add(sun, sun.target);
  const sky = makeSky({
    top: p.skyTop,
    horizon: p.fog,
    ground: p.hemiGround,
    sun: p.sun,
    sunDir: dir,
    stars: p.stars,
  });
  scene.add(sky);
  if (renderer) {
    scene.environment = skyEnvironment(renderer, p, dir);
    scene.environmentIntensity = p.envIntensity;
  }
  return {
    preset: p,
    sun,
    sky,
    follow(x, z) {
      sun.target.position.set(x, 0, z);
      sun.position.set(x + dir.x * 100, dir.y * 100, z + dir.z * 100);
    },
  };
}

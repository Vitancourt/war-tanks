import * as THREE from 'three';

export interface SkyColors {
  top: number;
  horizon: number;
  ground: number;
  sun: number;
  sunDir: THREE.Vector3;
  stars: number;
}

/** Gradient sky dome with a sun glow and optional stars. Follows the camera. */
export function makeSky(c: SkyColors): THREE.Mesh {
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTop: { value: new THREE.Color(c.top) },
      uHorizon: { value: new THREE.Color(c.horizon) },
      uGround: { value: new THREE.Color(c.ground) },
      uSun: { value: new THREE.Color(c.sun) },
      uSunDir: { value: c.sunDir.clone().normalize() },
      uStars: { value: c.stars },
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = position;
        vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position = p.xyww;
      }`,
    fragmentShader: `
      uniform vec3 uTop, uHorizon, uGround, uSun, uSunDir;
      uniform float uStars;
      varying vec3 vDir;
      float hash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
      void main() {
        vec3 d = normalize(vDir);
        float h = d.y;
        vec3 col = h > 0.0 ? mix(uHorizon, uTop, pow(h, 0.55)) : mix(uHorizon, uGround, pow(min(-h * 4.0, 1.0), 0.7));
        float s = max(dot(d, uSunDir), 0.0);
        col += uSun * (pow(s, 900.0) * 6.0 + pow(s, 24.0) * 0.35 + pow(s, 4.0) * 0.12);
        if (uStars > 0.0) {
          vec3 cell = floor(d * 260.0);
          float st = step(0.9975, hash(cell)) * smoothstep(0.05, 0.35, h);
          col += vec3(st * uStars * (0.6 + 0.4 * hash(cell + 1.0)));
        }
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(400, 32, 16), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1;
  return mesh;
}

import * as THREE from 'three';
import type { TimeOfDay } from '../world/level';

/**
 * Cinematic grade applied in linear space before tone mapping: saturation, tint/lift, contrast,
 * vignette and subtle animated film grain.
 */
export const GradeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uTime: { value: 0 },
    uSaturation: { value: 0.85 },
    uContrast: { value: 1.08 },
    uTint: { value: new THREE.Color(1, 1, 1) },
    uLift: { value: new THREE.Color(0, 0, 0) },
    uVignette: { value: 0.4 },
    uGrain: { value: 0.03 },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform float uTime, uSaturation, uContrast, uVignette, uGrain;
    uniform vec3 uTint, uLift;
    varying vec2 vUv;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      vec4 src = texture2D(tDiffuse, vUv);
      vec3 c = src.rgb;
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(vec3(l), c, uSaturation);
      c = c * uTint + uLift;
      // Contrast around mid grey (log-ish so highlights aren't crushed).
      c = max(vec3(0.0), (c - 0.18) * uContrast + 0.18);
      float d = distance(vUv, vec2(0.5));
      c *= 1.0 - uVignette * smoothstep(0.3, 0.85, d);
      float n = hash(vUv * 1000.0 + fract(uTime * 7.0) * 100.0) - 0.5;
      c += n * uGrain * (0.25 + l);
      gl_FragColor = vec4(c, src.a);
    }`,
};

interface Grade {
  tint: [number, number, number];
  lift: [number, number, number];
  saturation: number;
  contrast: number;
}

/** Per time-of-day look: warm dawn/dusk, bleached noon, cold blue night. */
export const GRADES: Record<TimeOfDay, Grade> = {
  dawn: { tint: [1.06, 0.99, 0.92], lift: [0.006, 0.003, 0], saturation: 0.88, contrast: 1.06 },
  noon: { tint: [1.0, 1.0, 1.02], lift: [0, 0, 0.002], saturation: 0.8, contrast: 1.1 },
  dusk: { tint: [1.08, 0.95, 0.88], lift: [0.008, 0.002, 0], saturation: 0.9, contrast: 1.08 },
  night: { tint: [0.92, 1.0, 1.12], lift: [0.004, 0.008, 0.018], saturation: 0.78, contrast: 1.02 },
};

export function applyGrade(uniforms: typeof GradeShader.uniforms, tod: TimeOfDay): void {
  const g = GRADES[tod];
  uniforms.uTint.value.setRGB(...g.tint);
  uniforms.uLift.value.setRGB(...g.lift);
  uniforms.uSaturation.value = g.saturation;
  uniforms.uContrast.value = g.contrast;
}

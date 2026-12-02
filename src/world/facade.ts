import * as THREE from 'three';
import { facadeTextures, type FacadeStyle } from './textures';

const FLOOR_H = 3.2;
const COL_W = 1.55;

/**
 * PBR material for instanced unit boxes (base at y=0) that maps a facade atlas in metres:
 * window columns and floors are fitted to each instance's scale, the ground floor gets storefronts,
 * roofs are plain, glass ignores the instance tint, and walls darken toward the ground (fake AO).
 */
export function makeFacadeMaterial(
  style: FacadeStyle,
  seed: number,
  windowGlow: number,
): THREE.MeshStandardMaterial {
  const { map, emissive } = facadeTextures(style, seed);
  const m = new THREE.MeshStandardMaterial({
    roughness: 0.9,
    metalness: 0,
    map,
    emissiveMap: emissive,
    emissive: new THREE.Color(0xffffff),
    emissiveIntensity: windowGlow,
  });
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec4 vFacade;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec3 fScale = vec3(1.0);
        float fSeed = 0.0;
        #ifdef USE_INSTANCING
          fScale = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
          fSeed = fract(sin(dot(instanceMatrix[3].xz, vec2(12.9898, 78.233))) * 43758.5453);
        #endif
        bool fSideX = abs(normal.x) > 0.5;
        float fFaceW = fSideX ? fScale.z : fScale.x;
        float fAlong = (fSideX ? position.z : position.x) * fFaceW + 0.5 * fFaceW;
        float fCols = max(1.0, floor(fFaceW / ${COL_W.toFixed(2)} + 0.5));
        float fFloors = max(1.0, floor(fScale.y / ${FLOOR_H.toFixed(2)} + 0.35));
        vFacade = vec4(
          fAlong / fFaceW * fCols + floor(fSeed * 8.0),
          position.y * fFloors,
          normal.y > 0.5 ? 1.0 : 0.0,
          floor(fract(fSeed * 7.13) * 7.0)
        );`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec4 vFacade;')
      .replace(
        '#include <map_fragment>',
        `float fMask = 1.0;
        float fRoof = step(0.5, vFacade.z);
        vec2 fCont = vFacade.xy / 8.0;
        float fRow = vFacade.y < 1.0 ? vFacade.y : 1.0 + mod(vFacade.y - 1.0 + vFacade.w, 7.0);
        vec2 fUv = vec2(fract(vFacade.x / 8.0), fRow / 8.0);
        vec4 fTex = textureGrad(map, fUv, dFdx(fCont), dFdy(fCont));
        fMask = mix(step(0.75, fTex.a), 1.0, fRoof);
        vec3 fBase = mix(fTex.rgb, vec3(0.58, 0.57, 0.55), fRoof);
        float fAo = mix(mix(0.55, 1.0, smoothstep(0.0, 0.45, vFacade.y)), 1.0, fRoof);
        diffuseColor.rgb *= fBase * fAo;`,
      )
      .replace(
        '#include <color_fragment>',
        `#if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA )
          diffuseColor.rgb *= mix(vec3(1.0), vColor.rgb, fMask);
        #endif`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        // Glass is smooth and mirror-like (reflects the sky environment); walls stay matte.
        `float roughnessFactor = mix(0.12, roughness, fMask);`,
      )
      .replace('#include <metalnessmap_fragment>', `float metalnessFactor = mix(0.55, metalness, fMask);`)
      .replace(
        '#include <emissivemap_fragment>',
        `#ifdef USE_EMISSIVEMAP
          totalEmissiveRadiance *= textureGrad(emissiveMap, fUv, dFdx(fCont), dFdy(fCont)).rgb * (1.0 - fRoof);
        #endif`,
      );
  };
  m.customProgramCacheKey = () => 'facade';
  return m;
}

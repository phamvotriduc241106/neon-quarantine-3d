import * as THREE from 'three';

const NOISE_GLSL = /* glsl */ `
  float nqHash(vec3 p) {
    p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3));
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }
  float nqNoise(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(nqHash(i), nqHash(i + vec3(1,0,0)), f.x), mix(nqHash(i + vec3(0,1,0)), nqHash(i + vec3(1,1,0)), f.x), f.y),
      mix(mix(nqHash(i + vec3(0,0,1)), nqHash(i + vec3(1,0,1)), f.x), mix(nqHash(i + vec3(0,1,1)), nqHash(i + vec3(1,1,1)), f.x), f.y),
      f.z);
  }
`;

/**
 * Uniforms shared by every material on one actor, so the whole body rims,
 * and burns away, together.
 */
export function createShadingUniforms(rimColor, rimStrength = 1, lift = 1, veins = 0) {
  return {
    uRimColor: { value: new THREE.Color(rimColor) },
    uRimStrength: { value: rimStrength },
    uDissolve: { value: 0 },
    uLift: { value: lift },
    uVeins: { value: veins }
  };
}

/**
 * Adds a coloured silhouette rim and a burning dissolve to a standard material.
 * The rim is what keeps small figures readable against a dark, wet floor.
 */
export function shadeCharacter(material, uniforms) {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBindPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBindPos = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vBindPos;
        uniform vec3 uRimColor;
        uniform float uRimStrength;
        uniform float uDissolve;
        uniform float uLift;
        uniform float uVeins;
        ${NOISE_GLSL}`)
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
        float nqBurn = 1.0;
        if (uDissolve > 0.0) {
          float n = nqNoise(vBindPos * 9.0) * 0.65 + nqNoise(vBindPos * 23.0) * 0.35;
          float cut = uDissolve * 1.1;
          if (n < cut) discard;
          nqBurn = smoothstep(0.0, 0.13, n - cut);
        }`)
      .replace('#include <opaque_fragment>', `
        float nqFacing = saturate(dot(normal, normalize(vViewPosition)));
        float nqRim = pow(1.0 - nqFacing, 3.4);
        outgoingLight = outgoingLight * uLift + uRimColor * nqRim * uRimStrength;
        if (uVeins > 0.0) {
          // Infection glowing through the skin: thin ridges of two noise fields.
          float ridgeA = 1.0 - abs(nqNoise(vBindPos * 7.0) * 2.0 - 1.0);
          float ridgeB = 1.0 - abs(nqNoise(vBindPos * 13.0 + 4.0) * 2.0 - 1.0);
          float vein = pow(ridgeA, 16.0) + pow(ridgeB, 22.0) * 0.6;
          float patches = smoothstep(0.42, 0.68, nqNoise(vBindPos * 2.6 + 11.0));
          outgoingLight += uRimColor * vein * patches * uVeins * 1.5;
        }
        outgoingLight = mix(uRimColor * 7.0 + vec3(0.6), outgoingLight, nqBurn);
        #include <opaque_fragment>`);
  };
  material.customProgramCacheKey = () => 'nq-character';
  return material;
}

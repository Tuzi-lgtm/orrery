import { useMemo } from "react";
import { Vector2, Vector3, type Texture } from "three";

const NOISE = /* glsl */ `
float pHash(vec3 p) {
  p = fract(p * 0.3183099 + vec3(0.11, 0.17, 0.23));
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float pNoise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  vec3 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(pHash(i), pHash(i + vec3(1.0, 0.0, 0.0)), u.x),
        mix(pHash(i + vec3(0.0, 1.0, 0.0)), pHash(i + vec3(1.0, 1.0, 0.0)), u.x), u.y),
    mix(mix(pHash(i + vec3(0.0, 0.0, 1.0)), pHash(i + vec3(1.0, 0.0, 1.0)), u.x),
        mix(pHash(i + vec3(0.0, 1.0, 1.0)), pHash(i + vec3(1.0, 1.0, 1.0)), u.x), u.y),
    u.z);
}
float pFbm(vec3 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * pNoise(p);
    p = p * 2.05 + 0.17;
    a *= 0.5;
  }
  return v;
}
`;

export function PlanetMaterial({
  map,
  fallbackColor,
  bumpMap,
  bumpScale,
  roughness,
  gas,
  atmosphere,
  detail,
  center,
  ring,
}: {
  /** Absent until the texture worker delivers it. */
  map?: Texture | null;
  fallbackColor: string;
  bumpMap?: Texture | null;
  bumpScale: number;
  roughness: number;
  gas: boolean;
  atmosphere: boolean;
  /**
   * 1 adds procedural grain to colour and normals, which gives the painted
   * maps some tooth. 0 for photographic maps, which already have their own.
   */
  detail: number;
  /** World position of the body, kept current by the caller every frame. */
  center: Vector3;
  /** Ring plane, for the shadow the rings cast on the planet. World units. */
  ring?: { inner: number; outer: number; normal: Vector3 } | null;
}) {
  const extras = useMemo(
    () => ({
      uGas: { value: gas ? 1 : 0 },
      uAtmos: { value: atmosphere ? 1 : 0 },
      uDetail: { value: detail },
      uCenter: { value: center },
      uRingN: { value: new Vector3(0, 1, 0) },
      uRingR: { value: new Vector2(0, 0) },
    }),
    [gas, atmosphere, detail, center],
  );
  extras.uDetail.value = detail;
  if (ring) {
    extras.uRingN.value.copy(ring.normal);
    extras.uRingR.value.set(ring.inner, ring.outer);
  } else {
    extras.uRingR.value.set(0, 0);
  }

  return (
    <meshStandardMaterial
      // Remount when the map arrives. The material is first compiled without
      // one (the worker has not delivered yet), so the program has no USE_MAP;
      // three does not recompile just because .map was assigned later, and the
      // texture would never be sampled -- planets stayed flat white.
      key={map ? "mapped" : "flat"}
      map={map ?? undefined}
      // three multiplies map by color, so the tint has to be white once the
      // map is in -- otherwise every surface would be shaded twice.
      color={map ? "#ffffff" : fallbackColor}
      bumpMap={bumpMap ?? undefined}
      bumpScale={bumpScale}
      roughness={roughness}
      metalness={0.04}
      onBeforeCompile={(shader) => {
        shader.uniforms.uGas = extras.uGas;
        shader.uniforms.uAtmos = extras.uAtmos;
        shader.uniforms.uDetail = extras.uDetail;
        shader.uniforms.uCenter = extras.uCenter;
        shader.uniforms.uRingN = extras.uRingN;
        shader.uniforms.uRingR = extras.uRingR;
        shader.vertexShader = shader.vertexShader
          .replace(
            "#include <common>",
            `#include <common>\nvarying vec3 vObjPos;\nvarying vec3 vWorldPos;`,
          )
          .replace(
            "#include <begin_vertex>",
            `#include <begin_vertex>\nvObjPos = normalize(position);\nvWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
          );
        shader.fragmentShader = shader.fragmentShader
          .replace(
            "#include <common>",
            `#include <common>\nvarying vec3 vObjPos;\nvarying vec3 vWorldPos;\nuniform float uGas;\nuniform float uAtmos;\nuniform float uDetail;\nuniform vec3 uCenter;\nuniform vec3 uRingN;\nuniform vec2 uRingR;\n${NOISE}`,
          )
          .replace(
            "#include <normal_fragment_maps>",
            `#include <normal_fragment_maps>
             float grainN = pFbm(vObjPos * mix(34.0, 18.0, uGas));
             float bandN = sin(vObjPos.y * 52.0 * uGas + grainN * 2.4);
             // Kept small: at the old strength the shadow edge on rocky
             // worlds was a chewed line, and on the giants a row of fingers.
             normal = normalize(normal + vObjPos * uDetail * ((grainN - 0.5) * mix(0.12, 0.04, uGas) + bandN * 0.012 * uGas));
            `,
          )
          .replace(
            "#include <map_fragment>",
            `#include <map_fragment>
             float g = pFbm(vObjPos * mix(58.0, 30.0, uGas));
             float swirl = pFbm(vec3(vObjPos.x, vObjPos.y * 3.4, vObjPos.z) * 7.0);
             diffuseColor.rgb *= mix(1.0, 0.88 + g * 0.2 + swirl * 0.05 * uGas, uDetail);
            `,
          )
          .replace(
            "#include <opaque_fragment>",
            `// The Sun sits at the world origin.
             vec3 toSun = normalize(-vWorldPos);
             // Shadow of the rings on the globe: follow the ray to the Sun and
             // see whether it crosses the ring plane inside the ring.
             float ringDot = dot(toSun, uRingN);
             if (uRingR.y > 0.0 && abs(ringDot) > 1e-4) {
               float tRing = dot(uCenter - vWorldPos, uRingN) / ringDot;
               if (tRing > 0.0) {
                 float rr = length(vWorldPos + toSun * tRing - uCenter);
                 float band = smoothstep(uRingR.x, uRingR.x * 1.05, rr) * (1.0 - smoothstep(uRingR.y * 0.96, uRingR.y, rr));
                 outgoingLight *= 1.0 - 0.55 * band;
               }
             }
             #include <opaque_fragment>
             if (uAtmos > 0.5) {
               // Air only glows where the Sun reaches it. Unmasked, the blue
               // rim ran all the way round the night side.
               float day = smoothstep(-0.2, 0.35, dot(normalize(vWorldPos - uCenter), toSun));
               float fres = pow(1.0 - max(dot(normalize(normal), normalize(vViewPosition)), 0.0), 2.5);
               gl_FragColor.rgb += vec3(0.22, 0.42, 0.95) * fres * 0.5 * day;
             }
            `,
          );
      }}
      customProgramCacheKey={() =>
        `planet-${gas ? 1 : 0}-${atmosphere ? 1 : 0}-${map ? 1 : 0}-lit3`
      }
    />
  );
}

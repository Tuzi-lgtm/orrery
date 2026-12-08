import { Html, Line } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef, useState } from "react";
import {
  AdditiveBlending,
  BackSide,
  BufferGeometry,
  DoubleSide,
  Group,
  MathUtils,
  NormalBlending,
  ShaderMaterial,
  Vector3,
} from "three";
import { GALAXY_MYR_PER_SEC, galaxyTimeRef, useSolar } from "@/lib/solar/store";
import {
  GALAXY_ARM_ROT,
  GALAXY_BAR_ANGLE,
  GALAXY_BAR_LEN,
  GALAXY_CENTER,
  GALAXY_PATTERN_PERIOD,
  GALAXY_PITCH,
  GALAXY_RADIUS,
  GALAXY_SPUR_PITCH,
  GALAXY_SUN_ANGLE,
  GALAXY_SUN_R,
} from "@/lib/solar/galaxy-generate";
import { requestGalaxy, type GalaxyGeometries } from "@/lib/solar/galaxy-client";
import { BlackHole } from "./black-hole";
import { CAM_POS, GALAXY_CENTER_VEC } from "./galaxy-space";
import { usePick } from "./use-pick";


const STAR_VERT = /* glsl */ `
attribute vec3 color;
attribute float aSize;
uniform float uTime;
uniform vec3 uCenter;
uniform float uSize;
uniform float uPattern;
varying vec3 vColor;
varying vec3 vWorld;
void main() {
  vColor = color;
  vec3 p = position - uCenter;
  float ang = -uTime * 6.2831853 / uPattern;
  float c = cos(ang);
  float s = sin(ang);
  vec3 q = vec3(c * p.x - s * p.z, p.y, s * p.x + c * p.z) + uCenter;
  vWorld = q;
  vec4 mv = modelViewMatrix * vec4(q, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = max(aSize * uSize * (260.0 / max(-mv.z, 1.0)), 0.35);
}
`;

const STAR_FRAG = /* glsl */ `
uniform float uOpacity;
uniform vec3 uCenter;
varying vec3 vColor;
varying vec3 vWorld;
void main() {
  float dist = length(vWorld - uCenter);
  if (dist < 4.0) discard;
  vec2 uv = gl_PointCoord * 2.0 - 1.0;
  float d = dot(uv, uv);
  float fall = max(0.0, 1.0 - d);
  float a = uOpacity * exp(-d * 3.4) * fall * 1.55;
  a *= smoothstep(4.0, 6.4, dist);
  if (a < 0.02) discard;
  gl_FragColor = vec4(vColor * a, a);
}
`;


function GalaxyCloud({
  geometry,
  size,
  opacity,
  fadeRef,
  additive = true,
  renderOrder = 0,
  awayOnly = false,
}: {
  geometry: BufferGeometry;
  size: number;
  opacity: number;
  fadeRef: { current: number };
  additive?: boolean;
  renderOrder?: number;
  /** Fade out as the camera nears the centre: nothing of this cloud beside Sgr A*. */
  awayOnly?: boolean;
}) {
  const mat = useRef<ShaderMaterial>(null);
  useFrame(({ camera }) => {
    const m = mat.current;
    if (!m) return;
    m.uniforms.uTime.value = galaxyTimeRef.current;
    const away = awayOnly
      ? MathUtils.smoothstep(camera.position.distanceTo(GALAXY_CENTER_VEC), 170, 320)
      : 1;
    m.uniforms.uOpacity.value = opacity * fadeRef.current * away;
  });
  return (
    <points geometry={geometry} renderOrder={renderOrder}>
      <shaderMaterial
        ref={mat}
        vertexShader={STAR_VERT}
        fragmentShader={STAR_FRAG}
        uniforms={{
          uTime: { value: 0 },
          uCenter: { value: GALAXY_CENTER_VEC },
          uCamera: { value: CAM_POS },
          uSize: { value: size },
          uOpacity: { value: opacity },
          uPattern: { value: GALAXY_PATTERN_PERIOD },
        }}
        transparent
        depthWrite={false}
        depthTest
        blending={additive ? AdditiveBlending : NormalBlending}
        toneMapped={false}
      />
    </points>
  );
}

const VOL_VERT = /* glsl */ `
varying vec3 vRel;
uniform vec3 uCenter;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vRel = w.xyz - uCenter;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

const VOL_FRAG = /* glsl */ `
varying vec3 vRel;
uniform float uTime;
uniform float uOpacity;
uniform float uRot;
uniform float uPitch;
uniform float uBar;
uniform float uBarLen;
uniform float uSunAngle;
uniform float uSunR;
uniform float uSpurPitch;
uniform vec3 uCenter;
uniform vec3 uCamera;
uniform float uPattern;

const float PI = 3.14159265;

float hn(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}
float vn(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hn(i), hn(i + vec2(1.0, 0.0)), f.x),
    mix(hn(i + vec2(0.0, 1.0)), hn(i + vec2(1.0, 1.0)), f.x),
    f.y
  );
}
float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.58;
  for (int i = 0; i < 3; i++) {
    v += a * vn(p);
    p = p * 2.02 + vec2(13.4, 8.2);
    a *= 0.42;
  }
  return v;
}
// The arms' meander. Must stay identical to armWiggle() in galaxy-generate.ts,
// or the stars slide off the glow.
float wig(float lr, float ang) {
  return 0.14 * sin(5.0 * lr + 2.0 * ang + 1.7) + 0.08 * sin(11.0 * lr - 3.0 * ang + 1.3);
}

// The arms at one point of the disc, without the noise: cheap enough to ask
// for again above and below the sheet.
float armsLite(vec2 p) {
  float r = length(p);
  float lr = log(max(r, 1.0) / uBarLen);
  float ang = atan(p.y, p.x);
  float m = mod(ang - uRot - lr / uPitch - wig(lr, ang), PI);
  float sMaj = m > PI * 0.5 ? m - PI : m;
  float sMin = m - PI * 0.5;
  float major = exp(-pow(sMaj / 0.70, 2.0)) * 0.5 + exp(-pow(sMaj / 0.27, 2.0));
  float minor = exp(-pow(sMin / 0.24, 2.0)) * (1.0 - smoothstep(540.0, 774.0, r)) * 0.39;
  return (major + minor) * smoothstep(uBarLen * 0.92, uBarLen * 1.4, r);
}

void main() {
  float r = length(vRel.xz);
  float R = 900.0;
  if (r > R) discard;
  float angOff = -uTime * 6.2831853 / uPattern;
  float c = cos(angOff);
  float s = sin(angOff);
  vec2 rest = vec2(c * vRel.x + s * vRel.z, -s * vRel.x + c * vRel.z);
  float ang = atan(rest.y, rest.x);
  float lr = log(max(r, 1.0) / uBarLen);

  float nBig = fbm(rest * 0.0075);
  float nMid = fbm(rest * 0.018 + 14.0);
  float nShape = fbm((rest + (nBig - 0.5) * 42.0) * 0.01);

  // Signed spiral phase to the nearer major arm (leaving the bar's two ends)
  // and to the nearer minor arm (halfway between). Positive is the inner edge.
  float spiral = ang - uRot - lr / uPitch - wig(lr, ang);
  float m = mod(spiral, PI);
  float sMaj = m > PI * 0.5 ? m - PI : m;
  float sMin = m - PI * 0.5;

  // Arms begin at the ends of the bar. They used to spiral into the nucleus.
  float armIn = smoothstep(uBarLen * 0.92, uBarLen * 1.4, r);
  float edge = pow(1.0 - smoothstep(R * 0.5, R * 0.995, r), 1.7);
  float knots = mix(0.3, 1.0, pow(nShape, 1.5)) * mix(0.7, 1.15, nMid);
  float ridge = exp(-pow(sMaj / 0.27, 2.0));
  float halo = exp(-pow(sMaj / 0.70, 2.0));
  float ridgeMin = exp(-pow(sMin / 0.24, 2.0)) * (1.0 - smoothstep(R * 0.6, R * 0.86, r));
  float major = (halo * 0.5 + ridge) * knots * armIn;
  float minor = ridgeMin * 0.5 * mix(0.45, 1.1, nMid) * armIn;

  // The Orion spur: a short arc through the Sun, steeper than the arms.
  float dl = log(max(r, 1.0) / uSunR);
  float dA = ang - uSunAngle - dl / (uPitch * uSpurPitch);
  dA = atan(sin(dA), cos(dA));
  float spur = exp(-pow(dA * r / 30.0, 2.0)) * exp(-pow((dl - 0.05) / 0.085, 2.0)) * 0.3 * mix(0.5, 1.1, nMid);

  // Depth. The arms are a slab of gas, not paint on a sheet: the same view
  // ray also passes through them above and below the mid-plane, further along
  // or further back. Half the light stays on the sheet and a quarter each is
  // taken from where the ray crosses 11 units up and 11 down, so an arm seen
  // at an angle has a near wall and a far wall, and face-on nothing changes.
  vec3 ray = normalize(vRel + uCenter - uCamera);
  vec2 lean = ray.xz / max(abs(ray.y), 0.2) * 11.0;
  lean = vec2(c * lean.x + s * lean.y, -s * lean.x + c * lean.y);
  float deep = (armsLite(rest + lean) + armsLite(rest - lean)) * knots;
  float arms = (major + minor) * 0.5 + deep * 0.25 + spur;

  // Bar and bulge. The bulge is cuspy (it climbs all the way in) and small.
  // It was a gaussian 0.3 R wide painted flat gold, which is where the beige
  // fog over the inner disc came from.
  vec2 bdir = vec2(cos(uBar), sin(uBar));
  float along = rest.x * bdir.x + rest.y * bdir.y;
  float perp = rest.x * bdir.y - rest.y * bdir.x;
  float bar = exp(-pow(perp / 52.0, 2.0)) * exp(-pow(along / (uBarLen * 0.9), 2.0));
  float bulge = exp(-r / 58.0);

  // The old disc: a smooth exponential, warm inside and lavender outside.
  float disc = exp(-r / (R * 0.42));
  float tIn = 1.0 - smoothstep(R * 0.06, R * 0.27, r);

  vec3 warm = vec3(1.0, 0.86, 0.66);
  vec3 lav = vec3(0.40, 0.48, 0.92);
  vec3 blue = vec3(0.40, 0.66, 1.0);
  vec3 pink = vec3(1.0, 0.30, 0.50);
  vec3 discCol = mix(lav, warm, tIn);
  vec3 armCol = mix(blue, vec3(0.96, 0.9, 0.84), tIn * 0.55);

  float hiiN = fbm(rest * 0.07 + 6.0) * fbm(rest * 0.19 + 19.0);
  // Pink only on the ridge, just outside the dust lane, where stars form.
  float nursery = (exp(-pow((sMaj - 0.06) / 0.2, 2.0)) + ridgeMin * 0.6) * armIn * edge;
  float hii = pow(clamp(hiiN * 2.2, 0.0, 1.0), 4.3) * nursery * mix(0.5, 1.2, nShape);

  // The bulge is a ball of stars, and a sheet can only stand in for a ball
  // from above. Seen at a grazing angle (the view from beside Sgr A*) it is a
  // flat beige floor, so the warm centre fades there and the bar's own
  // volumes carry it.
  float mu = abs(normalize(uCamera - (vRel + uCenter)).y);
  float ball = smoothstep(0.12, 0.55, mu);

  vec3 e = discCol * (0.06 + disc * 0.38) * mix(0.6, 1.1, nBig) * edge * mix(1.0, ball, tIn);
  e += armCol * arms * (0.1 + disc * 0.78) * edge;
  e += armCol * ridge * knots * armIn * pow(nMid, 2.2) * 0.3 * edge;
  e += pink * hii * 0.95;
  e += mix(warm, vec3(1.0, 0.94, 0.82), bulge) * (bar * 0.3 + bulge * 0.6) * mix(0.8, 1.1, nMid) * ball;

  // Nothing right in front of the lens: a flat sheet a few units from the
  // camera can only read as fog.
  float dCam = distance(uCamera, vRel + uCenter);
  e *= smoothstep(22.0, 150.0, dCam);
  e *= smoothstep(10.0, 26.0, length(vRel)) * uOpacity;
  // The cut-off has to be far below one screen level. These are linear
  // values and the screen is sRGB: 0.004 here is a step of 12 levels, which
  // drew a hard rim around the whole disc.
  if (max(e.r, max(e.g, e.b)) < 0.0002) discard;
  gl_FragColor = vec4(e, 1.0);
}
`;

function GalaxyVolume({ fadeRef }: { fadeRef: { current: number } }) {
  const mat = useRef<ShaderMaterial>(null);
  useFrame(({ camera }) => {
    if (!mat.current) return;
    mat.current.uniforms.uTime.value = galaxyTimeRef.current;
    mat.current.uniforms.uOpacity.value = fadeRef.current;
    // Written through the material: a uniforms object handed over as a prop
    // is not the one the renderer reads.
    mat.current.uniforms.uCamera.value.copy(camera.position);
  });
  return (
    <mesh
      position={[GALAXY_CENTER.x, 0, GALAXY_CENTER.z]}
      rotation={[-Math.PI / 2, 0, 0]}
      renderOrder={-1}
    >
      <circleGeometry args={[GALAXY_RADIUS * 1.04, 96]} />
      <shaderMaterial
        ref={mat}
        vertexShader={VOL_VERT}
        fragmentShader={VOL_FRAG}
        uniforms={{
          uTime: { value: 0 },
          uOpacity: { value: 1 },
          uCenter: { value: GALAXY_CENTER_VEC },
          uRot: { value: GALAXY_ARM_ROT },
          uPitch: { value: GALAXY_PITCH },
          uBar: { value: GALAXY_BAR_ANGLE },
          uBarLen: { value: GALAXY_BAR_LEN },
          uSunAngle: { value: GALAXY_SUN_ANGLE },
          uSunR: { value: GALAXY_SUN_R },
          uSpurPitch: { value: GALAXY_SPUR_PITCH },
          uCamera: { value: new Vector3() },
          uPattern: { value: GALAXY_PATTERN_PERIOD },
        }}
        transparent
        depthWrite={false}
        depthTest
        side={DoubleSide}
        blending={AdditiveBlending}
        toneMapped={false}
      />
    </mesh>
  );
}

/**
 * Dust lanes.
 *
 * Deliberately a separate pass with NormalBlending. Everything else in the
 * galaxy is additive, and additive blending can only ADD light -- mixing the
 * colour toward brown inside the additive shader still brightened the pixel,
 * which is why this galaxy never had readable lanes. Lanes have to be able to
 * subtract, so they are drawn last, over the star clouds they occlude.
 */
const DUST_FRAG = /* glsl */ `
varying vec3 vRel;
uniform float uTime;
uniform float uOpacity;
uniform float uRot;
uniform float uPitch;
uniform float uBarLen;
uniform float uPattern;
uniform vec3 uCenter;
uniform vec3 uCamera;

const float PI = 3.14159265;

float dhn(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float dvn(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(dhn(i), dhn(i + vec2(1.0, 0.0)), f.x),
             mix(dhn(i + vec2(0.0, 1.0)), dhn(i + vec2(1.0, 1.0)), f.x), f.y);
}
float dfbm(vec2 p) {
  float v = 0.0, a = 0.58;
  for (int i = 0; i < 4; i++) { v += a * dvn(p); p = p * 2.03 + vec2(11.7, 4.3); a *= 0.46; }
  return v;
}
// The arms' meander. Must stay identical to armWiggle() in galaxy-generate.ts,
// or the stars slide off the glow.
float wig(float lr, float ang) {
  return 0.14 * sin(5.0 * lr + 2.0 * ang + 1.7) + 0.08 * sin(11.0 * lr - 3.0 * ang + 1.3);
}

void main() {
  float r = length(vRel.xz);
  float R = 900.0;
  if (r > R) discard;
  float angOff = -uTime * 6.2831853 / uPattern;
  float c = cos(angOff), s = sin(angOff);
  vec2 rest = vec2(c * vRel.x + s * vRel.z, -s * vRel.x + c * vRel.z);
  float ang = atan(rest.y, rest.x);
  float lr = log(max(r, 1.0) / uBarLen);

  float spiral = ang - uRot - lr / uPitch - wig(lr, ang);
  float m = mod(spiral, PI);
  float sMaj = m > PI * 0.5 ? m - PI : m;   // signed: positive = inner edge
  float sMin = m - PI * 0.5;

  float drift = dvn(rest * 0.012 + 3.0);      // the lane wanders in and out
  float brk = dfbm(rest * 0.028 + 21.0);      // and comes and goes
  float fine = dfbm(rest * 0.08 + 5.0);       // filaments

  // The lane rides the INNER edge of its arm, as a density-wave lane does.
  // It was one unbroken ribbon of constant width on the outer edge, which
  // read as a line drawn with a pencil.
  float off = 0.24 + (drift - 0.5) * 0.17;
  float wid = mix(0.045, 0.125, fine);
  float lane = exp(-pow((sMaj - off) / wid, 2.0));
  float laneMin = exp(-pow((sMin - off * 0.9) / (wid * 0.9), 2.0)) * 0.55
                * (1.0 - smoothstep(R * 0.58, R * 0.84, r));
  lane = (lane + laneMin) * mix(0.22, 1.0, smoothstep(0.22, 0.66, brk)) * mix(0.55, 1.2, fine);

  // Feathers: short dark spurs that leave the lane and cross the arm at a
  // steeper pitch. Whole-number frequency in the angle, so no seam.
  float fe = sin(26.0 * (ang - lr / (uPitch * 3.4)) + 6.0 * drift);
  float feather = pow(max(fe, 0.0), 5.0) * exp(-pow((sMaj + 0.16) / 0.40, 2.0))
                * smoothstep(0.36, 0.70, brk) * 0.42;

  float floc = pow(dfbm(rest * 0.019 + 40.0), 2.1) * 0.42;

  // Arm lanes stop where the arms do, at the ends of the bar.
  float armIn = smoothstep(uBarLen * 0.95, uBarLen * 1.45, r);
  float outer = 1.0 - smoothstep(R * 0.46, R * 0.86, r);

  float a = ((lane * 0.74 + feather) * armIn + floc * 0.2 * smoothstep(60.0, 170.0, r)) * outer;
  // Seen at a low angle the view ray runs a long way through the dust layer:
  // the lanes deepen and the thin dust between them adds up to a dark band,
  // the one that cuts an edge-on galaxy in two.
  float mu = abs(normalize(uCamera - (vRel + uCenter)).y);
  float graze = 1.0 - smoothstep(0.08, 0.6, mu);
  a = a * (1.0 + graze * 0.9)
    + graze * graze * 0.34 * mix(0.5, 1.2, brk) * smoothstep(40.0, 150.0, r) * (1.0 - smoothstep(R * 0.4, R * 0.8, r));
  a *= uOpacity;
  if (a < 0.012) discard;
  // Linear values: these are a dark red-brown on screen. The old pair went
  // up to 0.16, a mid brown that glowed against black sky past the rim.
  vec3 col = mix(vec3(0.012, 0.007, 0.006), vec3(0.07, 0.036, 0.022), fine);
  gl_FragColor = vec4(col, clamp(a, 0.0, 0.64));
}
`;

function GalaxyDust({ fadeRef }: { fadeRef: { current: number } }) {
  const mat = useRef<ShaderMaterial>(null);
  useFrame(({ camera }) => {
    if (!mat.current) return;
    mat.current.uniforms.uTime.value = galaxyTimeRef.current;
    mat.current.uniforms.uOpacity.value = fadeRef.current;
    mat.current.uniforms.uCamera.value.copy(camera.position);
  });
  return (
    <mesh
      position={[GALAXY_CENTER.x, 0, GALAXY_CENTER.z]}
      rotation={[-Math.PI / 2, 0, 0]}
      renderOrder={12}
    >
      <circleGeometry args={[GALAXY_RADIUS * 1.04, 96]} />
      <shaderMaterial
        ref={mat}
        vertexShader={VOL_VERT}
        fragmentShader={DUST_FRAG}
        uniforms={{
          uTime: { value: 0 },
          uOpacity: { value: 1 },
          uCenter: { value: GALAXY_CENTER_VEC },
          uRot: { value: GALAXY_ARM_ROT },
          uPitch: { value: GALAXY_PITCH },
          uBarLen: { value: GALAXY_BAR_LEN },
          uPattern: { value: GALAXY_PATTERN_PERIOD },
          uCamera: { value: new Vector3() },
        }}
        transparent
        depthWrite={false}
        depthTest={false}
        side={DoubleSide}
        blending={NormalBlending}
        toneMapped={false}
      />
    </mesh>
  );
}

/**
 * The bulge and the bar as real volumes.
 *
 * Each is a gaussian ellipsoid of light, and the light a view ray gathers
 * crossing one has a closed form, so every pixel gets the exact answer from
 * any angle with no marching. That is what lets the bulge stand up out of
 * the disc when the galaxy is tilted. (The two ellipsoid meshes that used to
 * be here shaded every pixel at their own surface, where the falloff is
 * e^-4.4: they drew next to nothing.)
 *
 * It is drawn twice, split where the ray meets the mid-plane: the part
 * behind the plane before the dust, the part in front of it after. So a dust
 * lane on the near side crosses in front of the bulge, and the bulge rises
 * in front of the lanes on the far side.
 */
const BULGE_VERT = /* glsl */ `
varying vec3 vWorld;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

const BULGE_FRAG = /* glsl */ `
varying vec3 vWorld;
uniform vec3 uCenter;
uniform vec3 uCamera;
uniform float uTime;
uniform float uPattern;
uniform float uBar;
uniform float uOpacity;
uniform float uFront;

float erfA(float x) {
  float x2 = x * x;
  return sign(x) * sqrt(1.0 - exp(-x2 * (1.2732395 + 0.147 * x2) / (1.0 + 0.147 * x2)));
}

// Light gathered from t0 to t1 along o + t d through exp(-|p / radii|^2).
float column(vec3 o, vec3 d, vec3 radii, float t0, float t1) {
  vec3 mo = o / radii;
  vec3 md = d / radii;
  float A = dot(md, md);
  float B = dot(mo, md);
  float C = dot(mo, mo);
  float sa = sqrt(A);
  return exp(min(B * B / A - C, 0.0)) * 0.8862269 / sa
       * (erfA(sa * t1 + B / sa) - erfA(sa * t0 + B / sa));
}

void main() {
  vec3 o = uCamera - uCenter;
  vec3 d = normalize(vWorld - uCamera);
  // Into the bar's own frame, which turns with the pattern.
  float phi = uBar - uTime * 6.2831853 / uPattern;
  float cp = cos(phi), sp = sin(phi);
  vec3 ob = vec3(o.x * cp + o.z * sp, o.y, -o.x * sp + o.z * cp);
  vec3 db = vec3(d.x * cp + d.z * sp, d.y, -d.x * sp + d.z * cp);

  float tp = abs(db.y) > 1e-4 ? -ob.y / db.y : -1.0;
  float t0 = 0.0;
  float t1 = 4000.0;
  if (tp > 0.0) {
    if (uFront > 0.5) t1 = tp; else t0 = tp;
  } else if (uFront < 0.5) {
    discard;
  }
  float bulge = column(ob, db, vec3(96.0, 62.0, 80.0), t0, t1);
  float bar = column(ob, db, vec3(178.0, 27.0, 44.0), t0, t1);
  float light = (bulge + bar * 0.75) * 0.0052;
  // From inside the bulge this would be a wash over the whole sky, so it is
  // gone by the time the camera is beside Sagittarius A* (165 out at most).
  light *= smoothstep(170.0, 320.0, length(o)) * uOpacity;
  if (light < 0.0003) discard;
  vec3 col = mix(vec3(1.0, 0.84, 0.62), vec3(1.0, 0.94, 0.82), clamp(light * 1.6, 0.0, 1.0));
  gl_FragColor = vec4(col * light, 1.0);
}
`;

function BulgeVolume({ fadeRef, front }: { fadeRef: { current: number }; front: boolean }) {
  const mat = useRef<ShaderMaterial>(null);
  useFrame(({ camera }) => {
    const m = mat.current;
    if (!m) return;
    m.uniforms.uTime.value = galaxyTimeRef.current;
    m.uniforms.uOpacity.value = fadeRef.current;
    m.uniforms.uCamera.value.copy(camera.position);
  });
  return (
    <mesh
      position={[GALAXY_CENTER.x, 0, GALAXY_CENTER.z]}
      scale={[420, 190, 420]}
      renderOrder={front ? 13 : -2}
    >
      <sphereGeometry args={[1, 24, 16]} />
      <shaderMaterial
        ref={mat}
        vertexShader={BULGE_VERT}
        fragmentShader={BULGE_FRAG}
        uniforms={{
          uTime: { value: 0 },
          uOpacity: { value: 0 },
          uFront: { value: front ? 1 : 0 },
          uBar: { value: GALAXY_BAR_ANGLE },
          uPattern: { value: GALAXY_PATTERN_PERIOD },
          uCenter: { value: GALAXY_CENTER_VEC },
          uCamera: { value: new Vector3() },
        }}
        transparent
        depthWrite={false}
        depthTest={false}
        side={BackSide}
        blending={AdditiveBlending}
        toneMapped={false}
      />
    </mesh>
  );
}

export function MilkyWay() {
  const group = useRef<Group>(null);
  const here = useRef<Group>(null);
  const sgrStick = useRef<Group>(null);
  const hereStick = useRef<Group>(null);
  const { camera } = useThree();
  const visible = useSolar((s) => s.galaxyView);
  const showLabels = useSolar((s) => s.showLabels && !s.clean);
  const sgrASelected = useSolar((s) => s.sgrASelected);
  const selectSgrA = useSolar((s) => s.selectSgrA);
  const fade = useRef(0);
  const pick = usePick(() => selectSgrA(!sgrASelected));

  // ~460k points. Nobody pays for it until they open this view, and the work
  // itself now happens in a worker -- before both, MilkyWay is an empty group.
  const [clouds, setClouds] = useState<GalaxyGeometries | null>(null);
  const requested = useRef(false);

  useEffect(() => {
    if (!visible || requested.current) return;
    requested.current = true;
    let live = true;
    void requestGalaxy().then((built) => {
      if (!live) {
        for (const geometry of Object.values(built)) geometry.dispose();
        return;
      }
      setClouds(built);
    });
    return () => {
      live = false;
    };
  }, [visible]);

  useEffect(() => {
    if (!clouds) return;
    return () => {
      for (const geometry of Object.values(clouds)) geometry.dispose();
    };
  }, [clouds]);

  useFrame((_, delta) => {
    const d = Math.min(delta, 0.1);
    const { paused, speed } = useSolar.getState();
    if (!visible) {
      fade.current = 0;
      if (group.current) group.current.visible = false;
      return;
    }
    if (!paused) galaxyTimeRef.current += d * speed * GALAXY_MYR_PER_SEC;
    fade.current = Math.min(1, fade.current + d * 2.8);
    CAM_POS.copy(camera.position);
    if (group.current) group.current.visible = true;
    if (here.current) {
      const cx = GALAXY_CENTER.x;
      const cz = GALAXY_CENTER.z;
      const r = Math.hypot(cx, cz);
      const base = Math.atan2(-cz, -cx);
      // Same rigid pattern as the clouds, so the Sun stays pinned to the
      // Orion spur it is drawn sitting in.
      const ang =
        base - (galaxyTimeRef.current / GALAXY_PATTERN_PERIOD) * Math.PI * 2;
      here.current.position.set(cx + Math.cos(ang) * r, 0, cz + Math.sin(ang) * r);
    }
    const dSgr = camera.position.distanceTo(GALAXY_CENTER_VEC);
    const sgrY = MathUtils.clamp(dSgr / 320, 0.95, 7.5);
    if (sgrStick.current) sgrStick.current.scale.set(1, sgrY, 1);
    if (here.current && hereStick.current) {
      const dHere = camera.position.distanceTo(here.current.position);
      const hereY = MathUtils.clamp(dHere / 280, 0.95, 8.5);
      hereStick.current.scale.set(1, hereY, 1);
    }
  });

  return (
    <group ref={group} visible={false}>
      {clouds ? (
        <>
          <GalaxyVolume fadeRef={fade} />
          <BulgeVolume fadeRef={fade} front={false} />
          <GalaxyCloud geometry={clouds.bar} size={0.55} opacity={0.9} fadeRef={fade} />
          <GalaxyCloud
            geometry={clouds.stars}
            size={0.74}
            opacity={1}
            fadeRef={fade}
          />
          <GalaxyCloud
            geometry={clouds.clusters}
            size={0.74}
            opacity={0.95}
            fadeRef={fade}
          />
          <GalaxyCloud
            geometry={clouds.dust}
            size={1.55}
            opacity={0.22}
            fadeRef={fade}
            additive={false}
          />
          <GalaxyCloud
            geometry={clouds.core}
            size={0.30}
            opacity={0.7}
            fadeRef={fade}
          />
          <GalaxyDust fadeRef={fade} />
          {/* After the dust: whatever stands in front of the mid-plane. */}
          <BulgeVolume fadeRef={fade} front />
          <GalaxyCloud
            geometry={clouds.halo}
            size={0.8}
            opacity={1}
            fadeRef={fade}
            renderOrder={13}
            awayOnly
          />
          <BlackHole />
          <mesh position={[GALAXY_CENTER.x, 0, GALAXY_CENTER.z]} {...pick}>
            <sphereGeometry args={[36, 16, 12]} />
            <meshBasicMaterial transparent opacity={0} depthWrite={false} />
          </mesh>
        </>
      ) : null}
      {visible && showLabels ? (
        <>
          <group position={[GALAXY_CENTER.x, 0, GALAXY_CENTER.z]}>
            {/* The pointer and name are for finding the hole from afar. Once
                it is selected the panel names it, and a line through the
                frame only spoils the shot. */}
            <group ref={sgrStick} position={[0, 11, 0]} visible={!sgrASelected}>
              <Line
                points={[
                  [0, 0, 0],
                  [0, 26, 0],
                ]}
                color="#efe8d8"
                transparent
                opacity={0.78}
                lineWidth={1.2}
                depthTest={false}
              />
              <Html position={[0, 30, 0]} center zIndexRange={[20, 0]}>
                <button
                  type="button"
                  className="planet-label"
                  data-backed="true"
                  data-active={sgrASelected}
                  onClick={(e) => {
                    e.stopPropagation();
                    selectSgrA(!sgrASelected);
                  }}
                >
                  Sagittarius A*
                </button>
              </Html>
            </group>
          </group>
          <group ref={here}>
            <mesh>
              <sphereGeometry args={[1.45, 12, 10]} />
              <meshBasicMaterial color="#dcecff" toneMapped={false} />
            </mesh>
            <group ref={hereStick} position={[0, 2.2, 0]}>
              <Line
                points={[
                  [0, 0, 0],
                  [0, 14, 0],
                ]}
                color="#efe8d8"
                transparent
                opacity={0.78}
                lineWidth={1.2}
                depthTest={false}
              />
              <Html position={[0, 17, 0]} center style={{ pointerEvents: "none" }}>
                <p className="whitespace-nowrap rounded-full bg-surface/80 px-2.5 py-1 text-[0.65rem] tracking-[0.14em] text-fg uppercase">
                  You are here
                </p>
              </Html>
            </group>
          </group>
        </>
      ) : null}
    </group>
  );
}

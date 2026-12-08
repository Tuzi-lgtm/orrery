import { useFrame, useThree } from "@react-three/fiber";
import { useRef } from "react";
import { Group, ShaderMaterial } from "three";
import { GALAXY_CENTER } from "@/lib/solar/galaxy-generate";
import { galaxyTimeRef } from "@/lib/solar/store";
import { GALAXY_CENTER_VEC } from "./galaxy-space";

// The look target is Gargantua in Interstellar, as described by the people
// who rendered it: James, von Tunzelmann, Franklin and Thorne, "Gravitational
// lensing by spinning black holes in astrophysics, and in the movie
// Interstellar", Class. Quantum Grav. 32 (2015) 065001, arXiv:1502.03808.
//
// What that paper says makes the film's image:
//  - a physically thin disc in the equatorial plane, glowing at one even
//    temperature (4500 K), so one warm colour from edge to edge;
//  - no Doppler or gravitational colour and brightness shifts, which would
//    make one side blue-white and the other dim. The film left them out so
//    the shadow stays readable;
//  - gravity bending light from the far side of the disc up over the top of
//    the shadow and down under the bottom, with a thin third ring hugging it;
//  - a soft veiling glow from the camera lens.
//
// No frame of the film is used. The image is computed: each pixel's ray of
// light is traced on the curved path it would follow past the hole.

const HOLE_VERT = /* glsl */ `
varying vec3 vWorld;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

const HOLE_FRAG = /* glsl */ `
varying vec3 vWorld;
uniform vec3 uCenter;
uniform float uTime;

// Schwarzschild radius, in scene units. The shadow a distant camera sees is
// 2.6 times wider than this, which matches the 5.2-unit shadow the
// screen-space lens pass assumes.
const float RS = 2.0;
// Just outside the photon sphere (1.5 RS). Any wider and the gap between
// disc and hole shows as dark notches where the disc crosses the shadow.
const float R_IN = 3.3;
const float R_OUT = 27.0;
const float R_FAR = 44.0;

float hash11(float n) { return fract(sin(n) * 43758.5453123); }
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash11(i.x + i.y * 57.0);
  float b = hash11(i.x + 1.0 + i.y * 57.0);
  float c = hash11(i.x + (i.y + 1.0) * 57.0);
  float d = hash11(i.x + 1.0 + (i.y + 1.0) * 57.0);
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * noise(p);
    p = p * 2.07 + 9.2;
    a *= 0.5;
  }
  return v;
}

// Light the disc gives off at radius rho, angle ang. One colour throughout,
// as in the film; only the brightness varies.
vec4 disc(float rho, float ang) {
  float x = (rho - R_IN) / (R_OUT - R_IN);
  // Gas nearer the hole orbits faster, so the streaks shear into spirals.
  float turn = ang + uTime * 1.6 / pow(rho, 1.5) * 6.0;
  vec2 ring = vec2(cos(turn), sin(turn));
  // Long concentric streaks: fine across the disc, stretched along it.
  float lanes = fbm(vec2(rho * 2.6, 0.0) + ring * 1.4);
  float fine = fbm(vec2(rho * 9.0, 3.0) + ring * 3.2);
  float clump = fbm(ring * 2.2 + vec2(rho * 0.35, 7.0));
  float body = 0.42 + 0.55 * lanes + 0.3 * fine * lanes;
  body *= 0.72 + 0.5 * clump;
  // Brightest just outside the inner edge, falling away outward.
  float inner = smoothstep(0.0, 0.035, x);
  float outer = 1.0 - smoothstep(0.55, 1.0, x);
  float fall = 0.28 + 1.5 * exp(-x * 3.4);
  float lum = body * fall * inner * outer;
  // 4500 K: a warm white leaning to orange, deepening where the gas is thin.
  vec3 col = mix(vec3(1.0, 0.4, 0.09), vec3(1.0, 0.84, 0.58), clamp(lum * 0.8, 0.0, 1.0));
  float opacity = clamp(inner * outer * (0.55 + 0.6 * body), 0.0, 1.0);
  return vec4(col * lum * 3.6, opacity);
}

void main() {
  vec3 pos = cameraPosition - uCenter;
  vec3 dir = normalize(vWorld - cameraPosition);

  // Jump straight to the sphere the hole matters inside.
  float bq = dot(pos, dir);
  float cq = dot(pos, pos) - R_FAR * R_FAR;
  float disq = bq * bq - cq;

  // The hole sits in the brightest part of the galaxy, and against that
  // haze the disc was a pale thing on a pale ground. A camera exposed for
  // the disc would lose the faint surroundings, so do the same: a dark veil
  // over the whole view, deepest at the hole, and let the disc be the light.
  vec3 hv0 = cross(pos, dir);
  float miss = length(hv0);
  float veil = 0.88 * exp(-miss / 80.0) * (1.0 - smoothstep(150.0, 205.0, miss));
  if (disq < 0.0) {
    if (veil < 0.012) discard;
    gl_FragColor = vec4(0.0, 0.0, 0.0, veil);
    return;
  }
  float tEnter = -bq - sqrt(disq);
  if (tEnter > 0.0) pos += dir * tEnter;

  // Bending of light round a non-spinning hole. For a photon the pull works
  // out to -(3/2) RS h^2 r / |r|^5, with h the conserved angular momentum
  // per unit mass; stepping that gives the true curved path.
  vec3 hv = cross(pos, dir);
  float h2 = dot(hv, hv);

  vec3 col = vec3(0.0);
  float alpha = 0.0;
  bool swallowed = false;

  for (int i = 0; i < 190; i++) {
    float r = length(pos);
    if (r < RS * 1.02) { swallowed = true; break; }
    if (r > R_FAR * 1.02 && dot(pos, dir) > 0.0) break;
    // Small steps where the path curves hard, long ones in the clear.
    float dt = clamp(r * 0.04, 0.03, 2.2);
    vec3 acc = -1.5 * RS * h2 * pos / pow(r, 5.0);
    vec3 nextDir = normalize(dir + acc * dt);
    vec3 next = pos + nextDir * dt;

    // Crossing the plane of the disc?
    if (pos.y * next.y < 0.0) {
      float k = pos.y / (pos.y - next.y);
      vec3 hit = mix(pos, next, k);
      float rho = length(hit.xz);
      if (rho > R_IN && rho < R_OUT) {
        vec4 d = disc(rho, atan(hit.z, hit.x));
        col += (1.0 - alpha) * d.rgb * d.a;
        alpha += (1.0 - alpha) * d.a;
        if (alpha > 0.985) break;
      }
    }
    pos = next;
    dir = nextDir;
  }

  if (swallowed) alpha = 1.0;
  alpha = max(alpha, veil);
  if (alpha < 0.012) discard;

  // Shoulder on the peak channel, scaled back, so the hue holds while the
  // brightest gas rolls off instead of clipping.
  float peak = max(col.r, max(col.g, col.b));
  // Tops out a little above white, so the brightest gas feeds the bloom
  // that stands in for the film's lens glow.
  col *= 1.5 * (1.0 - exp(-peak * 0.7)) / max(peak, 1e-4);
  gl_FragColor = vec4(col, alpha);
}
`;

export function BlackHole() {
  const diskMat = useRef<ShaderMaterial>(null);
  const billboard = useRef<Group>(null);
  const { camera } = useThree();

  useFrame(() => {
    if (diskMat.current) {
      diskMat.current.uniforms.uTime.value = galaxyTimeRef.current * 0.42;
    }
    if (billboard.current) billboard.current.quaternion.copy(camera.quaternion);
  });

  return (
    <group position={[GALAXY_CENTER.x, 0, GALAXY_CENTER.z]}>
      <mesh>
        <sphereGeometry args={[4.4, 32, 24]} />
        <meshBasicMaterial color="#000000" colorWrite={false} depthWrite depthTest />
      </mesh>
      <group ref={billboard}>
        <mesh renderOrder={50}>
          <planeGeometry args={[420, 420]} />
          <shaderMaterial
            ref={diskMat}
            vertexShader={HOLE_VERT}
            fragmentShader={HOLE_FRAG}
            uniforms={{
              uTime: { value: 0 },
              uCenter: { value: GALAXY_CENTER_VEC },
            }}
            transparent
            depthWrite={false}
            depthTest={false}
            toneMapped={false}
          />
        </mesh>
      </group>
    </group>
  );
}

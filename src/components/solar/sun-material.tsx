import { useFrame, useThree } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import { AdditiveBlending, Mesh, ShaderMaterial } from "three";
import { simTimeRef } from "@/lib/solar/store";

const vertex = /* glsl */ `
  varying vec3 vPos;
  varying vec3 vNormalV;
  varying vec3 vViewV;
  void main() {
    vPos = normalize(position);
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vNormalV = normalize(normalMatrix * normal);
    vViewV = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }
`;

const fragment = /* glsl */ `
  uniform float uTime;
  uniform float uGain;
  varying vec3 vPos;
  varying vec3 vNormalV;
  varying vec3 vViewV;

  float hash(vec3 p) {
    p = fract(p * 0.3183099 + vec3(0.11, 0.17, 0.23));
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }

  float noise(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    vec3 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(
        mix(hash(i), hash(i + vec3(1.0, 0.0, 0.0)), u.x),
        mix(hash(i + vec3(0.0, 1.0, 0.0)), hash(i + vec3(1.0, 1.0, 0.0)), u.x),
        u.y
      ),
      mix(
        mix(hash(i + vec3(0.0, 0.0, 1.0)), hash(i + vec3(1.0, 0.0, 1.0)), u.x),
        mix(hash(i + vec3(0.0, 1.0, 1.0)), hash(i + vec3(1.0, 1.0, 1.0)), u.x),
        u.y
      ),
      u.z
    );
  }

  float fbm(vec3 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 5; i++) {
      v += a * noise(p);
      p = p * 2.03 + 0.13;
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec3 p = normalize(vPos);
    float t = uTime;

    vec3 flow = vec3(t * 0.11, t * 0.045, -t * 0.07);
    float warp = fbm(p * 3.1 + flow * 0.35);
    vec3 q = p + warp * 0.32;

    float granule = fbm(q * 13.5 + flow);
    float fine = fbm(q * 34.0 - flow * 1.3);
    float cell = fbm(p * 5.2 + vec3(t * 0.06, -t * 0.04, t * 0.03));
    float spots = fbm(p * 2.15 + vec3(t * 0.018, t * 0.01, -t * 0.012));
    float spotCore = max(0.0, spots - 0.72) * 3.2;

    float heat = 0.72 + (granule - 0.5) * 0.34 + (fine - 0.5) * 0.16 + (cell - 0.5) * 0.06 - spotCore * 0.7;
    heat = clamp(heat, 0.16, 1.0);

    // Temperature ramp: dark lanes between granules run deep orange, the
    // granule tops run to a warm white. The old version multiplied a similar
    // ramp by a (2.8, 2.25, 1.35) tint, which clipped red and green on every
    // pixel and left a flat lemon disc.
    vec3 lane = vec3(0.86, 0.26, 0.03);
    vec3 body = vec3(1.0, 0.56, 0.12);
    vec3 top = vec3(1.0, 0.9, 0.62);
    vec3 col = mix(lane, body, smoothstep(0.42, 0.7, heat));
    col = mix(col, top, smoothstep(0.7, 0.94, heat));

    // Limb darkening. We see deeper, hotter gas at the centre of the disc
    // than at the edge, so the edge is dimmer and redder. This is what makes
    // a star read as a sphere rather than a sticker.
    float mu = clamp(dot(normalize(vNormalV), normalize(vViewV)), 0.0, 1.0);
    vec3 limb = vec3(pow(mu, 0.28), pow(mu, 0.52), pow(mu, 0.9));
    col *= mix(vec3(0.22, 0.12, 0.05), vec3(1.0), limb);

    gl_FragColor = vec4(col * uGain, 1.0);
  }
`;

export function SunMaterial() {
  const ref = useRef<ShaderMaterial>(null);
  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      // Above 1 on purpose: the frame is tone mapped, so the centre of the
      // disc rolls off to white while the limb keeps its colour.
      uGain: { value: 1.45 },
    }),
    [],
  );

  // Photosphere churn runs on sim time so pause freezes the surface and the
  // speed control drives it, matching orbits and spin. Same rate at 1x.
  useFrame(() => {
    if (ref.current) ref.current.uniforms.uTime.value = simTimeRef.current;
  });

  return (
    <shaderMaterial
      ref={ref}
      vertexShader={vertex}
      fragmentShader={fragment}
      uniforms={uniforms}
      toneMapped={false}
    />
  );
}

const CORONA_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const CORONA_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uExtent;
  varying vec2 vUv;

  float hash(vec3 p) {
    p = fract(p * 0.3183099 + vec3(0.11, 0.17, 0.23));
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }
  float noise(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    vec3 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(hash(i), hash(i + vec3(1.0, 0.0, 0.0)), u.x),
          mix(hash(i + vec3(0.0, 1.0, 0.0)), hash(i + vec3(1.0, 1.0, 0.0)), u.x), u.y),
      mix(mix(hash(i + vec3(0.0, 0.0, 1.0)), hash(i + vec3(1.0, 0.0, 1.0)), u.x),
          mix(hash(i + vec3(0.0, 1.0, 1.0)), hash(i + vec3(1.0, 1.0, 1.0)), u.x), u.y),
      u.z);
  }

  void main() {
    // Radius in units of the Sun's own radius; the disc edge is r = 1.
    vec2 p = (vUv - 0.5) * 2.0 * uExtent;
    float r = length(p);
    if (r < 0.9 || r > uExtent) discard;
    vec2 dir = p / r;
    // Streamers: noise sampled on the direction, so there is no seam where
    // the angle wraps. Stretched along the radius so they read as rays.
    float coarse = noise(vec3(dir * 3.1, r * 0.18 - uTime * 0.02));
    float fine = noise(vec3(dir * 11.0, r * 0.4 + uTime * 0.035));
    float rays = 0.3 + 0.9 * coarse * coarse + 0.5 * fine * coarse;
    float fall = pow(1.0 / max(r, 1.0), 4.2);
    float edge = 1.0 - smoothstep(uExtent * 0.55, uExtent, r);
    float glow = fall * rays * edge;
    vec3 col = mix(vec3(1.0, 0.5, 0.16), vec3(1.0, 0.86, 0.6), fall);
    gl_FragColor = vec4(col * glow * 0.55, 1.0);
  }
`;

/**
 * The corona, as a camera-facing card. Replaces a round glow sprite, which
 * was a perfect soft circle and so looked like a lens effect, not a star.
 */
export function Corona({ radius }: { radius: number }) {
  const mesh = useRef<Mesh>(null);
  const mat = useRef<ShaderMaterial>(null);
  const camera = useThree((s) => s.camera);
  const extent = 4.2;
  const uniforms = useMemo(
    () => ({ uTime: { value: 0 }, uExtent: { value: extent } }),
    [],
  );

  useFrame(() => {
    // Parent group spins with the Sun, so face the camera in world space.
    mesh.current?.quaternion
      .copy(mesh.current.parent!.quaternion)
      .invert()
      .multiply(camera.quaternion);
    if (mat.current) mat.current.uniforms.uTime.value = simTimeRef.current;
  });

  return (
    <mesh ref={mesh}>
      <planeGeometry args={[radius * extent * 2, radius * extent * 2]} />
      <shaderMaterial
        ref={mat}
        vertexShader={CORONA_VERT}
        fragmentShader={CORONA_FRAG}
        uniforms={uniforms}
        transparent
        depthWrite={false}
        blending={AdditiveBlending}
      />
    </mesh>
  );
}

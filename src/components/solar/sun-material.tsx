import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import {
  AdditiveBlending,
  CatmullRomCurve3,
  ShaderMaterial,
  Quaternion,
  TubeGeometry,
  Vector3,
  type Group,
  type Mesh,
} from "three";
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

/**
 * Where the Sun's active regions sit, as directions on a unit Sun. Shared by
 * the surface shader, which lights them up, and the prominences, which rise
 * from them. In two belts either side of the equator, as on the real Sun.
 */
export const ACTIVE_REGIONS: [number, number, number][] = [
  [28, 20],
  [22, 62],
  [18, 205],
  [-24, 118],
  [-20, 160],
  [-27, 300],
  [14, 268],
  [-16, 30],
].map(([lat, lon]) => {
  const la = (lat! * Math.PI) / 180;
  const lo = (lon! * Math.PI) / 180;
  return [Math.cos(la) * Math.cos(lo), Math.sin(la), Math.cos(la) * Math.sin(lo)];
});

const fragment = /* glsl */ `
  uniform float uTime;
  uniform float uGain;
  uniform vec3 uRegions[8];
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

  // Sharp-crested noise: thin bright ridges, used inverted for dark channels.
  float ridged(vec3 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      float n = 1.0 - abs(noise(p) * 2.0 - 1.0);
      v += a * n * n;
      p = p * 2.1 + 0.37;
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec3 p = normalize(vPos);
    float t = uTime;

    // This is the Sun as an extreme-ultraviolet telescope sees it, not as
    // the eye does: a dark, churning disc, with the light coming from a few
    // active regions and the loops of gas that fan out of them.

    // Swirl: bend the sampling point by a slow vector field, so the mottling
    // curls instead of sitting in round blobs.
    vec3 warp = vec3(
      fbm(p * 2.1 + vec3(0.0, t * 0.012, 0.0)),
      fbm(p * 2.1 + vec3(7.3, 0.0, -t * 0.01)),
      fbm(p * 2.1 + vec3(13.1, t * 0.008, 4.2))
    );
    vec3 q = p + (warp - 0.5) * 0.6;

    float mottle = fbm(q * 5.5 + t * 0.015);
    float fine = fbm(q * 21.0 - t * 0.03);
    float channels = ridged(q * 3.6 + 2.0);
    float speck = pow(fbm(q * 38.0 + t * 0.05), 5.0);

    float I = 0.07 + 0.62 * pow(mottle, 1.7) + 0.22 * fine * mottle + 2.2 * speck;
    // Dark filament channels threading the quiet surface.
    I *= 1.0 - 0.62 * smoothstep(0.5, 0.86, channels);

    // Active regions: a knotted bright core, and fine loops fanning out.
    float core = 0.0;
    float fans = 0.0;
    for (int i = 0; i < 8; i++) {
      vec3 c = uRegions[i];
      float fi = float(i);
      float cd = dot(p, c);
      float d = acos(clamp(cd, -1.0, 1.0));
      float size = 0.13 + 0.07 * fract(fi * 0.618 + 0.3);
      // Each region breathes on its own slow clock.
      float life = 0.65 + 0.35 * sin(t * 0.05 + fi * 2.4);
      float knot = exp(-(d * d) / (size * size * 0.16));
      core += knot * (0.25 + 1.6 * pow(fbm(q * 30.0 + fi * 5.0), 1.6)) * life;

      // Direction round the region, as a unit vector in its tangent plane,
      // so the streaks have no seam where an angle would wrap.
      // Taken from the warped point, and wound further round the region the
      // farther out it goes: field lines arch and curl, they do not run
      // straight. Straight, they read as a star-burst lens flare.
      vec3 radial = normalize(q - c * dot(q, c) + 1e-5);
      vec3 ax = normalize(cross(c, vec3(0.31, 0.87, 0.38)));
      vec3 ay = cross(c, ax);
      vec2 dir = vec2(dot(radial, ax), dot(radial, ay));
      float wind = d * (fract(fi * 0.37) > 0.5 ? 3.2 : -3.2);
      dir = vec2(dir.x * cos(wind) - dir.y * sin(wind), dir.x * sin(wind) + dir.y * cos(wind));
      float streak = noise(vec3(dir * 6.0, fi * 3.7 + d * 2.5));
      float hair = noise(vec3(dir * 21.0, fi * 9.1 + d * 6.0 - t * 0.04));
      float lines = pow(streak, 2.6) * (0.4 + 1.2 * hair * hair);
      // Loops leave a region in a few sheaves, not all the way round.
      float sheaf = smoothstep(0.3, 0.62, noise(vec3(dir * 1.6, fi * 5.3)));
      float reach = exp(-d / (size * 2.3)) * smoothstep(0.0, size * 0.3, d);
      fans += lines * sheaf * reach * life;
    }
    I += core * 2.7 + fans * 5.5;

    // Limb BRIGHTENING, the opposite of visible light: at the edge the line
    // of sight runs through more of the thin hot gas, so the rim glows.
    float mu = clamp(dot(normalize(vNormalV), normalize(vViewV)), 0.0, 1.0);
    I *= 1.0 + 0.5 * pow(1.0 - mu, 2.0);
    I += 0.9 * pow(1.0 - mu, 5.0);

    // One hue. Dark amber through gold, running pale only at the very top.
    vec3 col = vec3(1.0, 0.36, 0.014) * I;
    col += vec3(0.9, 0.7, 0.3) * max(I - 1.6, 0.0) * 0.5;

    gl_FragColor = vec4(col * uGain, 1.0);
  }
`;

export function SunMaterial() {
  const ref = useRef<ShaderMaterial>(null);
  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uGain: { value: 0.62 },
      uRegions: { value: ACTIVE_REGIONS.map((r) => new Vector3(...r)) },
    }),
    [],
  );

  // Surface churn runs on sim time so pause freezes it and the speed control
  // drives it, matching orbits and spin.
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
    // Radius in units of the Sun's radius; the edge of the disc is r = 1.
    vec2 p = (vUv - 0.5) * 2.0 * uExtent;
    float r = length(p);
    if (r < 0.96 || r > uExtent) discard;
    vec2 dir = p / r;
    float h = r - 1.0;
    // A haze that hugs the limb and is gone within half a radius. Lumpy
    // round the disc, and drifting, so it never sits as an even halo.
    float uneven = 0.35 + 1.3 * noise(vec3(dir * 1.7, uTime * 0.02));
    uneven *= 0.7 + 0.6 * noise(vec3(dir * 4.3, 3.0 - uTime * 0.03));
    // Faint radial streaks that crawl outward. Kept well under the haze:
    // drawn any stronger they read as painted rays.
    float streak = noise(vec3(dir * 15.0, h * 1.2 - uTime * 0.06));
    float hair = noise(vec3(dir * 37.0, h * 2.5 - uTime * 0.09));
    float streaks = 0.9 + 0.14 * streak * streak + 0.08 * hair;
    float haze = exp(-h * 8.0) * 0.9 + exp(-h * 3.0) * 0.06;
    float edge = 1.0 - smoothstep(uExtent * 0.6, uExtent, r);
    float glow = haze * uneven * streaks * edge;
    gl_FragColor = vec4(vec3(1.0, 0.36, 0.014) * glow * 0.5, 1.0);
  }
`;

/**
 * The corona, as a camera-facing card: a lumpy amber haze close to the limb.
 * Mount inside the Sun's spinning group; it turns itself to face the camera.
 */
export function Corona({ radius }: { radius: number }) {
  const mesh = useRef<Mesh>(null);
  const mat = useRef<ShaderMaterial>(null);
  const extent = 2.6;
  const uniforms = useMemo(
    () => ({ uTime: { value: 0 }, uExtent: { value: extent } }),
    [],
  );

  useFrame(({ camera }) => {
    const m = mesh.current;
    if (!m?.parent) return;
    // The parent group spins with the Sun, so undo that before facing the
    // camera.
    m.parent.getWorldQuaternion(m.quaternion).invert().multiply(camera.quaternion);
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

const ARC_VERT = /* glsl */ `
  uniform float uGrow;
  uniform float uTime;
  uniform float uSeed;
  varying vec2 vUv;
  varying vec3 vNormalV;
  varying vec3 vViewV;
  varying float vToward;
  void main() {
    vUv = uv;
    // The loop is modelled at full height on a unit Sun. Growing it is just
    // pulling every point back toward the surface along its own radius.
    float r = length(position);
    vec3 p = normalize(position) * mix(1.0, r, uGrow);
    // Slow writhing, strongest at the top of the loop and nil at the feet,
    // so the rope of gas never holds one clean curve.
    float top = sin(3.14159265 * uv.x);
    float sway = sin(uv.x * 11.0 + uTime * 0.5 + uSeed) + 0.6 * sin(uv.x * 23.0 - uTime * 0.8 + uSeed * 2.0);
    p += normal * sway * 0.02 * top * uGrow;
    p *= 1.0 + 0.025 * sin(uv.x * 7.0 - uTime * 0.35 + uSeed) * top * uGrow;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    vNormalV = normalize(normalMatrix * normal);
    vViewV = normalize(-mv.xyz);
    // How squarely this part of the Sun faces the camera: 0 at the limb.
    vToward = dot(normalize(normalMatrix * normalize(position)), vViewV);
    gl_Position = projectionMatrix * mv;
  }
`;

const ARC_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uAlpha;
  uniform float uSeed;
  uniform float uSoft;
  uniform float uGain;
  varying vec2 vUv;
  varying vec3 vNormalV;
  varying vec3 vViewV;
  varying float vToward;

  float hash(float n) { return fract(sin(n) * 43758.5453123); }
  float noise(float x) {
    float i = floor(x);
    float f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(hash(i), hash(i + 1.0), f);
  }

  void main() {
    // Bright along the spine of the tube, gone at its silhouette, so it reads
    // as a glowing rope of gas and not a pipe.
    float facing = abs(dot(normalize(vNormalV), normalize(vViewV)));
    float core = pow(facing, uSoft);
    // Knots of plasma draining down both legs from the top of the loop.
    float s = abs(vUv.x - 0.5) * 2.0;
    float flow = noise(s * 9.0 + uTime * 0.55 + uSeed) * 0.6 + noise(s * 23.0 + uTime * 1.1 + uSeed * 3.0) * 0.4;
    float feet = 0.55 + 0.45 * s;
    // Loops stand out against black at the edge of the disc. One aimed at
    // the camera is seen against the bright surface, where glowing gas adds
    // nothing but a pale smear, so let those go.
    float limb = 1.0 - smoothstep(0.3, 0.8, vToward);
    float glow = core * (0.35 + 0.95 * flow) * feet * uAlpha * limb;
    vec3 col = mix(vec3(1.0, 0.34, 0.012), vec3(1.0, 0.55, 0.12), flow * core);
    gl_FragColor = vec4(col * glow * uGain, 1.0);
  }
`;

/** One loop: where its feet are, how tall, how thick, how it lives and dies. */
interface Arc {
  spread: number;
  height: number;
  lean: number;
  thick: number;
  period: number;
  offset: number;
  /** 0 settles back into the Sun; 1 tears loose and flies outward. */
  erupts: number;
  seed: number;
}

function mulberry(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ARCS: Arc[] = (() => {
  const rnd = mulberry(20261206);
  return Array.from({ length: 8 }, (_, i) => ({
    spread: 0.3 + rnd() * 0.45,
    height: 0.22 + rnd() ** 1.3 * 0.7,
    lean: (rnd() - 0.5) * 0.7,
    thick: 0.013 + rnd() * 0.012,
    period: 26 + rnd() * 30,
    offset: rnd() * 60,
    erupts: i % 3 === 0 ? 1 : 0,
    seed: rnd() * 100,
  }));
})();

/** A loop on a unit sphere, feet either side of +X, arching outward. */
function arcCurve(arc: Arc) {
  const pts: Vector3[] = [];
  const n = 36;
  for (let i = 0; i <= n; i++) {
    const s = i / n;
    const ang = (s - 0.5) * arc.spread;
    const lift = 1 + arc.height * Math.sin(Math.PI * s) ** 0.75;
    // The lean tips the top of the loop sideways, out of its own plane.
    const z = arc.lean * arc.height * Math.sin(Math.PI * s);
    pts.push(new Vector3(Math.cos(ang) * lift, Math.sin(ang) * lift, z));
  }
  return new CatmullRomCurve3(pts);
}

/** A prominence is not one rope but a sheaf of them, nested and offset. */
const STRANDS = [
  { height: 1, lean: 0, thick: 1, spread: 1 },
  { height: 0.82, lean: 0.35, thick: 0.75, spread: 0.9 },
  { height: 0.64, lean: -0.3, thick: 0.85, spread: 1.08 },
  { height: 1.12, lean: -0.15, thick: 0.55, spread: 0.96 },
];

function arcMaterial(seed: number, soft: number, gain: number) {
  return new ShaderMaterial({
    vertexShader: ARC_VERT,
    fragmentShader: ARC_FRAG,
    uniforms: {
      uTime: { value: 0 },
      uAlpha: { value: 0 },
      uGrow: { value: 0 },
      uSeed: { value: seed },
      uSoft: { value: soft },
      uGain: { value: gain },
    },
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
  });
}

function Prominence({ arc, index }: { arc: Arc; index: number }) {
  const group = useRef<Group>(null);
  const cycle = useRef(-1);
  // Built by hand and owned here, so the per-frame writes below land on the
  // very objects the renderer reads.
  const built = useMemo(() => {
    const strands = STRANDS.map((k) => {
      const curve = arcCurve({
        ...arc,
        height: arc.height * k.height,
        lean: arc.lean + k.lean,
        spread: arc.spread * k.spread,
      });
      return {
        core: new TubeGeometry(curve, 80, arc.thick * k.thick, 10, false),
        halo: new TubeGeometry(curve, 56, arc.thick * k.thick * 3.6, 10, false),
      };
    });
    return {
      strands,
      core: arcMaterial(arc.seed, 1.8, 1.0),
      halo: arcMaterial(arc.seed, 3.0, 0.22),
    };
  }, [arc]);
  useEffect(
    () => () => {
      for (const st of built.strands) {
        st.core.dispose();
        st.halo.dispose();
      }
      built.core.dispose();
      built.halo.dispose();
    },
    [built],
  );

  useFrame(() => {
    const g = group.current;
    if (!g) return;
    const time = simTimeRef.current + arc.offset;
    const t = (time / arc.period) % 1;
    // Each life starts somewhere new on the Sun.
    const n = Math.floor(time / arc.period);
    if (n !== cycle.current) {
      cycle.current = n;
      const rnd = mulberry(index * 7919 + n * 104729 + 17);
      // Rooted in an active region, since that is where the gas comes from,
      // and turned to a random heading about it.
      const region = ACTIVE_REGIONS[Math.floor(rnd() * ACTIVE_REGIONS.length)]!;
      rootDir.set(region[0], region[1], region[2]);
      g.quaternion
        .setFromUnitVectors(X_AXIS, rootDir)
        .multiply(twist.setFromAxisAngle(X_AXIS, rnd() * Math.PI * 2));
    }
    // Rise over the first third, stand, then either sink back or break free
    // and fly outward, thinning as it goes.
    const rise = smooth(0, 0.3, t);
    const end = smooth(0.66, 1, t);
    const grow = arc.erupts ? rise + end * end * 2.2 : rise * (1 - end * 0.85);
    const alpha = smooth(0, 0.12, t) * (1 - smooth(arc.erupts ? 0.7 : 0.8, 1, t));
    for (const m of [built.core, built.halo]) {
      m.uniforms.uTime.value = time;
      m.uniforms.uGrow.value = grow;
      m.uniforms.uAlpha.value = alpha;
    }
  });

  return (
    <group ref={group}>
      {built.strands.map((st, i) => (
        <group key={i}>
          <mesh geometry={st.halo} material={built.halo} />
          <mesh geometry={st.core} material={built.core} />
        </group>
      ))}
    </group>
  );
}

const X_AXIS = new Vector3(1, 0, 0);
const rootDir = new Vector3();
const twist = new Quaternion();
const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * Solar prominences: loops of plasma held off the surface by the Sun's
 * magnetic field. Each one rises, stands a while, then sinks back or tears
 * loose and flies outward, and the next appears somewhere else.
 *
 * These replace a card of painted rays, which never moved and read as a lens
 * effect. Mount inside the Sun's spinning group so the loops stay rooted.
 */
export function Prominences({ radius }: { radius: number }) {
  return (
    <group scale={radius}>
      {ARCS.map((arc, i) => (
        <Prominence key={i} arc={arc} index={i} />
      ))}
    </group>
  );
}

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import {
  AdditiveBlending,
  CatmullRomCurve3,
  Euler,
  ShaderMaterial,
  TubeGeometry,
  Vector3,
  type Group,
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
    // Same fire as the prominences: deep orange gas, running to a warm
    // white only on the hottest granule tops. Graded paler than them, the
    // disc looked like a cream ball with flames stuck on.
    vec3 lane = vec3(0.62, 0.13, 0.015);
    vec3 body = vec3(1.0, 0.36, 0.05);
    vec3 top = vec3(1.0, 0.74, 0.34);
    vec3 col = mix(lane, body, smoothstep(0.52, 0.76, heat));
    col = mix(col, top, smoothstep(0.74, 0.9, heat));
    // The hottest cells go past white, so they bloom the way the bright
    // knots in the arcs do. Kept to small patches: a whole disc at this
    // level tone-maps to cream.
    col *= 1.0 + 2.2 * smoothstep(0.76, 0.92, heat);

    // Limb darkening. We see deeper, hotter gas at the centre of the disc
    // than at the edge, so the edge is dimmer and redder. This is what makes
    // a star read as a sphere rather than a sticker.
    float mu = clamp(dot(normalize(vNormalV), normalize(vViewV)), 0.0, 1.0);
    vec3 limb = vec3(pow(mu, 0.28), pow(mu, 0.52), pow(mu, 0.9));
    col *= mix(vec3(0.3, 0.1, 0.03), vec3(1.0), limb);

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
      uGain: { value: 2.05 },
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
    vec3 col = mix(vec3(1.0, 0.22, 0.04), vec3(1.0, 0.72, 0.38), flow * core);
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
    thick: 0.02 + rnd() * 0.018,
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
      core: arcMaterial(arc.seed, 1.4, 2.0),
      halo: arcMaterial(arc.seed, 2.6, 0.7),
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
      euler.set(rnd() * Math.PI * 2, rnd() * Math.PI * 2, (rnd() - 0.5) * 1.5);
      g.quaternion.setFromEuler(euler);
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

const euler = new Euler();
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

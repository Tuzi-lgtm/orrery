import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import {
  AdditiveBlending,
  CatmullRomCurve3,
  Float32BufferAttribute,
  ShaderMaterial,
  Quaternion,
  TubeGeometry,
  Vector3,
  type Group,
  type Mesh,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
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
const REGION_COUNT = 20;

export const ACTIVE_REGIONS: [number, number, number][] = (() => {
  // Deterministic, so the Sun looks the same on every visit.
  let seed = 90210;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const out: [number, number, number][] = [];
  for (let i = 0; i < REGION_COUNT; i++) {
    // Two belts, 8 to 34 degrees either side of the equator, all the way
    // round. Spread evenly in longitude with some jitter so they clump a
    // little, as real regions do, without piling up.
    const north = i % 2 === 0;
    const lat = ((8 + rnd() * 26) * (north ? 1 : -1) * Math.PI) / 180;
    const lon = ((i + rnd() * 0.9) / REGION_COUNT) * Math.PI * 2;
    out.push([Math.cos(lat) * Math.cos(lon), Math.sin(lat), Math.cos(lat) * Math.sin(lon)]);
  }
  return out;
})();

const fragment = /* glsl */ `
  uniform float uTime;
  uniform float uGain;
  uniform vec3 uRegions[20];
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
      fbm(p * 4.4 + vec3(0.0, t * 0.012, 0.0)),
      fbm(p * 4.4 + vec3(7.3, 0.0, -t * 0.01)),
      fbm(p * 4.4 + vec3(13.1, t * 0.008, 4.2))
    );
    vec3 q = p + (warp - 0.5) * 0.3;

    // Feature sizes are set against the reference: its mottling is a few
    // percent of the disc across, its dark channels a little longer.
    float mottle = fbm(q * 13.0 + t * 0.015);
    float fine = fbm(q * 46.0 - t * 0.03);
    float channels = ridged(q * 8.5 + 2.0);
    float speck = pow(fbm(q * 80.0 + t * 0.05), 5.0);
    // One sample shared by every region's core, rather than one each.
    float knots = pow(fbm(q * 60.0), 1.6);

    float I = 0.11 + 0.7 * pow(mottle, 1.6) + 0.26 * fine * mottle + 2.6 * speck;
    // Dark filament channels threading the quiet surface.
    I *= 1.0 - 0.55 * smoothstep(0.38, 0.92, channels);

    // Active regions: a knotted bright core, and fine loops fanning out.
    float core = 0.0;
    float fans = 0.0;
    for (int i = 0; i < 20; i++) {
      vec3 c = uRegions[i];
      float cd = dot(p, c);
      // Nothing from a region reaches further than about 30 degrees, so
      // skip the rest of the Sun. This is most of the cost of the shader.
      if (cd < 0.86) continue;
      float fi = float(i);
      float d = acos(clamp(cd, -1.0, 1.0));
      // Small, and of mixed sizes: a few big groups among many minor ones.
      float pick = fract(fi * 0.618 + 0.3);
      float size = 0.055 + 0.085 * pick;
      // Each region breathes on its own slow clock.
      float life = 0.6 + 0.4 * sin(t * 0.05 + fi * 2.4);
      float knot = exp(-(d * d) / (size * size * 0.2));
      core += knot * (0.5 + 2.2 * knots) * life;
      // A wide soft glow under each region: hot gas, without an edge.
      core += exp(-(d * d) / (size * size * 2.2)) * 0.22 * life;

      // Direction round the region, as a unit vector in its tangent plane,
      // so the streaks have no seam where an angle would wrap. Taken from
      // the warped point and wound further round the farther out it goes:
      // field lines arch and curl, they do not run straight.
      vec3 radial = normalize(q - c * dot(q, c) + 1e-5);
      vec3 ax = normalize(cross(c, vec3(0.31, 0.87, 0.38)));
      vec3 ay = cross(c, ax);
      vec2 dir = vec2(dot(radial, ax), dot(radial, ay));
      float wind = (d / size) * (fract(fi * 0.37) > 0.5 ? 0.42 : -0.42);
      dir = vec2(dir.x * cos(wind) - dir.y * sin(wind), dir.x * sin(wind) + dir.y * cos(wind));
      // Combed: many fine lines side by side.
      // The pattern varies round the region and barely at all with distance
      // from it. With a strong distance term the lines closed into rings
      // round each region, like contours on a map, hard-edged and stepped.
      float streak = noise(vec3(dir * 6.0, fi * 3.7 + d * 0.9));
      float hair = noise(vec3(dir * 17.0, fi * 9.1 + d * 1.6 - t * 0.04));
      // Soft bands of glowing gas, not drawn lines.
      float lines = smoothstep(0.25, 0.85, streak) * (0.45 + 0.75 * hair);
      // Loops leave a region in a few sheaves, not all the way round.
      float sheaf = smoothstep(0.38, 0.7, noise(vec3(dir * 1.7, fi * 5.3)));
      float reach = exp(-d / (size * 1.5)) * smoothstep(0.0, size * 0.35, d);
      fans += lines * sheaf * reach * life;
    }
    I += core * 3.4 + fans * 3.0;

    // Limb BRIGHTENING, the opposite of visible light: at the edge the line
    // of sight runs through more of the thin hot gas, so the rim glows.
    float mu = clamp(dot(normalize(vNormalV), normalize(vViewV)), 0.0, 1.0);
    I *= 1.0 + 0.5 * pow(1.0 - mu, 2.0);
    I += 0.9 * pow(1.0 - mu, 5.0);

    // One hue. Dark amber through gold, running pale only at the very top.
    vec3 col = vec3(1.0, 0.33, 0.012) * I;
    col += vec3(0.9, 0.7, 0.3) * max(I - 1.6, 0.0) * 0.5;

    gl_FragColor = vec4(col * uGain, 1.0);
  }
`;

export function SunMaterial() {
  const ref = useRef<ShaderMaterial>(null);
  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uGain: { value: 0.95 },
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
    gl_FragColor = vec4(vec3(1.0, 0.36, 0.014) * glow * 0.85, 1.0);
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
  attribute float aThread;
  varying float vThread;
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
    vThread = aThread;
    // One slow swell along the thread. Neighbouring threads are only a
    // little out of step, so the sheaf moves together.
    float sway = sin(uv.x * 5.0 + uTime * 0.4 + uSeed + aThread * 0.15);
    p += normal * sway * 0.006 * top * uGrow;
    p *= 1.0 + 0.01 * sin(uv.x * 7.0 - uTime * 0.35 + uSeed) * top * uGrow;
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
  varying float vThread;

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
    // Three scales of detail down each thread: slow surges, knots, and a
    // fine bead that makes a thread sparkle rather than glow evenly.
    float k = uSeed + vThread;
    float flow = noise(s * 4.0 + uTime * 0.45 + k) * 0.6
      + noise(s * 13.0 + uTime * 0.9 + k * 3.0) * 0.3
      + noise(s * 40.0 + uTime * 1.4 + k * 7.0) * 0.1;
    // A soft curve, so a thread brightens and fades along its length. The
    // hard one it replaces chopped each thread into dashes.
    flow = smoothstep(0.12, 0.9, flow);
    float feet = 0.55 + 0.45 * s;
    // Loops stand out against black at the edge of the disc. One aimed at
    // the camera is seen against the bright surface, where glowing gas adds
    // nothing but a pale smear, so let those go.
    float limb = 1.0 - smoothstep(0.3, 0.8, vToward);
    float glow = core * (0.45 + 0.95 * flow) * feet * uAlpha * limb;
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
  return Array.from({ length: 28 }, (_, i) => ({
    spread: 0.12 + rnd() * 0.2,
    height: 0.09 + rnd() ** 1.4 * 0.3,
    lean: (rnd() - 0.5) * 0.7,
    thick: 0.006 + rnd() * 0.005,
    period: 20 + rnd() * 26,
    offset: rnd() * 60,
    erupts: i % 4 === 0 ? 1 : 0,
    seed: rnd() * 100,
  }));
})();

/** A loop on a unit sphere, feet either side of +X, arching outward. */
function arcCurve(arc: Arc, kink = 0, phase = 0) {
  const pts: Vector3[] = [];
  // Enough points that the kinks below survive as shape, not as corners.
  const n = 120;
  for (let i = 0; i <= n; i++) {
    const s = i / n;
    const top = Math.sin(Math.PI * s);
    const ang = (s - 0.5) * arc.spread;
    // A real thread is not a clean hoop, but nor is it crumpled: it carries
    // one or two long, lazy bends. Short-pitched wiggle here shredded each
    // arc into noise, where the reference shows smooth combed strands.
    const waver = Math.sin(s * 4.5 + phase) * 0.7 + Math.sin(s * 9 + phase * 1.7) * 0.3;
    const side = Math.sin(s * 3.5 + phase * 0.6) * 0.75 + Math.sin(s * 8 + phase * 2.1) * 0.25;
    const lift = 1 + arc.height * (top ** 0.75 + kink * 0.05 * waver * top);
    // The lean tips the top of the loop sideways, out of its own plane.
    const z = arc.height * top * (arc.lean + kink * 0.07 * side);
    pts.push(new Vector3(Math.cos(ang) * lift, Math.sin(ang) * lift, z));
  }
  return new CatmullRomCurve3(pts);
}

/**
 * How many threads make one prominence, and how each differs from the arc it
 * belongs to. Real ones are bundles of hair-fine filaments following
 * neighbouring field lines, not one rope.
 */
const THREADS = 9;

function threadsFor(arc: Arc) {
  const rnd = mulberry(Math.floor(arc.seed * 1000) + 5);
  return Array.from({ length: THREADS }, (_, j) => ({
    // Nested: the outer threads arch highest, the inner ones sit low.
    height: 1.05 - (j / (THREADS - 1)) * 0.6 + (rnd() - 0.5) * 0.12,
    // Close to parallel, so the threads lie combed side by side rather
    // than crossing each other.
    lean: (rnd() - 0.5) * 0.4,
    spread: 0.9 + rnd() * 0.2,
    thick: 0.5 + rnd() * 0.5,
    phase: rnd() * 40,
  }));
}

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
    // All of an arc's threads go into one mesh (and one more for the soft
    // glow), so adding threads adds triangles but not draw calls.
    const cores: TubeGeometry[] = [];
    const halos: TubeGeometry[] = [];
    for (const k of threadsFor(arc)) {
      const curve = arcCurve(
        {
          ...arc,
          height: arc.height * k.height,
          lean: arc.lean + k.lean,
          spread: arc.spread * k.spread,
        },
        1,
        k.phase,
      );
      const tag = (g: TubeGeometry) => {
        // Each thread carries its own offset so its knots of gas do not
        // line up with its neighbours'.
        const n = g.getAttribute("position").count;
        g.setAttribute("aThread", new Float32BufferAttribute(new Float32Array(n).fill(k.phase), 1));
        return g;
      };
      // 150 steps along, 6 round: fine enough that a thread stays a smooth
      // line when it fills the screen.
      cores.push(tag(new TubeGeometry(curve, 150, arc.thick * k.thick, 10, false)));
      halos.push(tag(new TubeGeometry(curve, 72, arc.thick * k.thick * 3.0, 8, false)));
    }
    const coreGeo = mergeGeometries(cores)!;
    const haloGeo = mergeGeometries(halos)!;
    for (const g of [...cores, ...halos]) g.dispose();
    return {
      coreGeo,
      haloGeo,
      // Wide, dim and soft-edged, so overlapping threads melt into one
      // body of glowing gas instead of reading as wires.
      core: arcMaterial(arc.seed, 2.6, 0.75),
      halo: arcMaterial(arc.seed, 3.4, 0.3),
    };
  }, [arc]);
  useEffect(
    () => () => {
      built.coreGeo.dispose();
      built.haloGeo.dispose();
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
      // (index is folded in so two loops rarely pick the same region.)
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
    const grow = arc.erupts ? rise + end * end * 1.1 : rise * (1 - end * 0.85);
    const alpha = smooth(0, 0.12, t) * (1 - smooth(arc.erupts ? 0.7 : 0.8, 1, t));
    for (const m of [built.core, built.halo]) {
      m.uniforms.uTime.value = time;
      m.uniforms.uGrow.value = grow;
      m.uniforms.uAlpha.value = alpha;
    }
  });

  return (
    <group ref={group}>
      <mesh geometry={built.haloGeo} material={built.halo} />
      <mesh geometry={built.coreGeo} material={built.core} />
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

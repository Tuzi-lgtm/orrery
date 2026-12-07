import { Html } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  AdditiveBlending,
  BufferGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  Mesh,
  Object3D,
  RingGeometry,
  ShaderMaterial,
  Vector3,
  type Texture,
} from "three";
import {
  PLANETS,
  SUN,
  bodyOrbit,
  bodyRadius,
  focusOrbitFactor,
  getBody,
  orbitPoint,
  satOrbit,
  satRadius,
  type BodyDef,
  type BodyId,
} from "@/lib/solar/bodies";
import {
  bodyWorldPos,
  orbitTimeRef,
  simTimeRef,
  useSolar,
} from "@/lib/solar/store";
import { loadRealMap } from "@/lib/solar/real-maps";
import { FRAME } from "@/lib/solar/frame-order";
import { makeGlowTexture, makeRingTexture } from "@/lib/solar/textures";
import { requestTexture } from "@/lib/solar/texture-client";
import type { TextureKind } from "@/lib/solar/texture-paint";
import { PlanetMaterial } from "./planet-material";
import { usePick } from "./use-pick";
import { Prominences, SunMaterial } from "./sun-material";

const scratch = { x: 0, y: 0, z: 0 };
const dummy = new Object3D();

function useDisposableTexture(factory: () => Texture) {
  const tex = useMemo(factory, [factory]);
  useEffect(() => () => tex.dispose(), [tex]);
  return tex;
}

/**
 * Request a procedural map from the worker pool, rendering without one until
 * it lands. Painting all of these up front cost ~2.5s of frozen main thread on
 * first mount; now a body shows as flat colour for a beat and gains its
 * surface when the worker hands the pixels back.
 */
function useAsyncTexture(
  kind: TextureKind,
  body: string,
  seed: number,
  enabled = true,
) {
  const [tex, setTex] = useState<Texture | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    let created: Texture | null = null;
    void requestTexture(kind, body, seed).then((next) => {
      if (!live) {
        next.dispose();
        return;
      }
      created = next;
      setTex(next);
    });
    return () => {
      live = false;
      created?.dispose();
      setTex(null);
    };
  }, [kind, body, seed, enabled]);
  return tex;
}

/** Photographic map for the bodies that have one; null for the rest. */
function useRealMap(id: string) {
  const [tex, setTex] = useState<Texture | null>(null);
  useEffect(() => {
    const pending = loadRealMap(id);
    if (!pending) return;
    let live = true;
    let created: Texture | null = null;
    pending.then(
      (next) => {
        if (!live) return next.dispose();
        created = next;
        setTex(next);
      },
      // A failed download is not an error state: the painted map stays.
      () => {},
    );
    return () => {
      live = false;
      created?.dispose();
      setTex(null);
    };
  }, [id]);
  return tex;
}

/** Eased 0..1 multiplier on orbital motion; see `focusOrbitFactor`. */
let orbitEase = 1;

export function SimulationClock() {
  useFrame((_, delta) => {
    const { paused, speed, selectedId, galaxyView } = useSolar.getState();
    const d = Math.min(delta, 0.1);
    const target =
      selectedId && !galaxyView ? focusOrbitFactor(getBody(selectedId)) : 1;
    orbitEase += (target - orbitEase) * Math.min(1, d * 2.2);
    if (paused) return;
    simTimeRef.current += d * speed;
    orbitTimeRef.current += d * speed * orbitEase;
  }, FRAME.clock);
  return null;
}

export function Star() {
  const group = useRef<Group>(null);
  const glowTex = useDisposableTexture(makeGlowTexture);
  const select = useSolar((s) => s.select);
  const scaleMode = useSolar((s) => s.scaleMode);
  const pick = usePick(() => select("sun"));
  const radius = bodyRadius(SUN, scaleMode);
  const haze = scaleMode === "true" ? radius * 10 : 32;

  useFrame(() => {
    if (!group.current) return;
    // Derived from sim time, not accumulated delta, so pause holds the star
    // still and the speed control governs it. Same rate as before at 1x.
    group.current.rotation.y = simTimeRef.current * SUN.spin * 0.15;
    let pos = bodyWorldPos.get("sun");
    if (!pos) {
      pos = { x: 0, y: 0, z: 0 };
      bodyWorldPos.set("sun", pos);
    }
    pos.x = 0;
    pos.y = 0;
    pos.z = 0;
  }, FRAME.bodies);

  return (
    <group ref={group}>
      <mesh {...pick}>
        <sphereGeometry args={[radius, 64, 64]} />
        <SunMaterial />
      </mesh>
      <Prominences radius={radius} />
      {/* A plain soft glow hugging the disc. No structure on purpose: the
          structure is the prominences, and they move. */}
      <sprite scale={[radius * 4.4, radius * 4.4, 1]}>
        <spriteMaterial
          map={glowTex}
          color="#ff9a3c"
          transparent
          depthWrite={false}
          blending={AdditiveBlending}
          opacity={0.75}
        />
      </sprite>
      <sprite scale={[haze, haze, 1]}>
        <spriteMaterial
          map={glowTex}
          transparent
          depthWrite={false}
          blending={AdditiveBlending}
          opacity={0.07}
        />
      </sprite>
      {/* No falloff. With inverse-square decay Mercury got 60x the light
          Neptune did, so one clipped to white while the other sat in the
          dark, and a shader hack dimmed the inner planets to compensate.
          An orrery wants every world exposed the same. */}
      <pointLight color="#fff4e2" intensity={5.2} decay={0} />
      <BodyLabel id="sun" name="Sun" radius={radius} />
    </group>
  );
}

export function Planet({ body }: { body: BodyDef }) {
  const group = useRef<Group>(null);
  const spin = useRef<Group>(null);
  const rocky = body.kind === "terrestrial";
  const painted = useAsyncTexture("planet", body.id, body.textureSeed);
  const real = useRealMap(body.id);
  const tex = real ?? painted;
  const bump = useAsyncTexture("bump", body.id, body.textureSeed, rocky);
  const cloudTex = useAsyncTexture(
    "cloud",
    body.id,
    body.textureSeed + 9,
    body.id === "earth",
  );
  const select = useSolar((s) => s.select);
  const scaleMode = useSolar((s) => s.scaleMode);
  const dotTex = useDisposableTexture(makeGlowTexture);
  const pick = usePick(() => select(body.id));
  const radius = bodyRadius(body, scaleMode);
  // Shared with the shaders, which need to know where the globe is to cast
  // the ring's shadow on it and its shadow on the ring.
  const center = useMemo(() => new Vector3(), []);
  const ring = useMemo(
    () =>
      body.rings
        ? {
            inner: radius * body.rings.inner,
            outer: radius * body.rings.outer,
            // The ring lies in the equator: local +Y after the axial tilt.
            normal: new Vector3(-Math.sin(body.tilt), Math.cos(body.tilt), 0),
          }
        : null,
    [body, radius],
  );

  useFrame(() => {
    const g = group.current;
    if (!g) return;
    orbitPoint(body, orbitTimeRef.current, scratch, scaleMode);
    g.position.set(scratch.x, scratch.y, scratch.z);
    center.set(scratch.x, scratch.y, scratch.z);
    let pos = bodyWorldPos.get(body.id);
    if (!pos) {
      pos = { x: scratch.x, y: scratch.y, z: scratch.z };
      bodyWorldPos.set(body.id, pos);
    } else {
      pos.x = scratch.x;
      pos.y = scratch.y;
      pos.z = scratch.z;
    }
    if (spin.current) {
      spin.current.rotation.y = simTimeRef.current * body.spin * 0.35;
    }
  }, FRAME.bodies);

  return (
    <group ref={group}>
      {/* Tilt on the outer group, spin on the inner one. With both on one
          group three applies the tilt first and the spin second, so the
          tilted axis itself was carried round the vertical: Saturn's rings
          tumbled like a spun coin and Uranus's sideways pole swept a circle. */}
      <group rotation={[0, 0, body.tilt]}>
        <group ref={spin}>
          <mesh {...pick}>
            <sphereGeometry args={[radius, 96, 64]} />
            <PlanetMaterial
              map={tex}
              fallbackColor={body.color}
              bumpMap={rocky && !real ? bump : null}
              bumpScale={rocky && !real ? 0.055 : 0}
              roughness={rocky ? 0.86 : 0.92}
              gas={body.kind === "gas-giant" || body.kind === "ice-giant"}
              atmosphere={body.id === "earth"}
              detail={real ? 0 : 1}
              center={center}
              ring={ring}
            />
          </mesh>
          {body.id === "earth" && cloudTex ? (
            <mesh>
              <sphereGeometry args={[radius * 1.018, 64, 48]} />
              <meshStandardMaterial
                map={cloudTex}
                transparent
                opacity={0.28}
                depthWrite={false}
                roughness={1}
              />
            </mesh>
          ) : null}
          {body.rings ? (
            <PlanetRings body={body} radius={radius} center={center} />
          ) : null}
        </group>
      </group>
      {body.satellites?.map((sat) => (
        <Satellite key={sat.name} parent={body} sat={sat} />
      ))}
      {/* In true-size mode the inner planets are smaller than a pixel from
          the wide shot. A fixed-size dot keeps them findable; it sits behind
          the globe as soon as the globe is big enough to see. */}
      {scaleMode === "true" ? (
        <sprite scale={[0.007, 0.007, 1]}>
          <spriteMaterial
            map={dotTex}
            color={body.color}
            sizeAttenuation={false}
            transparent
            depthWrite={false}
            opacity={0.9}
          />
        </sprite>
      ) : null}
      <BodyLabel id={body.id} name={body.name} radius={radius} />
    </group>
  );
}

function createRingGeometry(inner: number, outer: number) {
  const geo = new RingGeometry(inner, outer, 192, 32);
  const pos = geo.getAttribute("position");
  const uv = geo.getAttribute("uv");
  if (!pos || !uv) return geo;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const r = Math.hypot(x, y);
    const theta = Math.atan2(y, x);
    uv.setXY(
      i,
      (theta + Math.PI) / (Math.PI * 2),
      (r - inner) / Math.max(1e-6, outer - inner),
    );
  }
  uv.needsUpdate = true;
  return geo;
}

const RING_VERT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vWorld;
  void main() {
    vUv = uv;
    vec4 w = modelMatrix * vec4(position, 1.0);
    vWorld = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`;

// Rings are countless bright ice grains, not a matte sheet. Lit as a surface
// they went dark whenever the Sun was low over the ring plane, which is
// always, and read muddier than the planet. So: constant brightness, cut only
// by the planet's shadow.
const RING_FRAG = /* glsl */ `
  uniform sampler2D uMap;
  uniform vec3 uCenter;
  uniform float uPlanetR;
  uniform float uGain;
  varying vec2 vUv;
  varying vec3 vWorld;
  void main() {
    vec4 tex = texture2D(uMap, vUv);
    if (tex.a < 0.02) discard;
    // Sun at the world origin: is the globe between this grain and the Sun?
    vec3 toSun = normalize(-vWorld);
    vec3 v = uCenter - vWorld;
    float along = dot(v, toSun);
    float miss = sqrt(max(dot(v, v) - along * along, 0.0));
    float shadow = along > 0.0 ? 1.0 - smoothstep(uPlanetR * 0.97, uPlanetR * 1.03, miss) : 0.0;
    gl_FragColor = vec4(tex.rgb * uGain * (1.0 - 0.93 * shadow), tex.a);
    #include <colorspace_fragment>
  }
`;

function PlanetRings({
  body,
  radius,
  center,
}: {
  body: BodyDef;
  radius: number;
  center: Vector3;
}) {
  const factory = useMemo(
    () => () => makeRingTexture(body.id === "uranus" ? "uranus" : "saturn"),
    [body.id],
  );
  const tex = useDisposableTexture(factory);
  const geometry = useMemo(() => {
    if (!body.rings) return new RingGeometry(1, 2, 3);
    return createRingGeometry(
      radius * body.rings.inner,
      radius * body.rings.outer,
    );
  }, [body, radius]);

  useEffect(() => () => geometry.dispose(), [geometry]);

  const mat = useRef<ShaderMaterial>(null);
  const uniforms = useMemo(
    () => ({
      uMap: { value: tex },
      uCenter: { value: center },
      uPlanetR: { value: radius },
      uGain: { value: body.id === "uranus" ? 0.7 : 1.15 },
    }),
    [tex, center, radius, body.id],
  );

  if (!body.rings) return null;
  return (
    <mesh geometry={geometry} rotation={[Math.PI / 2, 0, 0]}>
      <shaderMaterial
        ref={mat}
        vertexShader={RING_VERT}
        fragmentShader={RING_FRAG}
        uniforms={uniforms}
        transparent
        side={DoubleSide}
        depthWrite={false}
      />
    </mesh>
  );
}

function Satellite({
  parent,
  sat,
}: {
  parent: BodyDef;
  sat: NonNullable<BodyDef["satellites"]>[number];
}) {
  const ref = useRef<Mesh>(null);
  const scaleMode = useSolar((s) => s.scaleMode);
  const painted = useAsyncTexture("moon", sat.name, sat.name.length * 13);
  const real = useRealMap(sat.name);
  const tex = real ?? painted;
  const radius = satRadius(parent, sat, scaleMode);
  const orbit = satOrbit(parent, sat, scaleMode);
  const selectMoon = useSolar((s) => s.selectMoon);
  const parentSelected = useSolar((s) => s.selectedId === parent.id);
  const active = useSolar((s) => s.moonName === sat.name && s.selectedId === parent.id);
  const showLabels = useSolar((s) => s.showLabels);
  const pick = usePick(() => selectMoon(parent.id, sat.name));
  // Counter-clockwise seen from the north, like the planets. Triton is the
  // one large moon that really does go the other way.
  const dir = sat.name === "Triton" ? 1 : -1;
  useFrame(() => {
    if (!ref.current) return;
    const a = (simTimeRef.current / sat.period) * Math.PI * 2 + sat.phase;
    ref.current.position.set(Math.cos(a) * orbit, 0, dir * Math.sin(a) * orbit);
  }, FRAME.bodies);
  return (
    <mesh ref={ref} {...pick}>
      {/* Named only while its planet is selected; from the wide shot seven
          more labels would bury the planets. */}
      {parentSelected && showLabels ? (
        <Html
          position={[0, radius * 1.5, 0]}
          center
          style={{ pointerEvents: "none" }}
          zIndexRange={[20, 0]}
        >
          <div className="planet-label-anchor">
            <button
              type="button"
              className="planet-label"
              data-active={active}
              onClick={(e) => {
                e.stopPropagation();
                selectMoon(parent.id, active ? null : sat.name);
              }}
            >
              {sat.name}
            </button>
          </div>
        </Html>
      ) : null}
      <sphereGeometry args={[radius, 32, 24]} />
      <meshStandardMaterial
        key={tex ? "mapped" : "flat"}
        map={tex ?? undefined}
        // The painted moon map is a neutral grey, so the moon's own colour
        // has to tint it or Io, Europa and Titan all come out the same.
        color={real ? "#ffffff" : sat.color}
        roughness={0.9}
      />
    </mesh>
  );
}

function BodyLabel({
  id,
  name,
  radius,
}: {
  id: BodyId;
  name: string;
  radius: number;
}) {
  const show = useSolar((s) => s.showLabels);
  const selectedId = useSolar((s) => s.selectedId);
  const galaxyView = useSolar((s) => s.galaxyView);
  const select = useSolar((s) => s.select);
  if (!show || galaxyView) return null;
  // Nothing while a world is selected: the panel already names it, and the
  // pill floated over the planet or under the header.
  if (selectedId) return null;
  const lift = radius + Math.max(0.22, radius * 0.18);
  return (
    <Html
      position={[0, lift, 0]}
      center
      style={{ pointerEvents: "none" }}
      zIndexRange={[20, 0]}
    >
      <div className="planet-label-anchor">
        <button
          type="button"
          className="planet-label"
          data-active={selectedId === id}
          onClick={(e) => {
            e.stopPropagation();
            select(id);
          }}
        >
          {name}
        </button>
      </div>
    </Html>
  );
}

export function OrbitTrails() {
  const show = useSolar((s) => s.showTrails);
  const scaleMode = useSolar((s) => s.scaleMode);
  if (!show) return null;
  return (
    <group>
      {PLANETS.map((body) => (
        <OrbitTrail key={`${body.id}-${scaleMode}`} body={body} />
      ))}
    </group>
  );
}

function OrbitTrail({ body }: { body: BodyDef }) {
  const scaleMode = useSolar((s) => s.scaleMode);
  const geometry = useMemo(() => {
    const segs = 160;
    const arr = new Float32Array((segs + 1) * 3);
    for (let i = 0; i <= segs; i++) {
      const t = (i / segs) * body.period;
      orbitPoint(body, t, scratch, scaleMode);
      arr[i * 3] = scratch.x;
      arr[i * 3 + 1] = scratch.y;
      arr[i * 3 + 2] = scratch.z;
    }
    const g = new BufferGeometry();
    g.setAttribute("position", new Float32BufferAttribute(arr, 3));
    return g;
  }, [body, scaleMode]);

  useEffect(() => () => geometry.dispose(), [geometry]);

  // One orbit matters at a time. The selected world's path is drawn up, the
  // rest fall back; with nothing selected they all sit quietly.
  const selectedId = useSolar((s) => s.selectedId);
  const opacity = selectedId === body.id ? 0.5 : selectedId ? 0.06 : 0.13;

  return (
    <lineLoop geometry={geometry}>
      <lineBasicMaterial color="#c8ccd4" transparent opacity={opacity} />
    </lineLoop>
  );
}

export function AsteroidBelt() {
  const mesh = useRef<InstancedMesh>(null);
  const scaleMode = useSolar((s) => s.scaleMode);
  const count = 1800;
  const mars = PLANETS.find((b) => b.id === "mars")!;
  const jupiter = PLANETS.find((b) => b.id === "jupiter")!;
  const inner = bodyOrbit(mars, scaleMode) + 2.2;
  const outer = bodyOrbit(jupiter, scaleMode) - 6;

  useEffect(() => {
    const inst = mesh.current;
    if (!inst) return;
    const span = Math.max(1.2, outer - inner);
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = inner + Math.random() * span;
      dummy.position.set(
        Math.cos(a) * r,
        (Math.random() - 0.5) * (scaleMode === "true" ? 1.1 : 0.45),
        Math.sin(a) * r,
      );
      dummy.rotation.set(Math.random() * 2, Math.random() * 2, Math.random() * 2);
      dummy.scale.setScalar(
        // Small and many. At the old size a single rock was a fifth the
        // width of Mars.
        (scaleMode === "true" ? 0.012 : 0.008) + Math.random() ** 3 * 0.014,
      );
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    }
    inst.instanceMatrix.needsUpdate = true;
  }, [count, inner, outer, scaleMode]);

  useFrame(() => {
    if (mesh.current) mesh.current.rotation.y = orbitTimeRef.current * 0.012;
  });

  return (
    <instancedMesh ref={mesh} args={[undefined, undefined, count]}>
      <icosahedronGeometry args={[1, 0]} />
      <meshStandardMaterial color="#7a7368" roughness={0.95} />
    </instancedMesh>
  );
}

export function SolarBodies() {
  return (
    <>
      <Star />
      {PLANETS.map((body) => (
        <Planet key={body.id} body={body} />
      ))}
    </>
  );
}

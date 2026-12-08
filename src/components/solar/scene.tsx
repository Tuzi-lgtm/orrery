import { OrbitControls, Stars } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import {
  Bloom,
  EffectComposer,
  ToneMapping,
} from "@react-three/postprocessing";
import { ToneMappingMode } from "postprocessing";
import { Suspense, useEffect, useRef } from "react";
import type { Group } from "three";
import { useSolar } from "@/lib/solar/store";
import {
  AsteroidBelt,
  OrbitTrails,
  SimulationClock,
  SolarBodies,
} from "./bodies";
import { CameraRig } from "./camera-rig";
import { MilkyWay } from "./galaxy";
import { GravityLensPass } from "./gravity-lens";

function CameraFar({ far }: { far: number }) {
  const camera = useThree((s) => s.camera);
  useEffect(() => {
    camera.far = far;
    camera.updateProjectionMatrix();
  }, [camera, far]);
  return null;
}

/**
 * Background stars, kept centred on the camera.
 *
 * They are a shell of points 140 to 200 units out, drawn larger the nearer
 * they are. Fixed round the Sun, that shell was scenery the camera could fly
 * into: once the wide shot was fitted to the window a phone sits 200 or more
 * units out, inside the shell, and the nearest stars swelled into soft discs
 * that slid past as you turned. Carried with the camera they stay at a
 * constant distance, so they hold their size and do not shift when you move,
 * which is how real stars behave.
 */
function StarField({ visible }: { visible: boolean }) {
  const group = useRef<Group>(null);
  // Default priority: after the camera rig has moved the camera this frame,
  // before the frame is drawn.
  useFrame(({ camera }) => {
    group.current?.position.copy(camera.position);
  });
  return (
    <group ref={group} visible={visible}>
      <Stars
        radius={140}
        depth={60}
        count={4500}
        factor={3.2}
        saturation={0}
        fade
        speed={0.35}
      />
    </group>
  );
}

export function Scene() {
  const selectedId = useSolar((s) => s.selectedId);
  const galaxyView = useSolar((s) => s.galaxyView);
  const sgrASelected = useSolar((s) => s.sgrASelected);
  const paused = useSolar((s) => s.paused);
  const dismissHint = useSolar((s) => s.dismissHint);
  const reducedMotion =
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  return (
    <Canvas
      camera={{ position: [0, 26, 68], fov: 42, near: 0.08, far: 8000 }}
      // Up to 2 device pixels per CSS pixel. At the old cap of 1.75 the
      // hair-thin threads on the Sun broke up into steps on a phone screen.
      dpr={[1, 2]}
      gl={{ antialias: true, alpha: false, powerPreference: "high-performance" }}
      onCreated={({ gl, camera }) => {
        gl.toneMappingExposure = 1.2;
        camera.far = 8000;
        camera.updateProjectionMatrix();
      }}
      onPointerDown={dismissHint}
      style={{ touchAction: "none" }}
      aria-label="Interactive solar system"
    >
      <color attach="background" args={["#050508"]} />
      {/* Almost no fill in the solar view. Space has one light; at the old
          levels a planet's night side was a grey-olive disc instead of black. */}
      {/* The wide view keeps a little, or every planet on the near side of
          the Sun is a black disc you cannot find. */}
      <ambientLight intensity={galaxyView ? 0.22 : selectedId ? 0.012 : 0.07} />
      <hemisphereLight
        args={["#c5cdd8", "#0a080c", galaxyView ? 0.12 : selectedId ? 0.02 : 0.12]}
      />
      {/* Field stars stay on behind the galaxy: a few points that do not move
          are what the disc is seen to turn against. Sagittarius A* keeps the
          sky it was approved with. */}
      <StarField visible={!sgrASelected} />
      <Suspense fallback={null}>
        <CameraFar far={8000} />
        <SimulationClock />
        <group visible={!galaxyView}>
          <SolarBodies />
          <OrbitTrails />
          <AsteroidBelt />
        </group>
        <MilkyWay />
        <CameraRig />
        {/* min/max distance are owned by CameraRig, which rewrites them every
            frame -- setting them here too would just be dead configuration. */}
        <OrbitControls
          makeDefault
          enableDamping={!galaxyView}
          dampingFactor={0.08}
          enablePan={false}
          autoRotate={
            selectedId === null && !sgrASelected && !paused && (!galaxyView || !reducedMotion)
          }
          autoRotateSpeed={galaxyView ? 0.12 : 0.18}
        />
        <EffectComposer>
          {/* A full-screen convolution pass that only bends light around
              Sgr A*. Mounted with the view so solar mode does not run it
              every frame just to return the input untouched. */}
          {galaxyView ? <GravityLensPass /> : null}
          <Bloom
            luminanceThreshold={sgrASelected ? 0.9 : galaxyView ? 0.82 : 1.0}
            mipmapBlur
            intensity={sgrASelected ? 0.5 : galaxyView ? 0.55 : 0.68}
            radius={0.85}
          />
          {/* The composer renders to a linear target, so nothing was tone
              mapped at all: any value over 1 simply clipped. The solar view
              now gets a filmic curve. The galaxy was graded without one and
              keeps its look. */}
          {galaxyView ? null : <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />}
        </EffectComposer>
      </Suspense>
    </Canvas>
  );
}

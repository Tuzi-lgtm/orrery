import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import { Vector3, type Object3D } from "three";
import {
  SUN,
  bodyOrbit,
  bodyRadius,
  getBody,
  type ScaleMode,
} from "@/lib/solar/bodies";
import { bodyWorldPos, useSolar } from "@/lib/solar/store";
import { GALAXY_CENTER } from "@/lib/solar/galaxy-generate";
import { FRAME } from "@/lib/solar/frame-order";

/** Matches the `lg` breakpoint the HUD uses to dock the panel on the right. */
const SHEET_BELOW = 1024;
const TAN_HALF_FOV = Math.tan((42 / 2) * (Math.PI / 180));
const overviewVec = new Vector3();
const galaxyCamVec = new Vector3();

/**
 * Where the wide shot sits, fitted to the window. It used to be one fixed
 * point for every screen, so a laptop cut off Saturn, Uranus and Neptune and a
 * phone showed four planets under an empty top third.
 *
 * Wide screens fit Neptune's orbit across the frame. A tall phone cannot (the
 * planets would be specks), so it fits Jupiter's orbit across and looks down
 * more steeply, which uses the spare height to bring the outer orbits in at
 * the top and bottom.
 */
function overviewFor(mode: ScaleMode, aspect: number) {
  const wide = aspect >= 1;
  const fit =
    mode === "visual"
      ? bodyOrbit(getBody(wide ? "neptune" : "jupiter"), mode)
      : bodyOrbit(getBody(wide ? "jupiter" : "mars"), mode) * (wide ? 1.3 : 1.6);
  const dist = (fit * 1.2) / (TAN_HALF_FOV * Math.min(aspect, 1.9));
  const elev = (wide ? 30 : 52) * (Math.PI / 180);
  return overviewVec.set(0, Math.sin(elev) * dist, Math.cos(elev) * dist);
}
const GALAXY_CAM = new Vector3(GALAXY_CENTER.x + 120, 1580, GALAXY_CENTER.z + 1180);
const ORIGIN = new Vector3(0, 0, 0);
const destCam = new Vector3();
const destTarget = new Vector3();
const galaxyLook = new Vector3(GALAXY_CENTER.x, 0, GALAXY_CENTER.z);
const offset = new Vector3();
const UP = new Vector3(0, 1, 0);
const SGR_CAM = new Vector3(GALAXY_CENTER.x + 26, 9.5, GALAXY_CENTER.z + 20);
const SGR_LOOK = new Vector3(GALAXY_CENTER.x, 0, GALAXY_CENTER.z);

type OrbitLike = Object3D & {
  target: Vector3;
  enabled: boolean;
  minDistance: number;
  maxDistance: number;
  enableDamping: boolean;
  update: () => void;
};

function frameBody(
  id: string,
  pos: { x: number; y: number; z: number },
  radius: number,
  sheet: boolean,
) {
  // Below the desktop breakpoint the info panel is a sheet across the bottom
  // of the screen, so stand further back (the globe would otherwise fill a
  // narrow screen) and aim below the planet, which lifts it into the clear
  // area above the sheet.
  const tall = sheet;
  destTarget.set(pos.x, pos.y - (tall ? radius * 1.25 : 0), pos.z);
  const dist = Math.max(radius * (tall ? 8.8 : 5.8), id === "sun" ? 8 : 1.15);
  if (id === "sun") {
    destCam.set(dist * 0.7, dist * 0.45, dist);
    return;
  }
  const len = Math.hypot(pos.x, pos.y, pos.z) || 1;
  const rx = pos.x / len;
  const rz = pos.z / len;
  // Three-quarter key: the camera sits about 50 degrees round from the Sun
  // line, so roughly three quarters of the disc is lit and the terminator is
  // in frame. It used to sit 33 degrees off, which is flat front light.
  destCam.set(
    pos.x - rx * dist * 0.62 + rz * dist * 0.73,
    pos.y + dist * 0.3,
    pos.z - rz * dist * 0.62 - rx * dist * 0.73,
  );
}

function applyLook(
  camera: { position: Vector3; lookAt: (v: Vector3) => void },
  oc: OrbitLike | null,
  fromCam: Vector3,
  fromTarget: Vector3,
  toCam: Vector3,
  toTarget: Vector3,
  e: number,
) {
  camera.position.lerpVectors(fromCam, toCam, e);
  destTarget.lerpVectors(fromTarget, toTarget, e);
  if (oc?.target) oc.target.copy(destTarget);
  camera.lookAt(destTarget);
}

export function CameraRig() {
  const { camera, controls } = useThree();
  const size = useThree((s) => s.size);
  const aspect = size.width / Math.max(size.height, 1);
  const placed = useRef(false);
  const selectedId = useSolar((s) => s.selectedId);
  const focusGen = useSolar((s) => s.focusGen);
  const scaleMode = useSolar((s) => s.scaleMode);
  const galaxyView = useSolar((s) => s.galaxyView);
  const sgrASelected = useSolar((s) => s.sgrASelected);
  const fly = useRef(0);
  const startCam = useRef(new Vector3());
  const startTarget = useRef(new Vector3());
  const lastPos = useRef(new Vector3());
  const following = useRef(false);
  const reduce = useRef(false);

  useEffect(() => {
    reduce.current = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }, []);

  useEffect(() => {
    const oc = controls as OrbitLike | null;
    startCam.current.copy(camera.position);
    if (oc?.target) startTarget.current.copy(oc.target);
    else startTarget.current.copy(ORIGIN);
    fly.current = reduce.current ? 0 : 1;
    if (!placed.current) {
      // First frame: start in the fitted wide shot rather than flying to it.
      placed.current = true;
      camera.position.copy(overviewFor(scaleMode, aspect));
      fly.current = 0;
    }
    following.current = false;
    if (selectedId) {
      const p = bodyWorldPos.get(selectedId);
      if (p) lastPos.current.set(p.x, p.y, p.z);
    }
    camera.far = galaxyView ? 8000 : scaleMode === "true" ? 900 : 400;
    camera.updateProjectionMatrix();
  }, [selectedId, focusGen, galaxyView, sgrASelected, scaleMode]);

  useFrame((_, delta) => {
    const oc = (controls as OrbitLike | null) ?? null;
    const d = Math.min(delta, 0.1);
    const overview = overviewFor(scaleMode, aspect);
    const maxOut = Math.max(scaleMode === "true" ? 520 : 150, overview.length() * 1.5);

    if (galaxyView) {
      camera.far = 8000;
      camera.updateProjectionMatrix();
      // A tall screen needs to stand further back to fit the disc across.
      const toCam = sgrASelected
        ? SGR_CAM
        : aspect < 1
          ? galaxyCamVec.copy(GALAXY_CAM).sub(galaxyLook).multiplyScalar(1.7).add(galaxyLook)
          : GALAXY_CAM;
      const toLook = sgrASelected ? SGR_LOOK : galaxyLook;
      if (oc) {
        oc.minDistance = sgrASelected ? 20 : 120;
        oc.maxDistance = 4200;
        oc.enabled = fly.current <= 0;
      }
      if (fly.current > 0) {
        fly.current = Math.max(0, fly.current - d * (sgrASelected ? 1.35 : 1.25));
        const t = 1 - fly.current;
        const e = 1 - (1 - t) ** 2;
        applyLook(camera, oc, startCam.current, startTarget.current, toCam, toLook, e);
        if (fly.current === 0 && oc) oc.enabled = true;
      }
      following.current = false;
      return;
    }

    const comingHome = fly.current > 0 && camera.position.length() > maxOut * 1.05;
    if (oc) {
      // Clear the surface of whatever the controls are orbiting. A flat
      // minimum let you fly inside the gas giants in true-size mode, where
      // Jupiter's radius is 1.98 and the Sun's is 19.7 against a floor of 0.45.
      const focus = selectedId ? getBody(selectedId) : SUN;
      oc.minDistance = Math.max(bodyRadius(focus, scaleMode) * 1.35, 0.05);
      oc.maxDistance = comingHome ? 4200 : maxOut;
    }

    if (!selectedId) {
      if (oc) oc.enabled = !comingHome;
      if (fly.current > 0) {
        fly.current = Math.max(0, fly.current - d * 1.15);
        const t = 1 - fly.current;
        const e = 1 - (1 - t) ** 3;
        applyLook(camera, oc, startCam.current, startTarget.current, overview, ORIGIN, e);
        if (fly.current === 0 && oc) {
          oc.enabled = true;
          oc.maxDistance = maxOut;
          oc.update();
        }
      }
      following.current = false;
      return;
    }

    const pos = bodyWorldPos.get(selectedId);
    if (!pos) return;
    const body = getBody(selectedId);
    frameBody(selectedId, pos, bodyRadius(body, scaleMode), size.width < SHEET_BELOW);

    if (fly.current > 0) {
      if (oc) oc.enabled = false;
      fly.current = Math.max(0, fly.current - d * 1.35);
      const t = 1 - fly.current;
      const e = 1 - (1 - t) ** 3;
      applyLook(camera, oc, startCam.current, startTarget.current, destCam, destTarget, e);
      if (fly.current === 0) {
        lastPos.current.copy(destTarget);
        following.current = true;
        if (oc) oc.enabled = true;
      }
      oc?.update?.();
      return;
    }

    if (!oc?.target) return;
    if (!following.current) {
      lastPos.current.copy(destTarget);
      following.current = true;
      oc.enabled = true;
    }
    // Follow in the planet's rotating frame: carry the camera along AND turn
    // it by however far the planet moved round the Sun. Sliding alone kept the
    // camera's compass heading fixed while the Sun direction swung past it,
    // so the lighting ran from full face to silhouette once per orbit.
    // Whatever angle the user has dragged to is kept, relative to the Sun.
    const turn =
      Math.atan2(destTarget.z, destTarget.x) -
      Math.atan2(lastPos.current.z, lastPos.current.x);
    offset.copy(camera.position).sub(lastPos.current);
    // applyAxisAngle about +Y by a turns a point's atan2(z, x) by -a.
    if (selectedId !== "sun") offset.applyAxisAngle(UP, -turn);
    camera.position.copy(destTarget).add(offset);
    oc.target.copy(destTarget);
    lastPos.current.copy(destTarget);
    oc.update();
  }, FRAME.camera);

  return null;
}

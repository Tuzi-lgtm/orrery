import { useFrame, useThree } from "@react-three/fiber";
import { wrapEffect } from "@react-three/postprocessing";
import { BlendFunction, Effect, EffectAttribute } from "postprocessing";
import { useMemo, useRef } from "react";
import { Uniform, Vector2, Vector3 } from "three";
import { GALAXY_CENTER_VEC } from "./galaxy-space";
import { useSolar } from "@/lib/solar/store";

const FRAG = /* glsl */ `
uniform vec2 uCenter;
uniform float uRadius;
uniform float uK;
uniform float uAspect;

// Gravitational lensing, done on the finished picture.
//
// A point mass bends light so that what you see at distance r from the hole
// really lies at r - E*E/r, where E is the Einstein radius. That one formula
// is the whole effect: far from the hole it changes nothing, close in it
// squeezes the sky radially and so stretches it round the hole into arcs.
//
// The version this replaces was built from several hand-tuned terms and a
// clamp. The clamp made every pixel near the hole read from the same ring of
// the picture, which dragged stars out into straight needles pointing at the
// centre, and the seams between the terms showed as kinks and rings.
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  if (uK < 0.001 || uRadius < 0.0005) {
    outputColor = inputColor;
    return;
  }
  vec2 aspect = vec2(uAspect, 1.0);
  vec2 d = (uv - uCenter) * aspect;
  float r = length(d);
  float rSh = uRadius;
  // The shadow and photon ring are drawn by the black hole itself.
  if (r < rSh * 0.95) {
    outputColor = inputColor;
    return;
  }

  float E = rSh * 1.45;
  float src = r - (E * E) / r;
  // The picture being bent already has the hole painted in its middle, so a
  // source radius of zero must not read the hole back. Treat the edge of the
  // shadow as the innermost thing there is to see: smooth, never less than
  // that edge, and equal to the plain formula once clear of it. Inside the
  // Einstein ring src is negative and this folds it back out, which gives
  // the faint mirrored second image a real lens has there.
  float floorR = rSh * 1.04;
  float bent = sqrt(src * src + floorR * floorR);
  // Let go smoothly: by ten shadow radii out the sky is exactly as drawn.
  float hold = 1.0 - smoothstep(rSh * 3.0, rSh * 10.0, r);
  float from = mix(r, bent, hold * clamp(uK, 0.0, 1.0));

  vec2 at = uCenter + (d / r) * from / aspect;
  vec4 col = texture(inputBuffer, clamp(at, 0.0, 1.0));
  // Fade the join with the hole's own rendering over a sliver of radius.
  outputColor = mix(inputColor, col, smoothstep(rSh * 0.95, rSh * 1.08, r));
}
`;

export class GravityLensImpl extends Effect {
  constructor() {
    super("GravityLens", FRAG, {
      blendFunction: BlendFunction.NORMAL,
      attributes: EffectAttribute.CONVOLUTION,
      uniforms: new Map<string, Uniform<any>>([
        ["uCenter", new Uniform(new Vector2(0.5, 0.5))],
        ["uRadius", new Uniform(0.08)],
        ["uK", new Uniform(0)],
        ["uAspect", new Uniform(1)],
      ]),
    });
  }
}

const GravityLens = wrapEffect(GravityLensImpl);

export function GravityLensPass() {
  const ref = useRef<GravityLensImpl>(null);
  const { camera, size } = useThree();
  const galaxyView = useSolar((s) => s.galaxyView);
  const ndc = useMemo(() => new Vector3(), []);
  const right = useMemo(() => new Vector3(), []);
  const edge = useMemo(() => new Vector3(), []);

  useFrame(() => {
    const fx = ref.current;
    if (!fx) return;
    const u = fx.uniforms;
    u.get("uAspect")!.value = size.width / Math.max(size.height, 1);
    if (!galaxyView) {
      u.get("uK")!.value = 0;
      return;
    }
    ndc.copy(GALAXY_CENTER_VEC).project(camera);
    if (ndc.z < 0 || ndc.z > 1) {
      u.get("uK")!.value = 0;
      return;
    }
    u.get("uCenter")!.value.set(ndc.x * 0.5 + 0.5, ndc.y * 0.5 + 0.5);
    right.setFromMatrixColumn(camera.matrixWorld, 0).normalize();
    edge.copy(GALAXY_CENTER_VEC).addScaledVector(right, 5.2).project(camera);
    const rUv = Math.hypot(edge.x - ndc.x, edge.y - ndc.y) * 0.5;
    u.get("uRadius")!.value = Math.max(rUv, 0.006);
    // This pass bends the finished picture, which is right for the galaxy
    // seen from afar, where the hole is a dot. Up close the hole traces its
    // own bent light, disc and all, and bending that image a second time
    // tore the disc into whorls. So hand over as the hole grows in frame.
    const t = Math.min(1, Math.max(0, (rUv - 0.01) / 0.02));
    u.get("uK")!.value = 1 - t * t * (3 - 2 * t);
  });

  return <GravityLens ref={ref} />;
}

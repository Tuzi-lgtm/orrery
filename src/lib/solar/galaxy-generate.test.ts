import assert from "node:assert/strict";
import test from "node:test";
import {
  GALAXY_ARMS,
  GALAXY_BAR_LEN,
  GALAXY_PITCH,
  GALAXY_RADIUS,
  GALAXY_SUN_ANGLE,
  GALAXY_SUN_R,
  armAngle,
  makeCloud,
  makeHalo,
  spiralPhase,
} from "./galaxy-generate.ts";

const TAU = Math.PI * 2;
const wrap = (a: number) => ((a % TAU) + TAU) % TAU;

test("arms are wound like the Milky Way's, about 12 degrees", () => {
  const degrees = (Math.atan(GALAXY_PITCH) * 180) / Math.PI;
  assert.ok(degrees > 10 && degrees < 14, `pitch is ${degrees.toFixed(1)} degrees`);
});

test("two major arms leave the two ends of the bar, two minor arms sit between", () => {
  const major = GALAXY_ARMS.filter((a) => a.major).map((a) => a.phase);
  const minor = GALAXY_ARMS.filter((a) => !a.major).map((a) => a.phase);
  assert.deepEqual(major, [0, Math.PI]);
  assert.deepEqual(minor, [Math.PI / 2, (Math.PI * 3) / 2]);
});

test("armAngle is the inverse of spiralPhase", () => {
  for (const arm of GALAXY_ARMS) {
    for (let r = GALAXY_BAR_LEN * 1.1; r < GALAXY_RADIUS; r += 37) {
      const miss = wrap(spiralPhase(r, armAngle(r, arm.phase)) - arm.phase + Math.PI) - Math.PI;
      assert.ok(Math.abs(miss) < 0.03, `${arm.name} at r=${r}: off by ${miss}`);
    }
  }
});

test("the Sun sits between a minor arm inside it and a major arm outside it", () => {
  // Phase falls as radius rises, so the next arm outward is the one whose
  // phase is just below the Sun's and the next inward the one just above.
  const sun = wrap(spiralPhase(GALAXY_SUN_R, GALAXY_SUN_ANGLE));
  const gapOut = (phase: number) => wrap(sun - phase);
  const gapIn = (phase: number) => wrap(phase - sun);
  const outside = [...GALAXY_ARMS].sort((a, b) => gapOut(a.phase) - gapOut(b.phase))[0];
  const inside = [...GALAXY_ARMS].sort((a, b) => gapIn(a.phase) - gapIn(b.phase))[0];
  assert.equal(outside.name, "Perseus");
  assert.equal(outside.major, true);
  assert.equal(inside.name, "Sagittarius");
  assert.equal(inside.major, false);
  // And clear of both: not sitting on either ridge.
  assert.ok(gapOut(outside.phase) > 0.3, "too close to the arm outside");
  assert.ok(gapIn(inside.phase) > 0.25, "too close to the arm inside");
  // Real distances for scale: Perseus ~1.2x the Sun's radius, Sagittarius ~0.9x.
  const rOut = GALAXY_SUN_R * Math.exp(gapOut(outside.phase) * GALAXY_PITCH);
  const rIn = GALAXY_SUN_R * Math.exp(-gapIn(inside.phase) * GALAXY_PITCH);
  assert.ok(rOut / GALAXY_SUN_R > 1.1 && rOut / GALAXY_SUN_R < 1.4);
  assert.ok(rIn / GALAXY_SUN_R > 0.8 && rIn / GALAXY_SUN_R < 0.97);
});

test("star cloud is finite, stays in the disc and keeps the nucleus clear", () => {
  const { positions, colors, sizes } = makeCloud(20_000, "star", 4);
  let outside = 0;
  for (let i = 0; i < sizes.length; i++) {
    const x = positions[i * 3] + 460;
    const y = positions[i * 3 + 1];
    const z = positions[i * 3 + 2] + 90;
    assert.ok(Number.isFinite(x + y + z + colors[i * 3] + sizes[i]), `point ${i} is not finite`);
    assert.ok(Math.hypot(x, y, z) >= 11.9, `point ${i} is inside the nucleus`);
    assert.ok(colors[i * 3] >= 0 && colors[i * 3 + 1] >= 0 && colors[i * 3 + 2] >= 0);
    // Past the rim a star must have faded out, not hang there lit.
    if (Math.hypot(x, z) > GALAXY_RADIUS * 1.02) {
      outside++;
      assert.equal(colors[i * 3] + colors[i * 3 + 1] + colors[i * 3 + 2], 0);
    }
  }
  assert.ok(outside < sizes.length * 0.05);
});

test("halo is a ball round the galaxy, not part of the disc, and clear of the centre", () => {
  const { positions, colors } = makeHalo(9_000);
  let high = 0;
  for (let i = 0; i < 9_000; i++) {
    const x = positions[i * 3] + 460;
    const y = positions[i * 3 + 1];
    const z = positions[i * 3 + 2] + 90;
    assert.ok(Number.isFinite(x + y + z + colors[i * 3]));
    assert.ok(Math.hypot(x, y, z) > 70, `halo point ${i} is at the centre`);
    if (Math.abs(y) > 60) high++;
  }
  // The disc is a few units thick; most of the halo must stand well out of it.
  assert.ok(high > 9_000 * 0.4, `only ${high} halo points are out of the plane`);
});

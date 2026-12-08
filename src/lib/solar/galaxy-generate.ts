/**
 * Procedural Milky Way: ~540k points across the disc, arms, bar and core.
 *
 * Pure maths -- no `three`, no DOM -- so the galaxy worker can pull it in
 * without the renderer and hand back plain typed arrays. `galaxy.tsx` turns
 * those into BufferGeometry.
 */

/** Plain RGB accumulator, standing in for three's Color. */
class Rgb {
  r = 0;
  g = 0;
  b = 0;
  setRGB(r: number, g: number, b: number) {
    this.r = r;
    this.g = g;
    this.b = b;
    return this;
  }
}

export type CloudKind = "star" | "dust" | "cluster";

/** One cloud's attributes, each transferable straight back to the main thread. */
export interface CloudBuffers {
  positions: Float32Array;
  colors: Float32Array;
  sizes: Float32Array;
}

export const GALAXY_CENTER = { x: -460, y: 0, z: -90 };
export const GALAXY_RADIUS = 900;
/**
 * Tangent of the arms' pitch angle: 0.205 is 11.6 degrees, inside the 10-14
 * degrees usually quoted for the Milky Way. It was 0.38 (21 degrees), which
 * drew two open arms like a grand-design spiral rather than our four tightly
 * wound ones. The value is also what puts the Sun where it belongs; see
 * `spiralPhase`.
 */
export const GALAXY_PITCH = 0.205;
export const GALAXY_SUN_R = Math.hypot(GALAXY_CENTER.x, GALAXY_CENTER.z);
export const GALAXY_SUN_ANGLE = Math.atan2(-GALAXY_CENTER.z, -GALAXY_CENTER.x);
export const GALAXY_BAR_ANGLE = GALAXY_SUN_ANGLE + 0.48;
export const GALAXY_ARM_ROT = GALAXY_BAR_ANGLE;
export const GALAXY_BAR_LEN = GALAXY_RADIUS * 0.2;

/**
 * The arms, once. The point clouds here and the glow and dust shaders in
 * `galaxy.tsx` all draw from this one model; they used to carry four copies
 * that disagreed (per-arm pitch here, plain pitch there), which left bare
 * arcs of stars hanging off the glow at the rim.
 *
 * `phase` is where the arm leaves the bar, as an angle from the bar's axis.
 * The two major arms leave its two ends; the two minor arms sit between.
 * `reach` is how far out the arm runs, as a fraction of the disc radius.
 */
export const GALAXY_ARMS = [
  { name: "Perseus", phase: 0, major: true, reach: 1 },
  { name: "Scutum-Centaurus", phase: Math.PI, major: true, reach: 1 },
  { name: "Sagittarius", phase: Math.PI / 2, major: false, reach: 0.86 },
  { name: "Norma", phase: (Math.PI * 3) / 2, major: false, reach: 0.86 },
] as const;

/** Pitch of the Orion spur relative to the arms: it cuts across between two. */
export const GALAXY_SPUR_PITCH = 2.6;

/**
 * A slow meander so the arms are not perfect logarithmic spirals. Built from
 * sines, not noise, because the shaders must compute the very same curve and
 * hash noise does not agree between JS doubles and GPU floats. The angle
 * terms have whole-number frequencies so there is no seam at +-pi. The 1.7
 * makes it zero at the Sun, which leaves the Sun where the pitch put it:
 * a tenth of its radius outside the Sagittarius arm and a quarter inside
 * Perseus. `lr` is ln(r / bar length).
 */
export function armWiggle(lr: number, ang: number) {
  return 0.14 * Math.sin(5 * lr + 2 * ang + 1.7) + 0.08 * Math.sin(11 * lr - 3 * ang + 1.3);
}

/**
 * Spiral phase of a point in the galaxy's rest frame. A point is on an arm
 * when this equals the arm's `phase` (mod 2 pi). It falls as r rises, so a
 * phase slightly above an arm's is that arm's inner edge.
 */
export function spiralPhase(r: number, ang: number) {
  const lr = Math.log(Math.max(r, 1) / GALAXY_BAR_LEN);
  return ang - GALAXY_ARM_ROT - lr / GALAXY_PITCH - armWiggle(lr, ang);
}

/** The angle at which an arm's ridge crosses radius r: `spiralPhase` inverted. */
export function armAngle(r: number, phase: number) {
  const lr = Math.log(Math.max(r, 1) / GALAXY_BAR_LEN);
  const base = GALAXY_ARM_ROT + phase + lr / GALAXY_PITCH;
  let th = base;
  for (let k = 0; k < 3; k++) th = base + armWiggle(lr, th);
  return th;
}

/** The Orion spur's ridge: a short, steeper arc through the Sun. */
export function spurAngle(r: number) {
  return GALAXY_SUN_ANGLE + Math.log(r / GALAXY_SUN_R) / (GALAXY_PITCH * GALAXY_SPUR_PITCH);
}

/**
 * Myr per revolution of the spiral pattern. Arms and the bar are baked into
 * the point positions, so they are structures, not free-floating stars: every
 * cloud has to turn at this one rigid rate or they shear apart. They used to
 * turn differentially (`28 + r * 0.12`), which wound the arms up and smeared
 * the bar into a ring within ~24 Myr of viewing — about 24s at 1x, 1.5s at 16x
 * — while the painted arms in the volume shader stayed put at this period.
 */
export const GALAXY_PATTERN_PERIOD = 28 + GALAXY_RADIUS * 0.45 * 0.12;
function hash(i: number, salt: number) {
  const n = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453;
  return n - Math.floor(n);
}

/**
 * A second, unrelated hash. `hash(i, a)` and `hash(i, b)` are the same sine
 * wave at two phase offsets, so they are correlated: picking a star's
 * population with one and its angle with the other sorted the bulge and the
 * field stars into visible wedges. Angles for those come from here.
 */
function hash2(i: number, salt: number) {
  let h = Math.imul(i ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(salt + 1, 0xc2b2ae35);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  h = Math.imul(h, 0x297a2d39);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

function vnoise(x: number, y: number) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const h = (a: number, b: number) => hash(a * 19 + b * 47, 17);
  return (
    h(ix, iy) * (1 - ux) * (1 - uy) +
    h(ix + 1, iy) * ux * (1 - uy) +
    h(ix, iy + 1) * (1 - ux) * uy +
    h(ix + 1, iy + 1) * ux * uy
  );
}

const ARM_NOISE = [2.4, 9.1, 14.6, 21.3];

function placeArm(i: number, seed: number, u: number, v: number) {
  const pick = hash(i, seed + 31);
  const spur = pick >= 0.965;
  const k = pick < 0.36 ? 0 : pick < 0.72 ? 1 : pick < 0.845 ? 2 : 3;
  const arm = GALAXY_ARMS[k];
  const major = !spur && arm.major;
  const nOff = spur ? 27.0 : ARM_NOISE[k];

  // The ridge: where the arm's centre line is at this radius.
  let ridgeR: number;
  let theta: number;
  if (spur) {
    ridgeR = GALAXY_SUN_R * (0.93 + u * 0.24);
    theta = spurAngle(ridgeR);
  } else {
    // Arms start at the ends of the bar, not at the nucleus.
    const rIn = GALAXY_BAR_LEN * 1.05;
    ridgeR = rIn + Math.pow(u, 0.62) * (GALAXY_RADIUS * arm.reach - rIn);
    theta = armAngle(ridgeR, arm.phase);
  }

  const d1 = vnoise(ridgeR * 0.008 + nOff, theta * 1.4 + nOff);
  const d2 = vnoise(ridgeR * 0.022 + nOff * 2.0, theta * 3.2);
  const d3 = vnoise(ridgeR * 0.055 + nOff * 0.5, theta * 7.0);
  const dens = Math.pow(d1 * 0.5 + d2 * 0.35 + d3 * 0.15, 1.15);
  const lane = Math.pow(vnoise(ridgeR * 0.0038 + nOff * 0.25, k * 1.7 + ridgeR * 0.0015), 1.85);

  // Scatter ACROSS the arm, which is radial. It used to be added along the
  // tangent, where an arm this tightly wound hardly notices it. One radian of
  // spiral phase is r * pitch across, so the width scales the way the glow's
  // does. Gaussian core, wider on the outer (trailing) side where the young
  // stars drift out of the arm, plus a heavy tail so there is no crisp rim.
  const g =
    Math.sqrt(-2 * Math.log(Math.max(v, 1e-4))) * Math.cos(hash(i, seed + 37) * Math.PI * 2);
  const acrossUnit = ridgeR * GALAXY_PITCH;
  let off = g * acrossUnit * (spur ? 0.34 : major ? 0.2 : 0.16) * (1 + (1 - dens) * 0.6);
  if (off > 0) off *= 1.45;
  const tail = (hash(i, seed + 91) - 0.5) * 2;
  off += Math.sign(tail) * Math.abs(tail) ** 3.2 * acrossUnit * 0.85;

  let r = ridgeR + off;
  let spread = (hash(i, seed + 43) - 0.5) * 8;
  let knot = dens > 0.74 && hash(i, seed + 53) > 0.78;
  let dim = (0.2 + dens * 0.75) * (0.22 + lane * 1.7);

  if (lane < 0.28) {
    dim *= 0.15 + lane;
  }

  if (hash(i, seed + 70) > 0.94) {
    // A star-forming knot on the ridge.
    const cid = Math.floor(hash(i, seed + 71) * 180);
    const cu = hash(cid, seed + 210 + Math.floor(nOff));
    const cR = spur
      ? GALAXY_SUN_R * (0.94 + cu * 0.2)
      : GALAXY_BAR_LEN * 1.1 + cu * (GALAXY_RADIUS * arm.reach * 0.94 - GALAXY_BAR_LEN * 1.1);
    const cTh = spur ? spurAngle(cR) : armAngle(cR, arm.phase);
    const rad = 6 + hash(cid, seed + 212) * 13;
    r = cR + (hash(i, seed + 72) - 0.5) * 2 * rad;
    theta = cTh + (hash(i, seed + 73) - 0.5) * 2 * (rad / Math.max(cR, 50));
    spread = (hash(i, seed + 74) - 0.5) * rad * 0.9;
    off = r - cR;
    ridgeR = cR;
    knot = true;
    dim = 0.5 + hash(i, seed + 75) * 0.32;
  }

  if (hash(i, seed + 63) > 0.9) {
    theta += (hash(i, seed + 64) - 0.5) * 0.35;
    knot = false;
    dim *= 0.6;
  }

  if (dens < 0.2 && hash(i, seed + 67) > 0.55) {
    r = ridgeR + off * 1.6;
    dim *= 0.28;
    knot = false;
  }

  return { r, ridgeR, off, theta, spread, major, spur, knot, dim, dens };
}

export function makeCloud(count: number, kind: CloudKind, seed: number): CloudBuffers {
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const color = new Rgb();
  const cx = GALAXY_CENTER.x;
  const cz = GALAXY_CENTER.z;

  for (let i = 0; i < count; i++) {
    const u = hash(i, seed);
    const v = hash(i, seed + 3);
    const w = hash(i, seed + 7);
    const n = hash(i, seed + 13);
    const q = hash(i, seed + 19);

    let r: number;
    let theta: number;
    let spread: number;
    let size = 0.4;
    let bright = 0.4;
    // Extra height for the populations that are not a thin sheet.
    let tall = 0;

    if (kind === "dust") {
      const a = placeArm(i, seed, u, v);
      // Dust rides the INNER edge of its arm: a quarter radian of phase
      // inside the ridge, the same offset the lane shader uses.
      r = a.ridgeR * Math.exp(-0.24 * GALAXY_PITCH) + a.off * 0.4;
      theta = a.theta;
      spread = a.spread;
      color.setRGB(0.28 + w * 0.1, 0.14 + w * 0.06, 0.08);
      size = 2.0 + q * 3.2;
      bright = (0.14 + w * 0.2) * a.dim;
    } else if (kind === "cluster") {
      // OB associations: loose knots of young blue stars strung along the arms.
      const nAssoc = 84;
      const aid = Math.floor(hash(i, seed + 3) * nAssoc);
      const aPick = hash(aid, 301);
      const arm = GALAXY_ARMS[aPick < 0.4 ? 0 : aPick < 0.8 ? 1 : aPick < 0.9 ? 2 : 3];
      const rIn = GALAXY_BAR_LEN * 1.15;
      const aR = rIn + Math.pow(hash(aid, 302), 0.8) * (GALAXY_RADIUS * arm.reach * 0.9 - rIn);
      const aTh = armAngle(aR, arm.phase);
      const aRad = 7 + Math.pow(hash(aid, 303), 2.2) * 20;
      // was *5.5, which smeared associations into ~35deg arcs across the disc
      const stretch = 1.1 + Math.pow(hash(aid, 305), 1.5) * 0.85;
      const u1 = Math.max(hash(i, seed + 55), 1e-4);
      const u2 = hash(i, seed + 56) * Math.PI * 2;
      const mag = Math.sqrt(-2 * Math.log(u1));
      const gx = mag * Math.cos(u2);
      const gy = mag * Math.sin(u2);
      r = aR + gy * aRad * 0.55;
      theta = aTh + (gx * aRad * stretch) / Math.max(aR, 40);
      spread = gy * aRad * 0.4;
      const fall = Math.exp(-(gx * gx * 0.22 + gy * gy * 0.55));
      const spec = hash(i, seed + 99);
      if (spec < 0.12) color.setRGB(1, 0.42 + w * 0.2, 0.62 + w * 0.12);
      else if (spec < 0.66) color.setRGB(0.6 + w * 0.12, 0.78, 1);
      else color.setRGB(0.92, 0.94, 1);
      size = 0.1 + Math.pow(q, 2.9) * 1.2;
      // The same few hundred stars in a small association stack up into a
      // solid white dash, so the tight ones are held back.
      const packed = Math.min(1, Math.max(0.3, aRad / 20));
      bright = (0.24 + Math.pow(hash(i, seed + 58), 2.2) * 0.95) * fall * packed;
    } else if (n < 0.1) {
      // The old bulge, drawn out along the bar.
      r = Math.pow(hash2(i, seed + 1), 0.7) * GALAXY_RADIUS * 0.15;
      theta = hash2(i, seed + 2) * Math.PI * 2;
      // A plain ellipse. Its radius and brightness used to follow noise
      // sampled around a circle, which gave the bulge lobes with straight
      // edges where the noise cells met.
      const ba = Math.cos(theta) * r * 1.55;
      const bb = Math.sin(theta) * r * 0.72;
      r = Math.hypot(ba, bb);
      theta = GALAXY_BAR_ANGLE + Math.atan2(bb, ba);
      spread = (w - 0.5) * (6 + r * 0.2);
      color.setRGB(1, 0.86 + w * 0.08, 0.68 + w * 0.1);
      // Small and faint: these should melt into the glow, not sit on it
      // like scattered sand.
      size = 0.18 + q * q * 0.6 + Math.max(0, 1 - r / (GALAXY_RADIUS * 0.2)) * 0.3;
      bright = (0.2 + w * 0.22) * 0.85;
      tall = 22;
    } else if (n < 0.24) {
      // The smooth old disc between the arms: exponential, warm near the
      // centre and blue-grey further out.
      r = Math.min(-Math.log(1 - hash2(i, seed + 3) * 0.95) * GALAXY_RADIUS * 0.3, GALAXY_RADIUS);
      theta = hash2(i, seed + 4) * Math.PI * 2;
      spread = 0;
      const t = Math.min(r / (GALAXY_RADIUS * 0.5), 1);
      color.setRGB(1 - t * 0.38, 0.87 - t * 0.17 + w * 0.06, 0.72 + t * 0.2);
      size = 0.12 + Math.pow(q, 2.4) * 0.55;
      bright = 0.07 + w * 0.11;
      // Half of the old disc is the thick disc: dimmer, and several times
      // deeper than the thin disc the arms live in.
      if (hash2(i, seed + 5) < 0.5) {
        tall = 34;
        bright *= 0.8;
      }
    } else {
      const a = placeArm(i, seed, u, v);
      r = a.r;
      theta = a.theta;
      spread = a.spread;
      const spec = hash(i, seed + 99);
      const flux = 0.26 + Math.pow(hash(i, seed + 101), 2.3) * 1.5;
      const inner = 1.0 - Math.min(r / GALAXY_RADIUS, 1);
      // Old warm stars thin out gradually with radius; there used to be a
      // hard switch to gold inside 0.45 R, which read as a khaki disc.
      const warmShare = Math.max(0, Math.min(1, (inner - 0.42) / 0.36)) * 0.6;
      if (a.knot && spec < 0.3) {
        // Pink only inside star-forming knots. It used to be 6% of every
        // arm star as well, which scattered like confetti.
        color.setRGB(1, 0.3 + w * 0.16, 0.48 + w * 0.12);
        size = 0.45 + Math.pow(q, 2.0) * 1.4;
      } else if (hash(i, seed + 103) < warmShare) {
        color.setRGB(1, 0.88 + w * 0.08, 0.7 + w * 0.1);
        size = 0.12 + Math.pow(q, 2.6) * 1.0;
      } else if (spec < 0.62) {
        color.setRGB(0.6 + w * 0.12, 0.76 + w * 0.12, 1);
        size = 0.14 + Math.pow(q, 2.5) * 1.35;
      } else {
        color.setRGB(0.93, 0.95, 1);
        size = 0.1 + Math.pow(q, 2.8) * 1.05;
      }
      bright = flux * a.dim * (a.major ? 1.2 : a.spur ? 0.5 : 0.7) * (0.5 + inner * 0.85);
      if (a.knot) bright *= 1.25;
    }

    // Taper the stars out in step with the volumetric glow. Without this the
    // arms keep full brightness past the point where the haze has faded, so
    // the outer arm tips render as a bare hard-edged arc of dots on black.
    const rim = Math.max(
      0,
      Math.min(1, (GALAXY_RADIUS * 1.02 - r) / (GALAXY_RADIUS * 0.4)),
    );
    bright *= rim * rim;

    const bulge = Math.exp(-((r / (GALAXY_RADIUS * 0.2)) ** 2));
    const x = cx + Math.cos(theta) * r + Math.cos(theta + 1.57) * spread;
    const z = cz + Math.sin(theta) * r + Math.sin(theta + 1.57) * spread;
    // Two hashes summed: a peaked layer with thin wings, not a uniform slab
    // with a flat top and bottom when the disc is seen edge-on.
    const thick = 7 + bulge * bulge * 44 + (1 - r / GALAXY_RADIUS) * 5 + tall;
    let y = (hash(i, seed + 11) + hash(i, seed + 12) - 1) * thick;
    let dx = x - cx;
    let dz = z - cz;
    const near = Math.hypot(dx, y, dz);
    if (near < 12) {
      const s = 12 / Math.max(near, 0.05);
      dx *= s;
      y *= s;
      dz *= s;
    }
    positions[i * 3] = cx + dx;
    positions[i * 3 + 1] = y;
    positions[i * 3 + 2] = cz + dz;
    colors[i * 3] = color.r * bright;
    colors[i * 3 + 1] = color.g * bright;
    colors[i * 3 + 2] = color.b * bright;
    sizes[i] = size;
  }

  return { positions, colors, sizes };
}

export function makeBar(count: number): CloudBuffers {
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const color = new Rgb();
  const ca = Math.cos(GALAXY_BAR_ANGLE);
  const sa = Math.sin(GALAXY_BAR_ANGLE);
  const cx = GALAXY_CENTER.x;
  const cz = GALAXY_CENTER.z;
  for (let i = 0; i < count; i++) {
    // hash2, not hash: with the sine hash the bar's length, width and height
    // were correlated and its stars fell into diagonal streaks.
    const u = hash2(i, 71);
    const v = hash2(i, 73);
    const w = hash2(i, 79);
    const q = hash2(i, 83);
    // Longer and narrower than it was (1.55 long, 0.42 fade, 64 wide): that
    // was nearly round, and a bar has to read as a bar.
    const along = (u - 0.5) * 2.1 * GALAXY_BAR_LEN;
    const endFade = Math.exp(-((along / (GALAXY_BAR_LEN * 0.55)) ** 2));
    // Two hashes summed for width and height: a soft-edged spindle. One
    // uniform hash gave the bar a ruled edge.
    let side = (v + hash2(i, 74) - 1) * (14 + endFade ** 1.15 * 58);
    let y = (w + hash2(i, 80) - 1) * (9 + endFade ** 1.1 * 30);
    let ax = along;
    const r0 = Math.hypot(ax, side, y);
    if (r0 < 12) {
      const s = 12 / Math.max(r0, 0.05);
      ax *= s;
      side *= s;
      y *= s;
    }
    positions[i * 3] = cx + ax * ca - side * sa;
    positions[i * 3 + 1] = y;
    positions[i * 3 + 2] = cz + ax * sa + side * ca;
    color.setRGB(1, 0.78 + q * 0.14, 0.4 + w * 0.1);
    const bright = 0.04 + endFade ** 1.65 * 0.7;
    colors[i * 3] = color.r * bright;
    colors[i * 3 + 1] = color.g * bright;
    colors[i * 3 + 2] = color.b * bright;
    sizes[i] = 0.1 + endFade * 0.58;
  }
  return { positions, colors, sizes };
}

export function makeCore(count: number): CloudBuffers {
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const cx = GALAXY_CENTER.x;
  const cz = GALAXY_CENTER.z;
  for (let i = 0; i < count; i++) {
    const u = Math.max(hash(i, 41), 1e-4);
    const v = hash(i, 43);
    const w = hash(i, 47);
    let rho = Math.sqrt(-Math.log(u)) * 38;
    let theta = v * Math.PI * 2;
    const px = Math.cos(theta);
    const pz = Math.sin(theta);
    const n1 = vnoise(px * 1.35 + rho * 0.008, pz * 1.35);
    const n2 = vnoise(px * 2.1 + 4.5, pz * 2.1 + rho * 0.012);
    const gas = Math.pow(n1 * 0.62 + n2 * 0.38, 1.25);
    theta += (n1 - 0.5) * 0.55;
    rho *= 0.72 + gas * 0.7;
    if (gas < 0.38) {
      rho *= 1.1 + hash(i, 51) * 0.7;
    }
    const h = 5 + 32 * Math.exp(-((rho / 28) ** 2));
    let y = (w - 0.5) * h * (0.65 + gas * 0.55);
    const near = Math.hypot(rho, y);
    if (near < 12) {
      const s = 12 / Math.max(near, 0.05);
      rho *= s;
      y *= s;
    }
    positions[i * 3] = cx + Math.cos(theta) * rho;
    positions[i * 3 + 1] = y;
    positions[i * 3 + 2] = cz + Math.sin(theta) * rho;
    const fade = Math.exp(-((rho / 44) ** 2));
    const hot = (0.16 + fade * 0.9) * (0.28 + gas * 1.15);
    colors[i * 3] = 1 * hot;
    colors[i * 3 + 1] = 0.78 * hot;
    colors[i * 3 + 2] = 0.42 * hot;
    sizes[i] = 0.14 + hash(i, 53) * 0.42 + fade * gas * 0.4;
  }
  return { positions, colors, sizes };
}

/**
 * The halo: a faint, slightly flattened ball of old stars round the whole
 * galaxy, and the globular clusters that orbit in it. Neither belongs to the
 * disc, so neither takes its thickness or its rim.
 */
export function makeHalo(count: number): CloudBuffers {
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const cx = GALAXY_CENTER.x;
  const cz = GALAXY_CENTER.z;
  const perCluster = 12;
  const clusters = Math.min(150, Math.floor(count / (perCluster * 4)));
  const place = (id: number, salt: number, r: number, flat: number) => {
    const cosT = hash2(id, salt) * 2 - 1;
    const sinT = Math.sqrt(1 - cosT * cosT);
    const ph = hash2(id, salt + 1) * Math.PI * 2;
    return [Math.cos(ph) * sinT * r, cosT * r * flat, Math.sin(ph) * sinT * r];
  };
  for (let i = 0; i < count; i++) {
    let x: number;
    let y: number;
    let z: number;
    let bright: number;
    let size: number;
    let cr = 0.92;
    let cg = 0.9;
    let cb = 0.88;
    if (i < clusters * perCluster) {
      const g = Math.floor(i / perCluster);
      const k = i % perCluster;
      // Crowded toward the centre, thinning out to about 0.8 of the disc radius.
      // None closer than 110: one hanging beside the camera would intrude on
      // the view from Sagittarius A*.
      const r = 110 / Math.pow(1 - hash2(g, 601) * 0.97, 0.55);
      [x, y, z] = place(g, 602, r, 0.72);
      const spread = k === 0 ? 0 : 2.6;
      x += (hash2(i, 611) + hash2(i, 612) - 1) * spread;
      y += (hash2(i, 613) + hash2(i, 614) - 1) * spread;
      z += (hash2(i, 615) + hash2(i, 616) - 1) * spread;
      cr = 1;
      cg = 0.88;
      cb = 0.7;
      bright = k === 0 ? 0.95 : 0.5;
      size = k === 0 ? 1.25 : 0.5 + hash2(i, 617) * 0.4;
    } else {
      const r = 120 / Math.pow(1 - hash2(i, 621) * 0.985, 0.5);
      [x, y, z] = place(i, 622, r, 0.66);
      bright = (0.1 + hash2(i, 624) ** 3 * 0.3) * Math.max(0, 1 - r / (GALAXY_RADIUS * 1.15));
      size = 0.16 + hash2(i, 625) ** 2 * 0.45;
    }
    positions[i * 3] = cx + x;
    positions[i * 3 + 1] = y;
    positions[i * 3 + 2] = cz + z;
    colors[i * 3] = cr * bright;
    colors[i * 3 + 1] = cg * bright;
    colors[i * 3 + 2] = cb * bright;
    sizes[i] = size;
  }
  return { positions, colors, sizes };
}

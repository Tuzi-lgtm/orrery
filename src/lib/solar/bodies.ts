export type BodyKind = "star" | "terrestrial" | "gas-giant" | "ice-giant";

export type BodyId =
  | "sun"
  | "mercury"
  | "venus"
  | "earth"
  | "mars"
  | "jupiter"
  | "saturn"
  | "uranus"
  | "neptune";

export type ScaleMode = "visual" | "true";

export interface SatelliteDef {
  name: string;
  orbit: number;
  radius: number;
  period: number;
  color: string;
  phase: number;
  realDiameterKm: number;
  realPeriodDays: number;
  fact: string;
}

export interface BodyDef {
  id: BodyId;
  name: string;
  kind: BodyKind;
  orbitRadius: number;
  radius: number;
  period: number;
  phase: number;
  eccentricity: number;
  inclination: number;
  tilt: number;
  spin: number;
  color: string;
  emissive?: string;
  realDistanceAu: number;
  realPeriodDays: number;
  realDiameterKm: number;
  moons: number;
  /** Mass in Earth masses. */
  massEarths: number;
  /** Gravity at the surface, or at the cloud tops for the giants, in m/s². */
  gravity: number;
  /** One turn on its axis, as shown. */
  day: string;
  /** Typical temperature, as shown. */
  temp: string;
  /** Mean longitude at J2000 and its rate, for placing the planet today. */
  meanLonDeg: number;
  meanLonRate: number;
  /** Longitude of perihelion: which way the long axis of the orbit points. */
  periLonDeg: number;
  fact: string;
  rings?: { inner: number; outer: number };
  satellites?: SatelliteDef[];
  textureSeed: number;
}

function visPeriod(days: number) {
  return Math.sqrt(days) * 0.46;
}

export const BODIES: BodyDef[] = [
  {
    id: "sun",
    name: "Sun",
    kind: "star",
    orbitRadius: 0,
    radius: 3.15,
    period: 1,
    phase: 0,
    eccentricity: 0,
    inclination: 0,
    tilt: 0.12,
    spin: 0.08,
    color: "#f0d9a0",
    emissive: "#fff4d0",
    realDistanceAu: 0,
    realPeriodDays: 0,
    realDiameterKm: 1_392_700,
    moons: 0,
    massEarths: 333000,
    gravity: 274,
    day: "about 27 days",
    temp: "5,500 °C at the surface",
    meanLonDeg: 0,
    meanLonRate: 0,
    periLonDeg: 0,
    fact: "A G-type main-sequence star holding the system in place. More than 99% of the mass lives here.",
    textureSeed: 1,
  },
  {
    id: "mercury",
    name: "Mercury",
    kind: "terrestrial",
    orbitRadius: 8.2,
    radius: 0.28,
    period: visPeriod(88),
    phase: 0.4,
    eccentricity: 0.206,
    inclination: 0.12,
    tilt: 0.01,
    spin: 0.22,
    color: "#9a9086",
    realDistanceAu: 0.39,
    realPeriodDays: 88,
    realDiameterKm: 4_879,
    moons: 0,
    massEarths: 0.055,
    gravity: 3.7,
    day: "59 days",
    temp: "−180 to 430 °C",
    meanLonDeg: 252.251,
    meanLonRate: 149472.674,
    periLonDeg: 77.457,
    fact: "The innermost world. Days last longer than years, and the sky never holds a moon.",
    textureSeed: 11,
  },
  {
    id: "venus",
    name: "Venus",
    kind: "terrestrial",
    orbitRadius: 11.2,
    radius: 0.52,
    period: visPeriod(225),
    phase: 1.1,
    eccentricity: 0.007,
    inclination: 0.06,
    tilt: 3.1,
    spin: -0.05,
    color: "#d9c089",
    realDistanceAu: 0.72,
    realPeriodDays: 225,
    realDiameterKm: 12_104,
    moons: 0,
    massEarths: 0.815,
    gravity: 8.87,
    day: "243 days, backwards",
    temp: "465 °C",
    meanLonDeg: 181.98,
    meanLonRate: 58517.816,
    periLonDeg: 131.564,
    fact: "A runaway greenhouse wrapped in sulfuric clouds. It spins backwards, and slower than it orbits.",
    textureSeed: 23,
  },
  {
    id: "earth",
    name: "Earth",
    kind: "terrestrial",
    orbitRadius: 15.1,
    radius: 0.55,
    period: visPeriod(365.25),
    phase: 0.2,
    eccentricity: 0.017,
    inclination: 0,
    tilt: 0.41,
    spin: 0.7,
    color: "#6ea0d0",
    realDistanceAu: 1,
    realPeriodDays: 365.25,
    realDiameterKm: 12_742,
    moons: 1,
    massEarths: 1,
    gravity: 9.81,
    day: "23 h 56 min",
    temp: "15 °C on average",
    meanLonDeg: 100.464,
    meanLonRate: 35999.372,
    periLonDeg: 102.937,
    fact: "The only world known to carry liquid oceans and a living atmosphere. One large moon keeps the tilt steady.",
    textureSeed: 42,
    satellites: [
      {
        name: "Moon",
        orbit: 1.35,
        radius: 0.15,
        period: visPeriod(27.3),
        color: "#c5c1b6",
        phase: 0.6,
        realDiameterKm: 3475,
        realPeriodDays: 27.3,
        fact: "The only other world people have walked on. It keeps one face to Earth, and its pull raises the tides.",
      },
    ],
  },
  {
    id: "mars",
    name: "Mars",
    kind: "terrestrial",
    orbitRadius: 19.6,
    radius: 0.36,
    period: visPeriod(687),
    phase: 2.4,
    eccentricity: 0.093,
    inclination: 0.04,
    tilt: 0.44,
    spin: 0.68,
    color: "#c0724a",
    realDistanceAu: 1.52,
    realPeriodDays: 687,
    realDiameterKm: 6_779,
    moons: 2,
    massEarths: 0.107,
    gravity: 3.71,
    day: "24 h 37 min",
    temp: "−65 °C on average",
    meanLonDeg: 355.447,
    meanLonRate: 19140.303,
    periLonDeg: 336.056,
    fact: "A cold desert of iron dust and ancient riverbeds. Polar ice caps grow and shrink with the long seasons.",
    textureSeed: 57,
  },
  {
    id: "jupiter",
    name: "Jupiter",
    kind: "gas-giant",
    orbitRadius: 31.4,
    radius: 1.85,
    period: visPeriod(4_333),
    phase: 0.8,
    eccentricity: 0.049,
    inclination: 0.03,
    tilt: 0.05,
    spin: 1.4,
    color: "#c4a078",
    realDistanceAu: 5.2,
    realPeriodDays: 4_333,
    realDiameterKm: 139_820,
    moons: 115,
    massEarths: 318,
    gravity: 24.8,
    day: "9 h 56 min",
    temp: "−110 °C at the cloud tops",
    meanLonDeg: 34.396,
    meanLonRate: 3034.746,
    periLonDeg: 14.728,
    fact: "The largest planet, a ball of hydrogen and helium with no solid surface. The Great Red Spot is a storm wider than Earth, watched for at least 190 years.",
    textureSeed: 71,
    satellites: [
      {
        name: "Io",
        orbit: 2.55,
        radius: 0.08,
        period: 2.1,
        color: "#e0c46a",
        phase: 0.2,
        realDiameterKm: 3643,
        realPeriodDays: 1.77,
        fact: "The most volcanic body known. Jupiter's gravity kneads its interior, and hundreds of volcanoes repaint the surface in sulphur.",
      },
      {
        name: "Europa",
        orbit: 3.15,
        radius: 0.07,
        period: 3.5,
        color: "#d5d8dc",
        phase: 1.4,
        realDiameterKm: 3122,
        realPeriodDays: 3.55,
        fact: "A shell of ice over a salt-water ocean holding more water than all of Earth's seas.",
      },
      {
        name: "Ganymede",
        orbit: 3.9,
        radius: 0.1,
        period: 5.4,
        color: "#9a8b76",
        phase: 2.1,
        realDiameterKm: 5268,
        realPeriodDays: 7.15,
        fact: "The largest moon in the solar system, bigger than Mercury, and the only moon with its own magnetic field.",
      },
      {
        name: "Callisto",
        orbit: 4.75,
        radius: 0.09,
        period: 7.6,
        color: "#6d675e",
        phase: 3.0,
        realDiameterKm: 4821,
        realPeriodDays: 16.69,
        fact: "One of the most heavily cratered surfaces known, almost unchanged for four billion years.",
      },
    ],
  },
  {
    id: "saturn",
    name: "Saturn",
    kind: "gas-giant",
    orbitRadius: 42.2,
    radius: 1.55,
    period: visPeriod(10_759),
    phase: 1.7,
    eccentricity: 0.057,
    inclination: 0.045,
    tilt: 0.47,
    spin: 1.25,
    color: "#e0c98a",
    realDistanceAu: 9.58,
    realPeriodDays: 10_759,
    realDiameterKm: 116_460,
    moons: 293,
    massEarths: 95.2,
    gravity: 10.4,
    day: "10 h 34 min",
    temp: "−140 °C at the cloud tops",
    meanLonDeg: 49.954,
    meanLonRate: 1222.494,
    periLonDeg: 92.599,
    fact: "The ringed giant. Ice and dust orbit in a sheet thin enough to vanish when seen edge-on.",
    textureSeed: 88,
    rings: { inner: 1.45, outer: 2.45 },
    satellites: [
      {
        name: "Titan",
        orbit: 3.6,
        radius: 0.11,
        period: 6.2,
        color: "#c9a46a",
        phase: 0.9,
        realDiameterKm: 5150,
        realPeriodDays: 15.95,
        fact: "The only moon with a thick atmosphere, and the only place besides Earth with rivers and seas, here of liquid methane.",
      },
    ],
  },
  {
    id: "uranus",
    name: "Uranus",
    kind: "ice-giant",
    orbitRadius: 52.4,
    radius: 0.88,
    period: visPeriod(30_687),
    phase: 2.9,
    eccentricity: 0.046,
    inclination: 0.02,
    tilt: 1.71,
    spin: 0.9,
    color: "#8fd0d4",
    realDistanceAu: 19.2,
    realPeriodDays: 30_687,
    realDiameterKm: 50_724,
    moons: 29,
    massEarths: 14.5,
    gravity: 8.87,
    day: "17 h 14 min, backwards",
    temp: "−195 °C at the cloud tops",
    meanLonDeg: 313.238,
    meanLonRate: 428.482,
    periLonDeg: 170.954,
    fact: "An ice giant rolled onto its side. Seasons last decades, and the rings stand almost vertical.",
    textureSeed: 101,
    rings: { inner: 1.35, outer: 1.7 },
  },
  {
    id: "neptune",
    name: "Neptune",
    kind: "ice-giant",
    orbitRadius: 62.2,
    radius: 0.84,
    period: visPeriod(60_190),
    phase: 0.5,
    eccentricity: 0.009,
    inclination: 0.03,
    tilt: 0.49,
    spin: 0.95,
    color: "#3d6fce",
    realDistanceAu: 30.05,
    realPeriodDays: 60_190,
    realDiameterKm: 49_244,
    moons: 16,
    massEarths: 17.1,
    gravity: 11.15,
    day: "16 h 6 min",
    temp: "−200 °C at the cloud tops",
    meanLonDeg: 304.88,
    meanLonRate: 218.459,
    periLonDeg: 44.965,
    fact: "The farthest planet, still stormy. Winds here are the fastest measured in the solar system.",
    textureSeed: 119,
    satellites: [
      {
        name: "Triton",
        orbit: 1.85,
        radius: 0.08,
        period: 4.4,
        color: "#c8c2b4",
        phase: 1.2,
        realDiameterKm: 2707,
        realPeriodDays: 5.88,
        fact: "It orbits backwards, so it was probably captured from the Kuiper belt. Geysers of nitrogen erupt from its frozen surface.",
      },
    ],
  },
];

/**
 * Moon counts keep climbing as surveys find small irregular satellites, and
 * sources disagree by a dozen at any moment. These are the counts of moons
 * with announced orbits, read 2026-12-06; the panel shows the date so a stale
 * number is visibly stale rather than silently wrong.
 */
export const MOONS_AS_OF = "Dec 2026";

/**
 * Start every planet where it really is today. Mean longitude advances at a
 * known rate from its J2000 value; subtracting the longitude of perihelion
 * gives the mean anomaly, which is what `phase` is. Good to a degree or so,
 * which is far finer than anyone can see here.
 *
 * Only the START is real. Orbital speeds are compressed (see `visPeriod`), so
 * the model drifts away from the real sky as soon as it runs.
 */
export function placeAtDate(date: Date) {
  const centuries = (date.getTime() - Date.UTC(2000, 0, 1, 12)) / (36525 * 86_400_000);
  for (const body of BODIES) {
    if (body.orbitRadius === 0) continue;
    const meanLon = body.meanLonDeg + body.meanLonRate * centuries;
    body.phase = (((meanLon - body.periLonDeg) % 360) * Math.PI) / 180;
  }
}
placeAtDate(new Date());

export const PLANETS = BODIES.filter((b) => b.id !== "sun");
export const SUN = BODIES[0]!;
export const EARTH = BODIES.find((b) => b.id === "earth")!;

const EARTH_DIAM_KM = 12_742;
const TRUE_EARTH_R = 0.18;
const TRUE_AU = 11;
const TRUE_SUN_CLEAR = 1.38;

export function bodyRadius(body: BodyDef, mode: ScaleMode) {
  if (mode === "visual") return body.radius;
  return (body.realDiameterKm / EARTH_DIAM_KM) * TRUE_EARTH_R;
}

export function bodyOrbit(body: BodyDef, mode: ScaleMode) {
  if (mode === "visual") return body.orbitRadius;
  if (body.realDistanceAu === 0) return 0;
  const sunR = bodyRadius(SUN, "true");
  return sunR * TRUE_SUN_CLEAR + body.realDistanceAu * TRUE_AU;
}

export function satRadius(
  parent: BodyDef,
  sat: SatelliteDef,
  mode: ScaleMode,
) {
  if (mode === "visual") return sat.radius;
  return sat.radius * (bodyRadius(parent, mode) / parent.radius);
}

export function satOrbit(
  parent: BodyDef,
  sat: SatelliteDef,
  mode: ScaleMode,
) {
  if (mode === "visual") return sat.orbit;
  return sat.orbit * (bodyRadius(parent, mode) / parent.radius) * 2.4;
}

/**
 * While a planet is selected its orbit is slowed so one lap takes at least
 * this many seconds at 1x. Unslowed, Mercury laps the Sun in 4.3 s and Earth
 * in 8.8 s, which is a fine overview and a dizzying close-up.
 */
const FOCUS_ORBIT_SECONDS = 75;

export function focusOrbitFactor(body: BodyDef) {
  if (body.orbitRadius === 0) return 1;
  return Math.min(1, body.period / FOCUS_ORBIT_SECONDS);
}

export const KIND_LABEL: Record<BodyKind, string> = {
  star: "G-type star",
  terrestrial: "Terrestrial planet",
  "gas-giant": "Gas giant",
  "ice-giant": "Ice giant",
};

export function getBody(id: BodyId) {
  return BODIES.find((b) => b.id === id)!;
}

/**
 * Solve Kepler's equation M = E - e sin E for the eccentric anomaly.
 *
 * Newton-Raphson. At the eccentricities in this system (Mercury is the worst
 * at 0.206) this converges in two or three passes; the cap is there so a bad
 * input cannot spin forever.
 */
function eccentricAnomaly(meanAnomaly: number, e: number) {
  if (e < 1e-6) return meanAnomaly;
  let E = meanAnomaly;
  for (let i = 0; i < 8; i++) {
    const err = E - e * Math.sin(E) - meanAnomaly;
    if (Math.abs(err) < 1e-10) break;
    E -= err / (1 - e * Math.cos(E));
  }
  return E;
}

export function orbitPoint(
  body: BodyDef,
  time: number,
  out: { x: number; y: number; z: number },
  mode: ScaleMode = "visual",
) {
  const a = bodyOrbit(body, mode);
  if (a === 0) {
    out.x = 0;
    out.y = 0;
    out.z = 0;
    return out;
  }
  const e = body.eccentricity;
  // Position on the ellipse is parameterised by the eccentric anomaly, with
  // the Sun at the focus. Time advances the MEAN anomaly uniformly; stepping
  // the eccentric anomaly uniformly instead -- as this did -- sweeps equal
  // angles rather than equal areas, so an eccentric world moved at a constant
  // angular rate and ignored Kepler's second law.
  const meanAnomaly = (time / body.period) * Math.PI * 2 + body.phase;
  const angle = eccentricAnomaly(meanAnomaly, e);
  const b = a * Math.sqrt(1 - e * e);
  // In the orbit's own frame: perihelion on +x, Sun at the focus.
  const px = Math.cos(angle) * a - a * e;
  const pz = Math.sin(angle) * b;
  // Turn the ellipse so its perihelion points the way the real one does, and
  // run it counter-clockwise seen from the north (+y), as the planets do.
  // With y up that is from +x towards -z, hence the minus on z.
  const w = (body.periLonDeg * Math.PI) / 180;
  const cw = Math.cos(w);
  const sw = Math.sin(w);
  out.x = px * cw - pz * sw;
  out.y = Math.sin(angle) * body.inclination * a * 0.08;
  out.z = -(px * sw + pz * cw);
  return out;
}

# Orrery

An interactive 3D model of the solar system, and of the Milky Way around it.

- Planets start where they really are today and follow real orbit shapes.
- Earth, Mars, Jupiter, Mercury and the Moon use NASA photographs.
- Select a planet or one of seven large moons for its facts.
- **Orrery** scale fits everything on screen; **True size** keeps real size ratios.
- **Milky Way** view, with Sagittarius A* at the centre.
- Optional ambient sound.

Live at https://orrery-peach.vercel.app. The ⓘ button in the app says what is
real and what is compressed.

## Run locally

You need **Node.js 20+** and npm.

```bash
npm ci
npm run dev
```

Then open [http://localhost:8080](http://localhost:8080).

```bash
npm test          # unit tests
npm run typecheck
npm run build     # what Vercel runs
```

## Deploy

The repo is connected to Vercel. **Every push to `main` deploys to production**,
and every other pushed branch gets a preview deployment. So work on a branch and
open a pull request; merging is releasing.

No `DATABASE_URL` is needed.

## Try it on an iPhone (local PC still running)

To test a branch before it is deployed, start the app on your computer and open it from the phone on the **same Wi‑Fi**.

1. On the computer: `npm run dev`
2. Find that computer’s LAN address (Windows: `ipconfig`; macOS: `ipconfig getifaddr en0`)
3. On the iPhone, open Safari to `http://YOUR_LAN_IP:8080`  
   Example: `http://192.168.1.23:8080`
4. If it fails to load, allow incoming connections for Node in the firewall.

**iPhone notes**
- Use Safari (WebGL2).
- Sound is off until you tap the speaker — required by iOS.
- Add to Home Screen works (touch icon is included).
- iPhone 12 and newer feel best. Low Power Mode may drop frames.


## Where the solar system lives

| Path | Role |
|---|---|
| `src/routes/index.tsx` | Home page |
| `src/components/solar/solar-app.tsx` | App shell (HUD + canvas) |
| `src/components/solar/scene.tsx` | Three.js canvas, lights, bloom |
| `src/components/solar/bodies.tsx` | Sun, planets, moons, rings, trails |
| `src/components/solar/planet-material.tsx` | Live close-up surface detail |
| `src/components/solar/sun-material.tsx` | Animated photosphere |
| `src/components/solar/camera-rig.tsx` | Click-to-focus fly-ins, orbit limits |
| `src/components/solar/hud.tsx` | Controls and info panel |
| `src/components/solar/galaxy.tsx` | Milky Way view |
| `src/components/solar/black-hole.tsx` | Sagittarius A* disc and photon ring |
| `src/components/solar/gravity-lens.tsx` | Screen-space lensing pass |
| `src/lib/solar/bodies.ts` | Planet data, Kepler orbits, true-size math |
| `src/lib/solar/store.ts` | Pause, speed, selected world, scale, mute |
| `src/lib/solar/galaxy-generate.ts` | Star / dust / bar / core generation |
| `src/lib/solar/texture-paint.ts` | Procedural maps, painted pixel by pixel |
| `src/lib/solar/real-maps.ts` | Loader for the photographic maps |
| `public/textures/` | NASA maps, with sources and licences in `SOURCES.md` |
| `src/lib/solar/audio.ts` | OM drone / whoosh |

Planet textures and the galaxy point clouds are generated in web workers
(`*-worker.ts`, dispatched through `worker-pool.ts`), so neither blocks the
first frame. The galaxy is only built once you open that view.

## Controls

- Drag to orbit, pinch/scroll to zoom
- Click a planet or use the world list to focus
- With a planet selected, click a moon’s name for its facts

| Key | Does |
|---|---|
| `Space` | Pause / resume |
| `[` `]` | Halve / double speed (0.25x–16x) |
| `Esc` | Back out: Sgr A* → Milky Way → system view |
| `0`–`8` | Jump to the Sun, then Mercury outward to Neptune |
| `G` | Milky Way view |
| `L` | World list |
| `M` | Mute |

Shortcuts are ignored while a modifier is held, so browser bindings still work.

- **True size** uses real diameter ratios. Distances are shrunk about 380 times so Neptune fits.
- Orbit speeds are compressed so the outer planets visibly move; the clock counts Earth’s laps.
- A selected planet’s orbit slows down so the close-up holds still.
- Orbits follow Kepler's second law, so eccentric worlds visibly speed up near
  the Sun — Mercury runs 2.3x faster at perihelion than at aphelion.

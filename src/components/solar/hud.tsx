import {
  ChevronDown,
  Eye,
  EyeOff,
  Info,
  List,
  Locate,
  Maximize,
  Minimize,
  Orbit,
  Pause,
  Play,
  Sparkles,
  Volume2,
  VolumeX,
} from "lucide-react";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
} from "react";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import {
  BODIES,
  EARTH,
  KIND_LABEL,
  MOONS_AS_OF,
  getBody,
  type BodyId,
} from "@/lib/solar/bodies";
import {
  playFocusWhoosh,
  setSoundEnabled,
  setSoundFocus,
  setSoundSpeed,
} from "@/lib/solar/audio";
import {
  clearAreaRef,
  galaxyTimeRef,
  orbitTimeRef,
  useSolar,
} from "@/lib/solar/store";
import { cn } from "@/lib/utils";

/**
 * Stops a mouse click from leaving focus on a toggle. A focused pill kept its
 * focus ring after the view changed, so two pills looked selected, and the
 * next Space press both paused the clock and re-pressed the pill. Keyboard
 * focus (Tab) is untouched.
 */
const keepFocus = (e: MouseEvent) => e.preventDefault();

/**
 * Three placements, and in none of them may the panel sit on the subject:
 * a sheet across the bottom on a narrow screen, a card down the right edge on
 * a phone held sideways (there is no height to spare for a sheet), and a card
 * docked top right on a desktop.
 */
const PANEL =
  "pointer-events-auto absolute inset-x-3 bottom-[7.5rem] mx-auto max-h-[52vh] max-w-xl overflow-y-auto rounded-2xl bg-surface/95 p-4 shadow-[var(--shadow-border)] backdrop-blur-sm sm:bottom-28 short:inset-x-auto! short:top-3! short:right-3! short:bottom-auto! short:mx-0! short:max-h-[calc(100dvh-6.75rem)]! short:w-72! lg:inset-x-auto lg:top-24 lg:right-6 lg:bottom-auto lg:mx-0 lg:max-h-[calc(100dvh-12rem)] lg:w-80 lg:max-w-none lg:rounded-3xl lg:p-5";

/** Shared by the slider and the [ ] keys so the two cannot drift apart. */
const MIN_SPEED = 0.25;
const MAX_SPEED = 16;

export function Hud({ ready }: { ready: boolean }) {
  const paused = useSolar((s) => s.paused);
  const speed = useSolar((s) => s.speed);
  const selectedId = useSolar((s) => s.selectedId);
  const showTrails = useSolar((s) => s.showTrails);
  const showLabels = useSolar((s) => s.showLabels);
  const showWorldList = useSolar((s) => s.showWorldList);
  const hintVisible = useSolar((s) => s.hintVisible);
  const scaleMode = useSolar((s) => s.scaleMode);
  const muted = useSolar((s) => s.muted);
  const galaxyView = useSolar((s) => s.galaxyView);
  const sgrASelected = useSolar((s) => s.sgrASelected);
  const focusGen = useSolar((s) => s.focusGen);
  const togglePause = useSolar((s) => s.togglePause);
  const setSpeed = useSolar((s) => s.setSpeed);
  const select = useSolar((s) => s.select);
  const setShowTrails = useSolar((s) => s.setShowTrails);
  const setShowLabels = useSolar((s) => s.setShowLabels);
  const setShowWorldList = useSolar((s) => s.setShowWorldList);
  const setScaleMode = useSolar((s) => s.setScaleMode);
  const toggleMuted = useSolar((s) => s.toggleMuted);
  const setGalaxyView = useSolar((s) => s.setGalaxyView);
  const selectSgrA = useSolar((s) => s.selectSgrA);
  const moonName = useSolar((s) => s.moonName);
  const aboutOpen = useSolar((s) => s.aboutOpen);
  const setAboutOpen = useSolar((s) => s.setAboutOpen);
  const clean = useSolar((s) => s.clean);
  const setClean = useSolar((s) => s.setClean);

  // The clean view also asks the browser for its own full screen. An iPhone
  // has none to give, so that part is best effort: the view is clean either
  // way. Leaving the browser's full screen (Esc, a swipe) leaves the view.
  const enterClean = () => {
    setClean(true);
    void document.documentElement.requestFullscreen?.().catch(() => {});
  };
  const leaveClean = () => {
    setClean(false);
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
  };
  useEffect(() => {
    const onChange = () => {
      if (!document.fullscreenElement) setClean(false);
    };
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, [setClean]);

  useEffect(() => {
    void setSoundEnabled(!muted);
  }, [muted]);

  useEffect(() => {
    if (muted) return;
    setSoundFocus(selectedId);
    setSoundSpeed(speed);
  }, [muted, selectedId, speed]);

  useEffect(() => {
    if (!muted && focusGen > 0) playFocusWhoosh();
  }, [focusGen, muted]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      // Ctrl+L, Cmd+M and friends belong to the browser, not to us.
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.code === "Space") {
        e.preventDefault();
        togglePause();
      } else if (e.code === "Escape") {
        if (useSolar.getState().clean) leaveClean();
        else if (useSolar.getState().aboutOpen) setAboutOpen(false);
        else if (sgrASelected) selectSgrA(false);
        else if (galaxyView) setGalaxyView(false);
        else select(null);
      } else if (e.key === "[") {
        setSpeed(Math.max(MIN_SPEED, speed / 2));
      } else if (e.key === "]") {
        setSpeed(Math.min(MAX_SPEED, speed * 2));
      } else if (e.key === "f" || e.key === "F") {
        if (useSolar.getState().clean) leaveClean();
        else enterClean();
      } else if (e.key === "m" || e.key === "M") {
        toggleMuted();
      } else if (e.key === "l" || e.key === "L") {
        setShowWorldList(!showWorldList);
      } else if (e.key === "g" || e.key === "G") {
        setGalaxyView(!galaxyView);
      } else if (e.key === "0") {
        select("sun");
      } else if (e.key >= "1" && e.key <= "8") {
        const planet = BODIES[Number(e.key)];
        if (planet) select(planet.id);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // enterClean and leaveClean only touch the store and the document.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [galaxyView, select, selectSgrA, setAboutOpen, setGalaxyView, setShowWorldList, setSpeed, sgrASelected, showWorldList, speed, toggleMuted, togglePause]);

  const selected = selectedId ? BODIES.find((b) => b.id === selectedId) : null;

  // Tell the camera which part of the window the open panel leaves clear, so
  // it can put the subject there instead of behind the panel. Measured from
  // the real layout rather than guessed from breakpoints: the panel is a
  // bottom sheet, a side card or a docked card depending on the screen, and
  // it changes height when "More facts" is opened.
  const root = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const measure = () => {
      const panel = el.querySelector<HTMLElement>("[data-panel]");
      if (!panel) {
        clearAreaRef.current = null;
        return;
      }
      const W = window.innerWidth;
      const H = window.innerHeight;
      const p = panel.getBoundingClientRect();
      const head = el.querySelector("[data-hud-title]")?.getBoundingClientRect();
      const foot = el.querySelector("[data-hud-bar]")?.getBoundingClientRect();
      const list = el.querySelector("nav")?.getBoundingClientRect();
      const top = head ? head.bottom : 0;
      const bottom = foot ? foot.top : H;
      if (p.width > W * 0.7) {
        // Sheet across the bottom: the clear band is between title and sheet.
        clearAreaRef.current = { x: 0, y: top, w: W, h: Math.max(40, p.top - top) };
      } else {
        // Card on the right: clear from the world list (if it is a column on
        // the left) across to the card.
        const left = list && list.width < W * 0.5 && list.height > 0 ? list.right : 0;
        const y = H < 520 ? top : 0;
        clearAreaRef.current = { x: left, y, w: Math.max(40, p.left - left), h: bottom - y };
      }
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    const panel = el.querySelector("[data-panel]");
    if (panel) ro.observe(panel);
    window.addEventListener("resize", measure);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [selectedId, moonName, aboutOpen, sgrASelected, showWorldList, galaxyView, clean]);

  if (clean) {
    return (
      <div ref={root} className="pointer-events-none absolute inset-0 z-10 text-fg">
        <CleanExit onExit={leaveClean} />
      </div>
    );
  }

  return (
    <div ref={root} className="pointer-events-none absolute inset-0 z-10 text-fg">
      {/* Soft scrim: the title and mode pills sit over the scene, and without
          it they vanish whenever the Sun or an orbit line passes behind. */}
      <header className="pointer-events-auto flex items-start justify-between gap-4 bg-gradient-to-b from-bg/80 via-bg/40 to-transparent p-4 pt-[max(1rem,env(safe-area-inset-top))] pb-8 sm:p-6 sm:pb-10">
        <div data-hud-title>
          <h1 className="font-display text-3xl leading-none tracking-tight sm:text-4xl">
            Orrery
          </h1>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-full bg-surface p-0.5 shadow-[var(--shadow-border)]">
              <button
                type="button"
                onMouseDown={keepFocus}
                onClick={() => setScaleMode("visual")}
                className={cn(
                  "h-9 rounded-full px-3 text-[0.65rem] font-medium tracking-[0.12em] uppercase transition-colors duration-150 sm:h-7 sm:px-2.5",
                  scaleMode === "visual" && !galaxyView
                    ? "bg-fg text-accent-fg"
                    : "text-muted hover:text-fg",
                )}
              >
                Orrery
              </button>
              <button
                type="button"
                onMouseDown={keepFocus}
                onClick={() => setScaleMode("true")}
                className={cn(
                  "h-9 rounded-full px-3 text-[0.65rem] font-medium tracking-[0.12em] uppercase transition-colors duration-150 sm:h-7 sm:px-2.5",
                  scaleMode === "true" && !galaxyView
                    ? "bg-fg text-accent-fg"
                    : "text-muted hover:text-fg",
                )}
              >
                True size
              </button>
            </div>
            <button
              type="button"
              onMouseDown={keepFocus}
              onClick={() => setGalaxyView(!galaxyView)}
              aria-pressed={galaxyView}
              className={cn(
                "inline-flex h-10 items-center gap-1.5 rounded-full px-3 text-[0.65rem] sm:h-8 sm:px-2.5 font-medium tracking-[0.12em] uppercase shadow-[var(--shadow-border)] transition-colors duration-150",
                galaxyView
                  ? "bg-fg text-accent-fg"
                  : "bg-surface text-muted hover:text-fg",
              )}
            >
              <Sparkles className="size-3" />
              Milky Way
            </button>
          </div>
          <p className="mt-1.5 text-xs text-muted">
            {galaxyView
              ? "The Sun sits in the Orion Arm, ~26,000 ly from the center"
              : selectedId && selectedId !== "sun"
                ? "Orbit slowed for a closer look · drag to look around"
                : scaleMode === "true"
                  ? "Sizes to scale · distances shrunk about 380× to fit"
                  : "Sizes, distances and speeds compressed · drag to orbit"}
          </p>
        </div>
        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Full screen, scene only"
            title="Full screen (F)"
            onClick={enterClean}
          >
            <Maximize />
          </Button>
          <Button
            type="button"
            variant={aboutOpen ? "subtle" : "ghost"}
            size="icon"
            aria-pressed={aboutOpen}
            aria-label="About this model"
            onClick={() => setAboutOpen(!aboutOpen)}
          >
            <Info />
          </Button>
        </div>
      </header>

      {/* The list names planets; in the galaxy view there are none to pick. */}
      {showWorldList && !galaxyView ? (
        <nav
          aria-label="Worlds"
          // Phone: one row of chips above the transport bar, scrolled sideways,
          // and out of the way while a panel is open. The old column sat on
          // top of the scene and took taps meant for planets. Wider screens
          // keep the column down the left edge.
          className={cn(
            "pointer-events-auto absolute inset-x-0 bottom-[7.5rem] flex-row gap-1.5 overflow-x-auto px-3 pb-1 [scrollbar-width:none] sm:inset-x-auto sm:top-24 sm:bottom-36 sm:left-0 sm:w-44 sm:flex-col sm:justify-center sm:gap-0.5 sm:overflow-visible sm:px-4 sm:pb-0",
            selected || aboutOpen ? "hidden lg:flex" : "flex",
          )}
        >
          {BODIES.map((body) => (
            <button
              key={body.id}
              type="button"
              onMouseDown={keepFocus}
              onClick={() => select(body.id === selectedId ? null : body.id)}
              className={cn(
                "flex h-10 shrink-0 items-center gap-2 rounded-full px-3.5 text-left text-xs shadow-[var(--shadow-border)] transition-colors duration-150 sm:h-9 sm:rounded-md sm:px-2 sm:text-sm sm:shadow-none",
                selectedId === body.id
                  ? "bg-fg text-accent-fg"
                  : "bg-surface/85 text-muted hover:bg-surface-2 hover:text-fg sm:bg-transparent",
              )}
            >
              <span
                className="size-1.5 shrink-0 rounded-full"
                style={{ background: body.color }}
                aria-hidden
              />
              {body.name}
            </button>
          ))}
        </nav>
      ) : null}

      {aboutOpen ? (
        <AboutPanel />
      ) : sgrASelected ? (
        <SgrAPanel />
      ) : selected && moonName ? (
        <MoonPanel key={moonName} parentId={selected.id} name={moonName} />
      ) : selected ? (
        <InfoPanel key={selected.id} bodyId={selected.id} />
      ) : null}

      {ready && hintVisible && !selectedId && !galaxyView ? (
        <p className="pointer-events-none absolute bottom-[11.25rem] left-1/2 -translate-x-1/2 text-center text-xs whitespace-nowrap text-muted [text-shadow:0_0_6px_var(--color-bg)] sm:bottom-36">
          Choose a world to approach
        </p>
      ) : null}
      {ready && galaxyView && !sgrASelected ? (
        <p className="pointer-events-none absolute bottom-32 left-1/2 -translate-x-1/2 rounded-full bg-surface/80 px-3 py-1.5 text-center text-xs whitespace-nowrap text-fg">
          Choose Sagittarius A* for details
        </p>
      ) : null}

      <footer className="pointer-events-auto absolute inset-x-0 bottom-0 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:p-5">
        <div data-hud-bar className="mx-auto flex max-w-3xl flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl bg-surface/90 p-3 shadow-[var(--shadow-border)] sm:flex-nowrap sm:gap-4 sm:rounded-3xl sm:p-3 sm:pl-4">
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="subtle"
              size="icon"
              aria-label={paused ? "Resume" : "Pause"}
              onClick={togglePause}
            >
              {paused ? (
                <Play className="ml-0.5" />
              ) : (
                <Pause />
              )}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="System view"
              onClick={() => select(null)}
            >
              <Locate />
            </Button>
            <YearReadout />
          </div>

          <div className="order-3 flex min-w-0 basis-full items-center gap-3 sm:order-none sm:basis-auto sm:flex-1">
            <span className="w-10 shrink-0 text-xs text-muted tabular-nums">
              {formatSpeed(speed)}
            </span>
            <Slider
              min={MIN_SPEED}
              max={MAX_SPEED}
              step={0.25}
              value={[speed]}
              onValueChange={(v) => setSpeed(v[0] ?? 1)}
              aria-label="Simulation speed"
            />
          </div>

          <div className="ml-auto flex items-center gap-1 sm:ml-0">
            <Button
              type="button"
              variant={muted ? "ghost" : "subtle"}
              size="icon-sm"
              aria-pressed={!muted}
              aria-label={muted ? "Unmute" : "Mute"}
              onClick={toggleMuted}
            >
              {muted ? <VolumeX /> : <Volume2 />}
            </Button>
            <Button
              type="button"
              variant={showWorldList ? "subtle" : "ghost"}
              size="icon-sm"
              aria-pressed={showWorldList}
              aria-label={showWorldList ? "Hide world list" : "Show world list"}
              onClick={() => setShowWorldList(!showWorldList)}
            >
              <List />
            </Button>
            <Button
              type="button"
              variant={showTrails ? "subtle" : "ghost"}
              size="icon-sm"
              aria-pressed={showTrails}
              aria-label={showTrails ? "Hide orbits" : "Show orbits"}
              onClick={() => setShowTrails(!showTrails)}
            >
              <Orbit />
            </Button>
            <Button
              type="button"
              variant={showLabels ? "subtle" : "ghost"}
              size="icon-sm"
              aria-pressed={showLabels}
              aria-label={showLabels ? "Hide labels" : "Show labels"}
              onClick={() => setShowLabels(!showLabels)}
            >
              {showLabels ? <Eye /> : <EyeOff />}
            </Button>
          </div>
        </div>
      </footer>
    </div>
  );
}

/**
 * The one control left in the clean view. It shows on entry and whenever the
 * pointer moves or the screen is touched, then fades, so a still frame holds
 * nothing but the scene. A phone has no Esc key, so it cannot go away for good.
 */
function CleanExit({ onExit }: { onExit: () => void }) {
  const [shown, setShown] = useState(true);
  useEffect(() => {
    let timer = window.setTimeout(() => setShown(false), 2500);
    const wake = () => {
      setShown(true);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setShown(false), 2500);
    };
    window.addEventListener("pointermove", wake);
    window.addEventListener("pointerdown", wake);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pointermove", wake);
      window.removeEventListener("pointerdown", wake);
    };
  }, []);
  return (
    <button
      type="button"
      onClick={onExit}
      aria-label="Leave full screen"
      className={cn(
        "absolute top-[max(0.75rem,env(safe-area-inset-top))] right-3 grid size-11 place-items-center rounded-full bg-surface/70 text-fg transition-opacity duration-500 focus-visible:opacity-100 sm:top-5 sm:right-5",
        shown ? "pointer-events-auto opacity-100" : "opacity-0",
      )}
    >
      <Minimize className="size-4" />
    </button>
  );
}

function YearReadout() {
  const ref = useRef<HTMLSpanElement>(null);

  // Drives one text node from the animation frame rather than calling
  // setState 20x/second, which re-rendered this component on a timer whether
  // or not the value had changed.
  useEffect(() => {
    let frame = 0;
    let shown = "";
    const tick = () => {
      frame = requestAnimationFrame(tick);
      const el = ref.current;
      if (!el) return;
      const myr = galaxyTimeRef.current;
      const label = useSolar.getState().galaxyView
        ? myr >= 1000
          ? `${(myr / 1000).toFixed(2)} Gyr`
          : `${myr.toFixed(2)} Myr`
        : `${(orbitTimeRef.current / EARTH.period).toFixed(2)} Earth yr`;
      if (label !== shown) {
        el.textContent = label;
        shown = label;
      }
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);

  return (
    <span
      ref={ref}
      className="min-w-16 text-xs text-muted tabular-nums sm:min-w-24"
      aria-label="Elapsed time"
    >
      0.00 yr
    </span>
  );
}

function formatSpeed(speed: number) {
  if (speed < 1) return `${speed.toFixed(2)}×`;
  if (Number.isInteger(speed)) return `${speed}×`;
  return `${speed.toFixed(1)}×`;
}

function InfoPanel({ bodyId }: { bodyId: BodyId }) {
  const body = BODIES.find((b) => b.id === bodyId);
  const select = useSolar((s) => s.select);
  if (!body) return null;

  return (
    <PanelShell
      kicker={<>{KIND_LABEL[body.kind]}</>}
      title={<>{body.name}</>}
      onClose={() => select(null)}
      closeLabel="Close panel"
      summary={<>{body.fact}</>}
    >
      <dl className="mt-4 grid grid-cols-2 gap-2 text-sm">
        {body.realDistanceAu === 0 ? null : (
          <Stat
            label="From the Sun"
            value={`${body.realDistanceAu} AU`}
            sub={`${Math.round(body.realDistanceAu * 149.6).toLocaleString("en-US")} million km`}
          />
        )}
        {body.realPeriodDays === 0 ? null : (
          <Stat
            label="Year"
            value={
              body.realPeriodDays > 400
                ? `${(body.realPeriodDays / 365.25).toFixed(1)} Earth years`
                : `${Math.round(body.realPeriodDays)} Earth days`
            }
          />
        )}
        <Stat label="Day" value={body.day} />
        <Stat
          label="Diameter"
          value={formatKm(body.realDiameterKm)}
          sub={vsEarth(body.realDiameterKm / EARTH.realDiameterKm, body.id, "wide")}
        />
        <Stat
          label="Mass"
          value={
            body.id === "earth"
              ? "5.97 × 10²⁴ kg"
              : `${formatTimes(body.massEarths)} Earths`
          }
        />
        <Stat
          label="Gravity"
          value={`${body.gravity} m/s²`}
          sub={vsEarth(body.gravity / EARTH.gravity, body.id, "strong")}
        />
        <Stat label="Temperature" value={body.temp} />
        {body.id === "sun" ? (
          <Stat label="Planets" value="8" />
        ) : (
          <Stat label="Moons" value={body.moons === 0 ? "None" : String(body.moons)} />
        )}
      </dl>
      {body.moons > 10 ? (
        <p className="mt-2 text-[0.65rem] text-subtle">
          Known moons as of {MOONS_AS_OF}. The count still grows.
        </p>
      ) : null}
    </PanelShell>
  );
}

function MoonPanel({ parentId, name }: { parentId: BodyId; name: string }) {
  const selectMoon = useSolar((s) => s.selectMoon);
  const parent = getBody(parentId);
  const moon = parent.satellites?.find((m) => m.name === name);
  if (!moon) return null;

  return (
    <PanelShell
      kicker={<>Moon of {parent.name}</>}
      title={<>{moon.name}</>}
      onClose={() => selectMoon(parentId, null)}
      closeLabel={`Back to ${parent.name}`}
      summary={<>{moon.fact}</>}
    >
      <dl className="mt-4 grid grid-cols-2 gap-2 text-sm">
        <Stat
          label="Diameter"
          value={formatKm(moon.realDiameterKm)}
          sub={vsEarth(moon.realDiameterKm / EARTH.realDiameterKm, "moon", "wide")}
        />
        <Stat
          label={`One lap of ${parent.name}`}
          value={`${moon.realPeriodDays} Earth days`}
        />
      </dl>
    </PanelShell>
  );
}

/** What is and is not to scale, and where the pictures come from. */
function AboutPanel() {
  const setAboutOpen = useSolar((s) => s.setAboutOpen);
  const today = new Date().toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });

  return (
    <PanelShell
      kicker={<>About this model</>}
      title={<>What is real here</>}
      onClose={() => setAboutOpen(false)}
      closeLabel="Close panel"
      startOpen
    >
      <dl className="mt-3 space-y-3 text-sm leading-relaxed">
        <AboutRow term="Positions">
          The planets start where they really are today, {today}. The shape
          and direction of each orbit are real too.
        </AboutRow>
        <AboutRow term="Speeds">
          Compressed. Mercury really laps the Sun 680 times for each lap of
          Neptune; here it is about 26, so the outer planets visibly move.
          The clock counts Earth’s laps, so it is only a true year for Earth.
        </AboutRow>
        <AboutRow term="Sizes and distances">
          Orrery mode shrinks the gaps and swells the planets so both fit on
          a screen. True size keeps the planets and the Sun in proportion and
          shrinks only the distances, about 380 times.
        </AboutRow>
        <AboutRow term="Surfaces">
          Earth, Mars, Jupiter, Mercury and the Moon use NASA photographs.
          The rest are painted in code.
        </AboutRow>
        <AboutRow term="Moons">
          Seven of the largest are shown. Counts are as of {MOONS_AS_OF}.
        </AboutRow>
      </dl>
      <p className="mt-4 text-[0.65rem] leading-relaxed text-subtle">
        Imagery: NASA, JPL, USGS, Johns Hopkins APL, Space Science Institute.
        NASA does not endorse this site.
      </p>
    </PanelShell>
  );
}

function AboutRow({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-[0.65rem] tracking-[0.12em] text-subtle uppercase">
        {term}
      </dt>
      <dd className="mt-0.5 text-muted">{children}</dd>
    </div>
  );
}

/** A ratio to Earth, with only as many digits as mean anything. */
function formatTimes(x: number) {
  if (x >= 1000) return Math.round(x).toLocaleString("en-US");
  if (x >= 10) return x.toFixed(0);
  if (x >= 1) return x.toFixed(1);
  return x.toFixed(x < 0.1 ? 3 : 2);
}

function vsEarth(ratio: number, id: string, word: "wide" | "strong") {
  if (id === "earth") return undefined;
  const tail = word === "wide" ? "as wide as Earth" : "Earth’s";
  return `${formatTimes(ratio)} × ${tail}`;
}

function SgrAPanel() {
  const selectSgrA = useSolar((s) => s.selectSgrA);

  return (
    <PanelShell
      kicker={<>Supermassive black hole</>}
      title={<>Sagittarius A*</>}
      onClose={() => selectSgrA(false)}
      closeLabel="Close panel"
      summary={<>The true center of the Milky Way. A black hole about four million times
        the Sun’s mass, wrapped in a dense nuclear star cluster. You would not
        see a yellow star — only the glow of stars and hot gas around an event
        horizon.</>}
    >
      <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
        <Stat label="Distance" value="26,000 ly" />
        <Stat label="Mass" value="4.3 million Suns" />
        <Stat label="Event horizon" value="~25 million km" />
        <Stat label="First imaged" value="2022" />
      </dl>
    </PanelShell>
  );
}

/**
 * The frame every panel shares. On a narrow screen it opens short (name, two
 * lines, a "More" button) so the thing it describes stays in view; the rest
 * is one tap away. On a desktop there is room, so it is always open in full.
 */
function PanelShell({
  kicker,
  title,
  onClose,
  closeLabel,
  summary,
  startOpen = false,
  children,
}: {
  kicker: ReactNode;
  title: ReactNode;
  onClose: () => void;
  closeLabel: string;
  summary?: ReactNode;
  startOpen?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(startOpen);
  return (
    <aside className={PANEL} data-panel data-open={open}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[0.65rem] font-medium tracking-[0.16em] text-muted uppercase">
            {kicker}
          </p>
          <h2 className="font-display text-3xl leading-tight tracking-tight">
            {title}
          </h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="size-11 rounded-md text-muted transition-colors duration-150 hover:bg-surface-2 hover:text-fg lg:size-9"
          aria-label={closeLabel}
        >
          ×
        </button>
      </div>
      {summary ? (
        <p
          className={cn(
            "mt-2 text-sm leading-relaxed text-muted lg:mt-3",
            open ? "" : "line-clamp-2 lg:line-clamp-none",
          )}
        >
          {summary}
        </p>
      ) : null}
      <div className={open ? "block" : "hidden lg:block"}>{children}</div>
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="mt-2 flex h-10 w-full items-center justify-center gap-1.5 rounded-xl bg-bg/50 text-xs tracking-[0.12em] text-muted uppercase transition-colors duration-150 hover:text-fg lg:hidden"
      >
        {open ? "Less" : "More facts"}
        <ChevronDown className={cn("size-3.5 transition-transform", open && "rotate-180")} />
      </button>
    </aside>
  );
}

function Stat({
  label,
  value,
  sub,
}: {
  label: string;
  value: string;
  /** A second, quieter line: the same fact in everyday terms. */
  sub?: string;
}) {
  return (
    <div className="rounded-xl bg-bg/50 px-3 py-2">
      <dt className="text-[0.65rem] tracking-[0.12em] text-subtle uppercase">
        {label}
      </dt>
      <dd className="mt-0.5 tabular-nums">{value}</dd>
      {sub ? <dd className="text-xs text-muted tabular-nums">{sub}</dd> : null}
    </div>
  );
}

/** Exact, with thousands separators: "4,879 km", not "5 k km". */
function formatKm(km: number) {
  return `${km.toLocaleString("en-US")} km`;
}

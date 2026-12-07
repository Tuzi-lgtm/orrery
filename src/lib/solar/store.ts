import { create } from "zustand";
import type { BodyId, ScaleMode } from "./bodies";

export interface SolarState {
  paused: boolean;
  speed: number;
  selectedId: BodyId | null;
  /** A moon of the selected planet whose panel is open, by name. */
  moonName: string | null;
  aboutOpen: boolean;
  focusGen: number;
  showTrails: boolean;
  showLabels: boolean;
  showWorldList: boolean;
  hintVisible: boolean;
  scaleMode: ScaleMode;
  muted: boolean;
  galaxyView: boolean;
  sgrASelected: boolean;
  /** Nothing on screen but the scene: no HUD, no labels, no orbit lines. */
  clean: boolean;
  togglePause: () => void;
  setPaused: (value: boolean) => void;
  setSpeed: (value: number) => void;
  select: (id: BodyId | null) => void;
  selectMoon: (parent: BodyId, name: string | null) => void;
  setAboutOpen: (value: boolean) => void;
  setShowTrails: (value: boolean) => void;
  setShowLabels: (value: boolean) => void;
  setShowWorldList: (value: boolean) => void;
  setScaleMode: (value: ScaleMode) => void;
  setMuted: (value: boolean) => void;
  toggleMuted: () => void;
  setGalaxyView: (value: boolean) => void;
  selectSgrA: (value: boolean) => void;
  dismissHint: () => void;
  setClean: (value: boolean) => void;
}

export const useSolar = create<SolarState>((set) => ({
  paused: false,
  speed: 1,
  selectedId: null,
  focusGen: 0,
  showTrails: true,
  showLabels: true,
  showWorldList: true,
  hintVisible: true,
  scaleMode: "visual",
  muted: true,
  galaxyView: false,
  sgrASelected: false,
  clean: false,
  moonName: null,
  aboutOpen: false,
  togglePause: () => set((s) => ({ paused: !s.paused })),
  setPaused: (paused) => set({ paused }),
  setSpeed: (speed) => set({ speed }),
  // Opens a moon's panel. The camera stays on the parent planet: the moons
  // are a few pixels across and whip round in seconds, so flying to one
  // would be a chase, not a look.
  selectMoon: (parent, moonName) =>
    set((s) => ({
      moonName,
      aboutOpen: false,
      hintVisible: false,
      ...(s.selectedId === parent
        ? {}
        : {
            selectedId: parent,
            galaxyView: false,
            sgrASelected: false,
            focusGen: s.focusGen + 1,
          }),
    })),
  setAboutOpen: (aboutOpen) => set({ aboutOpen }),
  select: (selectedId) =>
    set((s) => ({
      selectedId,
      moonName: null,
      aboutOpen: false,
      galaxyView: false,
      sgrASelected: false,
      focusGen: s.focusGen + 1,
      hintVisible: false,
    })),
  setShowTrails: (showTrails) => set({ showTrails }),
  setShowLabels: (showLabels) => set({ showLabels }),
  setShowWorldList: (showWorldList) => set({ showWorldList }),
  setScaleMode: (scaleMode) =>
    set((s) => ({
      scaleMode,
      moonName: null,
      galaxyView: false,
      sgrASelected: false,
      selectedId: null,
      focusGen: s.focusGen + 1,
    })),
  setMuted: (muted) => set({ muted }),
  toggleMuted: () => set((s) => ({ muted: !s.muted })),
  setGalaxyView: (galaxyView) =>
    set((s) => ({
      galaxyView,
      moonName: null,
      sgrASelected: false,
      selectedId: galaxyView ? null : s.selectedId,
      focusGen: s.focusGen + 1,
      hintVisible: false,
    })),
  selectSgrA: (sgrASelected) =>
    set((s) => ({
      sgrASelected,
      moonName: null,
      selectedId: null,
      galaxyView: true,
      focusGen: s.focusGen + 1,
      hintVisible: false,
    })),
  dismissHint: () => set({ hintVisible: false }),
  setClean: (clean) => set({ clean, aboutOpen: false, hintVisible: false }),
}));

/**
 * The part of the window an open panel leaves clear, in CSS pixels, or null
 * when no panel is open. The HUD measures it; the camera frames the subject
 * into it. A plain ref, not state: it changes with layout, and nothing needs
 * to re-render when it does.
 */
export const clearAreaRef: {
  current: { x: number; y: number; w: number; h: number } | null;
} = { current: null };

export const simTimeRef = { current: 0 };
/**
 * Time that drives orbital position only. It runs with `simTimeRef` until a
 * planet is selected, then slows so the close-up is not a planet being whipped
 * round the Sun every few seconds. Spin, moons and the Sun's surface stay on
 * `simTimeRef`.
 */
export const orbitTimeRef = { current: 0 };
export const galaxyTimeRef = { current: 0 };
/** Simulated Myr per real second at 1× while in galaxy view. */
export const GALAXY_MYR_PER_SEC = 1;

export const bodyWorldPos = new Map<
  BodyId,
  { x: number; y: number; z: number }
>();
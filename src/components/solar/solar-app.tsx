import { useEffect, useState, type ComponentType } from "react";
import { Hud } from "./hud";

export function SolarApp() {
  const [Scene, setScene] = useState<ComponentType | null>(null);

  useEffect(() => {
    let live = true;
    void import("./scene").then((mod) => {
      if (live) setScene(() => mod.Scene);
    });
    return () => {
      live = false;
    };
  }, []);

  return (
    <main className="relative h-dvh overflow-hidden bg-bg text-fg">
      {/* Keyed so the wrapper remounts, and the fade runs, when the scene
          arrives. Without it the solar system cut in from black. */}
      <div key={Scene ? "scene" : "loading"} className="absolute inset-0 scene-fade">
        {Scene ? (
          <Scene />
        ) : (
          <div className="grid h-full place-items-center">
            <p className="font-display text-2xl text-muted">Aligning the spheres</p>
          </div>
        )}
      </div>
      <Hud ready={Scene !== null} />
    </main>
  );
}

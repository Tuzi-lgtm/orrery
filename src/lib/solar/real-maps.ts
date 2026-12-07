import { SRGBColorSpace, TextureLoader, type Texture } from "three";

/**
 * Bodies with a photographic map in `public/textures` (sources and licences
 * are in `public/textures/SOURCES.md`). Everything else is painted in code.
 * The painted map still loads first for these, so a body has a surface while
 * the photograph is on the wire.
 */
const REAL_MAPS: Record<string, string> = {
  mercury: "/textures/mercury.jpg",
  earth: "/textures/earth.jpg",
  mars: "/textures/mars.jpg",
  jupiter: "/textures/jupiter.jpg",
  Moon: "/textures/moon.jpg",
};

export function hasRealMap(id: string) {
  return id in REAL_MAPS;
}

export function loadRealMap(id: string): Promise<Texture> | null {
  const url = REAL_MAPS[id];
  if (!url) return null;
  return new TextureLoader().loadAsync(url).then((tex) => {
    tex.colorSpace = SRGBColorSpace;
    tex.anisotropy = 8;
    return tex;
  });
}

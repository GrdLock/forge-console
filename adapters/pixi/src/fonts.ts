/**
 * The built-in font set (session 13d). Every font is a file in the library's `fonts/` folder,
 * so the PC and the device draw the same letters and nothing is downloaded: DejaVu (the faces the
 * OS image installs, copied from its build) and Forge's own Stencil and Pixel, drawn for Forge
 * (`scripts/make-fonts.ts`). A package can't bring a font. `rounded` is today's look, the system
 * font, and needs no file.
 */
import type { FontName, Style2d } from "@forge/game-lib";

interface Face {
  readonly file: string;
  /** A CSS weight or range; a single file serves every weight when it is a range. */
  readonly weight: string;
}

interface FontFiles {
  readonly family: string;
  readonly faces: readonly Face[];
  /** The font that draws any letter this one lacks. */
  readonly fallback?: Exclude<FontName, "rounded">;
}

const regularBold = (name: string): Face[] => [
  { file: `${name}.ttf`, weight: "400" },
  { file: `${name}-Bold.ttf`, weight: "700" },
];
const one = (file: string): Face[] => [{ file, weight: "1 1000" }];

export const FONT_FILES: Readonly<Record<Exclude<FontName, "rounded">, FontFiles>> = {
  plain: { family: "Forge Plain", faces: regularBold("DejaVuSans") },
  serif: { family: "Forge Serif", faces: regularBold("DejaVuSerif") },
  mono: { family: "Forge Mono", faces: regularBold("DejaVuSansMono") },
  condensed: { family: "Forge Condensed", faces: regularBold("DejaVuSansCondensed") },
  stencil: { family: "Forge Stencil", faces: one("ForgeStencil.ttf"), fallback: "condensed" },
  typewriter: { family: "Forge Typewriter", faces: regularBold("DejaVuSansMono") },
  pixel: { family: "Forge Pixel", faces: one("ForgePixel.ttf"), fallback: "mono" },
  display: {
    family: "Forge Display",
    faces: one("DejaVuSerifCondensed-Bold.ttf"),
    fallback: "serif",
  },
};

const GENERIC: Readonly<Record<Exclude<FontName, "rounded">, string>> = {
  plain: "sans-serif",
  serif: "serif",
  mono: "monospace",
  condensed: "sans-serif",
  stencil: "sans-serif",
  typewriter: "monospace",
  pixel: "monospace",
  display: "serif",
};

/** Each font as a CSS family list: its own file, the font that fills its gaps, a generic name. */
export const FONT_FAMILIES: Readonly<Record<FontName, string>> = {
  rounded: "system-ui, 'Segoe UI', sans-serif",
  ...(Object.fromEntries(
    Object.entries(FONT_FILES).map(([name, f]) => [
      name,
      [
        `'${f.family}'`,
        ...(f.fallback ? [`'${FONT_FILES[f.fallback].family}'`] : []),
        GENERIC[name as keyof typeof GENERIC],
      ].join(", "),
    ]),
  ) as Record<Exclude<FontName, "rounded">, string>),
};

/** The fonts a style file uses, with the ones that fill their gaps. */
export function fontsOf(style: Style2d | null): Exclude<FontName, "rounded">[] {
  const out = new Set<Exclude<FontName, "rounded">>();
  for (const role of Object.values(style?.text ?? {})) {
    const font = role?.font;
    if (!font || font === "rounded") continue;
    out.add(font);
    const fallback = FONT_FILES[font].fallback;
    if (fallback) out.add(fallback);
  }
  return [...out];
}

/** A font face as the page's FontFace gives it (the adapter is built without DOM types). */
export interface FontFaceLike {
  readonly family: string;
  load(): Promise<unknown>;
}

/** What loading needs from the page: the FontFace constructor and the document's font set. */
export interface FontHost {
  readonly create: (family: string, source: string, weight: string) => FontFaceLike;
  readonly add: (face: FontFaceLike) => void;
}

function browserHost(): FontHost {
  const page = globalThis as unknown as {
    FontFace: new (family: string, source: string, d: { weight: string }) => FontFaceLike;
    document: { fonts: { add(face: FontFaceLike): void } };
  };
  return {
    create: (family, source, weight) => new page.FontFace(family, source, { weight }),
    add: (face) => page.document.fonts.add(face),
  };
}

/**
 * Loads the fonts a style uses from the library before any text is drawn (a text measured before
 * its font is there keeps the wrong size). Returns a problem line for each file that failed; the
 * text then draws in the fallback.
 */
export async function loadFonts(
  names: readonly Exclude<FontName, "rounded">[],
  libraryUrl: string,
  host: FontHost = browserHost(),
): Promise<string[]> {
  const jobs = names.flatMap((name) =>
    FONT_FILES[name].faces.map(async (face) => {
      const f = host.create(
        FONT_FILES[name].family,
        `url(${libraryUrl}/fonts/${face.file})`,
        face.weight,
      );
      try {
        await f.load();
        host.add(f);
        return null;
      } catch {
        return `the font ${face.file} did not load`;
      }
    }),
  );
  return (await Promise.all(jobs)).filter((p): p is string => p !== null);
}

/**
 * The device's one window. On the handheld it fills the screen with no frame and can't be closed,
 * moved or resized (the `cage` compositor shows nothing else anyway). `FORGE_WINDOWED=1` gives an
 * ordinary 1280x720 window instead, to try the packaged app on a PC.
 */
export const SCREEN = { width: 1280, height: 720 } as const;

export function deviceWindowOptions(windowed: boolean) {
  const common = {
    ...SCREEN,
    backgroundColor: "#000000",
    title: "Forge",
    autoHideMenuBar: true,
  } as const;
  return windowed
    ? ({ ...common, useContentSize: true, resizable: false } as const)
    : ({
        ...common,
        fullscreen: true,
        kiosk: true,
        frame: false,
        resizable: false,
        movable: false,
        minimizable: false,
        closable: false,
      } as const);
}

/** Whether to run in a window: only when asked for by name. */
export function isWindowed(env: Readonly<Record<string, string | undefined>>): boolean {
  return env.FORGE_WINDOWED === "1";
}

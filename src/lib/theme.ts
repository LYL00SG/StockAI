export type ThemePref = "light" | "dark" | "system";

export const THEME_KEY = "stockai-theme";
export const THEME_EVENT = "stockai-theme-change";

/**
 * Runs in <head> before first paint so a dark-theme visitor never sees a white flash.
 * Must stay a self-contained string: it executes before React and any bundle.
 */
export const NO_FLASH_SCRIPT = `(function(){try{var p=localStorage.getItem("${THEME_KEY}");var d=p==="dark"||((p===null||p==="system")&&window.matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.classList.toggle("dark",d)}catch(e){}})()`;

export function readThemePref(): ThemePref {
  try {
    const v = localStorage.getItem(THEME_KEY);
    return v === "light" || v === "dark" || v === "system" ? v : "system";
  } catch {
    return "system";
  }
}

/** Puts the `dark` class on <html> to match the preference (and the OS setting for "system"). */
export function applyTheme(pref: ThemePref): void {
  const dark = pref === "dark" || (pref === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
}

export function saveThemePref(pref: ThemePref): void {
  try {
    localStorage.setItem(THEME_KEY, pref);
  } catch {
    // Private mode or blocked storage: the choice still applies for this page view.
  }
  applyTheme(pref);
  window.dispatchEvent(new Event(THEME_EVENT));
}

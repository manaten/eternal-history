import {
  getSettings,
  getThemeFromLocalStorage,
  saveThemeToLocalStorage,
} from ".";
import { ThemeColor } from "./types";

/**
 * Apply theme by setting data-theme attribute on document root
 */
export const applyTheme = (theme: ThemeColor): void => {
  document.documentElement.setAttribute("data-theme", theme);
};

/**
 * Initialize theme on page load
 * - First, apply the theme cached in localStorage (synchronous, no flicker)
 * - Then load the authoritative theme from chrome.storage.sync. If it differs
 *   (e.g. changed on another synced device), apply it and refresh the cache.
 */
export const initializeTheme = (): void => {
  const cachedTheme = getThemeFromLocalStorage();
  if (cachedTheme) {
    applyTheme(cachedTheme);
  }

  getSettings()
    .then((settings) => {
      if (settings.theme === cachedTheme) return;
      applyTheme(settings.theme);
      saveThemeToLocalStorage(settings.theme);
    })
    .catch((e) => console.error("Failed to load theme from settings:", e));
};

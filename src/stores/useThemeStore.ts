import { create } from "zustand";

export type ThemeMode = "light" | "dark";

const STORAGE_KEY = "cloudlite_theme_mode";

function readInitialTheme(): ThemeMode {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw === "dark" || raw === "light") {
      return raw;
    }
  } catch {
    // ignore storage errors
  }
  return "light";
}

function applyThemeToDom(mode: ThemeMode): void {
  const root = document.documentElement;
  root.setAttribute("data-theme", mode);
  root.style.colorScheme = mode;
}

const initialMode = readInitialTheme();
applyThemeToDom(initialMode);

interface ThemeStore {
  mode: ThemeMode;
  setMode: (mode: ThemeMode) => void;
  toggleMode: () => void;
}

export const useThemeStore = create<ThemeStore>((set, get) => ({
  mode: initialMode,
  setMode: (mode) => {
    applyThemeToDom(mode);
    try {
      window.localStorage.setItem(STORAGE_KEY, mode);
    } catch {
      // ignore
    }
    set({ mode });
  },
  toggleMode: () => {
    const next: ThemeMode = get().mode === "light" ? "dark" : "light";
    get().setMode(next);
  },
}));

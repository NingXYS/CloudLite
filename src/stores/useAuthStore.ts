import { create } from "zustand";
import { api, events } from "../api/tauri";
import type { UserProfile } from "../types";

interface AuthStore {
  initialized: boolean;
  authenticated: boolean;
  user: UserProfile | null;
  init: () => Promise<void>;
  setAuthenticated: (user: UserProfile | null) => void;
  logout: () => Promise<void>;
}

export const useAuthStore = create<AuthStore>((set) => ({
  initialized: false,
  authenticated: false,
  user: null,

  init: async () => {
    try {
      const state = await api.authRestore();
      set({
        initialized: true,
        authenticated: state.authenticated,
        user: state.user,
      });
    } catch {
      set({ initialized: true, authenticated: false, user: null });
    }

    events.onAuthStateChanged((auth) => {
      set({
        authenticated: auth.authenticated,
        user: auth.user,
      });
    });
  },

  setAuthenticated: (user) => set({ authenticated: !!user, user }),

  logout: async () => {
    await api.authLogout();
    set({ authenticated: false, user: null });
  },
}));

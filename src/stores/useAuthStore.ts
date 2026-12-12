import { create } from "zustand";
import { api, events } from "../api/tauri";
import type { UserProfile } from "../types";

interface AuthStore {
  initialized: boolean;
  authenticated: boolean;
  user: UserProfile | null;
  init: () => Promise<() => void>;
  setAuthenticated: (user: UserProfile | null) => void;
  logout: () => Promise<void>;
}

let authInitGen = 0;
let activeAuthUnlisten: (() => void) | null = null;

function disposeAuthListener() {
  if (activeAuthUnlisten) {
    activeAuthUnlisten();
    activeAuthUnlisten = null;
  }
}

export const useAuthStore = create<AuthStore>((set) => ({
  initialized: false,
  authenticated: false,
  user: null,

  init: async () => {
    const myGen = ++authInitGen;
    disposeAuthListener();

    try {
      const state = await api.authRestore();
      if (myGen !== authInitGen) return () => {};
      set({
        initialized: true,
        authenticated: state.authenticated,
        user: state.user,
      });
    } catch {
      if (myGen !== authInitGen) return () => {};
      set({ initialized: true, authenticated: false, user: null });
    }

    if (myGen !== authInitGen) return () => {};

    const unlisten = await events.onAuthStateChanged((auth) => {
      set({
        authenticated: auth.authenticated,
        user: auth.user,
      });
    });

    if (myGen !== authInitGen) {
      unlisten();
      return () => {};
    }

    activeAuthUnlisten = unlisten;
    return () => {
      if (myGen === authInitGen) {
        authInitGen++;
        disposeAuthListener();
      }
    };
  },

  setAuthenticated: (user) => set({ authenticated: !!user, user }),

  logout: async () => {
    try {
      await api.authLogout();
    } finally {
      set({ authenticated: false, user: null });
    }
  },
}));

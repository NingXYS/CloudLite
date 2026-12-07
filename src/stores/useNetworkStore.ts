import { create } from "zustand";
import { useLibraryStore } from "./useLibraryStore";

interface NetworkStore {
  isOnline: boolean;
  reconnectTick: number;
  statusBanner: "offline" | "reconnected" | null;
  bumpReconnectTick: () => void;
  initNetworkListeners: () => () => void;
}

let reconnectedTimer: ReturnType<typeof setTimeout> | null = null;

export const useNetworkStore = create<NetworkStore>((set, get) => ({
  isOnline: typeof navigator !== "undefined" ? navigator.onLine : true,
  reconnectTick: 0,
  statusBanner: null,

  bumpReconnectTick: () => set((s) => ({ reconnectTick: s.reconnectTick + 1 })),

  initNetworkListeners: () => {
    const onOffline = () => {
      if (reconnectedTimer) {
        clearTimeout(reconnectedTimer);
        reconnectedTimer = null;
      }
      set({ isOnline: false, statusBanner: "offline" });
    };

    const onOnline = () => {
      if (reconnectedTimer) {
        clearTimeout(reconnectedTimer);
      }
      set((s) => ({
        isOnline: true,
        reconnectTick: s.reconnectTick + 1,
        statusBanner: "reconnected",
      }));
      reconnectedTimer = setTimeout(() => {
        if (get().statusBanner === "reconnected") {
          set({ statusBanner: null });
        }
      }, 3000);
      void useLibraryStore.getState().recoverAfterReconnect();
    };

    window.addEventListener("offline", onOffline);
    window.addEventListener("online", onOnline);

    return () => {
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("online", onOnline);
      if (reconnectedTimer) {
        clearTimeout(reconnectedTimer);
        reconnectedTimer = null;
      }
    };
  },
}));

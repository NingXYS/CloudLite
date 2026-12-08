import { create } from "zustand";
import { api, events } from "../api/tauri";
import type { NoticePayload, PlayerSnapshot, ProgressPayload } from "../types";
import { useLibraryStore } from "./useLibraryStore";

interface PlayerStore {
  snapshot: PlayerSnapshot;
  progress: ProgressPayload;
  notice: NoticePayload | null;
  queueOpen: boolean;
  detailOpen: boolean;
  init: () => Promise<void>;
  setQueueOpen: (open: boolean) => void;
  setDetailOpen: (open: boolean) => void;
  pushNotice: (kind: string, message: string) => void;
  clearNotice: () => void;
}

const initialSnapshot: PlayerSnapshot = {
  status: "idle",
  current_track: null,
  current_index: null,
  queue: [],
  preferred_quality: "lossless",
  actual_quality: null,
  play_mode: "sequence",
  volume: 80,
  position_secs: 0,
  duration_secs: 0,
  buffering: false,
};

const initialProgress: ProgressPayload = {
  position_secs: 0,
  duration_secs: 0,
  buffering: false,
};

export const usePlayerStore = create<PlayerStore>((set, get) => ({
  snapshot: initialSnapshot,
  progress: initialProgress,
  notice: null,
  queueOpen: false,
  detailOpen: false,

  init: async () => {
    try {
      const snap = await api.getPlayerState();
      set({
        snapshot: {
          ...snap,
          queue: snap.queue ?? [],
        },
        progress: {
          position_secs: snap.position_secs,
          duration_secs: snap.duration_secs,
          buffering: snap.buffering,
        },
      });
    } catch {
      // ignore on startup
    }

    events.onPlayerStateChanged((incoming) => {
      set((s) => ({
        snapshot: {
          ...incoming,
          queue: incoming.queue ?? s.snapshot.queue,
        },
        progress: {
          position_secs: incoming.position_secs,
          duration_secs: incoming.duration_secs,
          buffering: incoming.buffering,
        },
      }));
    });

    events.onPlayerProgress((prog) => {
      set({ progress: prog });
    });

    events.onPlayerNotice((notice) => {
      get().pushNotice(notice.kind, notice.message);
    });
  },

  setQueueOpen: (open) => {
    if (open) {
      useLibraryStore.getState().closeCommentDrawer();
    }
    set({ queueOpen: open });
  },
  setDetailOpen: (open) => set({ detailOpen: open }),
  pushNotice: (kind, message) => {
    const notice = { kind, message };
    set({ notice });
    setTimeout(() => {
      set((s) => (s.notice === notice ? { notice: null } : s));
    }, 3500);
  },
  clearNotice: () => set({ notice: null }),
}));

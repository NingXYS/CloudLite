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
  init: () => Promise<() => void>;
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

let playerInitGen = 0;
let activePlayerUnlistens: Array<() => void> = [];
let noticeTimer: ReturnType<typeof setTimeout> | null = null;

function disposePlayerListeners() {
  for (const unlisten of activePlayerUnlistens) {
    unlisten();
  }
  activePlayerUnlistens = [];
}

export const usePlayerStore = create<PlayerStore>((set, get) => ({
  snapshot: initialSnapshot,
  progress: initialProgress,
  notice: null,
  queueOpen: false,
  detailOpen: false,

  init: async () => {
    const myGen = ++playerInitGen;
    disposePlayerListeners();

    try {
      const snap = await api.getPlayerState();
      if (myGen !== playerInitGen) return () => {};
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

    if (myGen !== playerInitGen) return () => {};

    const unlistens = await Promise.all([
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
      }),
      events.onPlayerProgress((prog) => {
        set({ progress: prog });
      }),
      events.onPlayerNotice((notice) => {
        get().pushNotice(notice.kind, notice.message);
      }),
    ]);

    if (myGen !== playerInitGen) {
      for (const unlisten of unlistens) unlisten();
      return () => {};
    }

    activePlayerUnlistens = unlistens;
    return () => {
      if (myGen === playerInitGen) {
        playerInitGen++;
        disposePlayerListeners();
      }
    };
  },

  setQueueOpen: (open) => {
    if (open) {
      useLibraryStore.getState().closeCommentDrawer();
    }
    set({ queueOpen: open });
  },
  setDetailOpen: (open) => set({ detailOpen: open }),
  pushNotice: (kind, message) => {
    if (noticeTimer !== null) {
      clearTimeout(noticeTimer);
      noticeTimer = null;
    }
    const notice = { kind, message };
    set({ notice });
    noticeTimer = setTimeout(() => {
      noticeTimer = null;
      set((s) => (s.notice === notice ? { notice: null } : s));
    }, 3500);
  },
  clearNotice: () => {
    if (noticeTimer !== null) {
      clearTimeout(noticeTimer);
      noticeTimer = null;
    }
    set({ notice: null });
  },
}));

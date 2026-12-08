import { memo, useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpToLine,
  Check,
  FolderPlus,
  GripVertical,
  Heart,
  ListChecks,
  ListPlus,
  Loader2,
  MessageSquare,
  Play,
  Plus,
  RotateCcw,
  Trash2,
} from "lucide-react";
import { api } from "../api/tauri";
import { useAuthStore } from "../stores/useAuthStore";
import { useLibraryStore } from "../stores/useLibraryStore";
import { usePlayerStore } from "../stores/usePlayerStore";
import type { Track } from "../types";
import { formatError } from "../utils/error";
import { CoverImage } from "./CoverImage";
import { EqualizerBars } from "./EqualizerBars";
import { TrackContextMenu, type TrackContextMenuState } from "./TrackContextMenu";
import { TrackMetaLinks } from "./TrackMetaLinks";

const ROW_HEIGHT = 56;
const OVERSCAN = 8;

function formatDuration(ms: number): string {
  const totalSecs = Math.floor(ms / 1000);
  const m = Math.floor(totalSecs / 60);
  const s = totalSecs % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

interface TrackRowProps {
  track: Track;
  idx: number;
  totalCount: number;
  isCurrent: boolean;
  isPlaying: boolean;
  isLiked: boolean;
  canEdit: boolean;
  manageMode: boolean;
  selected: boolean;
  isDragOver: boolean;
  onPlay: (track: Track, idx: number) => void;
  onToggleLike: (id: number) => void;
  onCollect: (track: Track) => void;
  onComment: (track: Track) => void;
  onRemoveSingle: (track: Track) => void;
  onContextMenu: (e: React.MouseEvent, track: Track, idx: number) => void;
  onToggleSelect: (id: number) => void;
  onMoveToTop: (idx: number) => void;
  onMoveStep: (idx: number, delta: -1 | 1) => void;
  onDragStart: (idx: number) => void;
  onDragOverRow: (e: React.DragEvent, idx: number) => void;
  onDropRow: (idx: number) => void;
  onDragEnd: () => void;
}

const TrackRow = memo(function TrackRow({
  track,
  idx,
  totalCount,
  isCurrent,
  isPlaying,
  isLiked,
  canEdit,
  manageMode,
  selected,
  isDragOver,
  onPlay,
  onToggleLike,
  onCollect,
  onComment,
  onRemoveSingle,
  onContextMenu,
  onToggleSelect,
  onMoveToTop,
  onMoveStep,
  onDragStart,
  onDragOverRow,
  onDropRow,
  onDragEnd,
}: TrackRowProps) {
  return (
    <div
      style={{ height: ROW_HEIGHT }}
      draggable={manageMode}
      onDragStart={() => manageMode && onDragStart(idx)}
      onDragOver={(e) => manageMode && onDragOverRow(e, idx)}
      onDrop={() => manageMode && onDropRow(idx)}
      onDragEnd={onDragEnd}
      onDoubleClick={() => {
        if (manageMode) {
          onToggleSelect(track.id);
        } else {
          onPlay(track, idx);
        }
      }}
      onContextMenu={(e) => {
        if (!manageMode) onContextMenu(e, track, idx);
      }}
      className={`group relative flex select-none items-center justify-between rounded-xl px-3 transition-colors ${
        isDragOver ? "border-t-2 border-[#2563EB]" : ""
      } ${
        selected
          ? "bg-blue-50/70"
          : isCurrent
          ? "bg-blue-50/80"
          : "hover:bg-[#F3F4F6]/80"
      } ${!track.available ? "opacity-45" : ""}`}
    >
      <div className="flex min-w-0 flex-1 items-center gap-3">
        {manageMode ? (
          <div className="flex shrink-0 items-center gap-1.5">
            <input
              type="checkbox"
              checked={selected}
              onChange={() => onToggleSelect(track.id)}
              className="h-3.5 w-3.5 cursor-pointer rounded border-zinc-300 text-[#2563EB]"
            />
            <span
              title="拖拽调整排序"
              className="cursor-grab text-zinc-400 hover:text-zinc-600 active:cursor-grabbing"
            >
              <GripVertical className="h-4 w-4" />
            </span>
          </div>
        ) : (
          <span className="font-mono-num flex w-7 shrink-0 items-center justify-end text-xs text-zinc-400">
            {isCurrent ? <EqualizerBars playing={isPlaying} /> : idx + 1}
          </span>
        )}

        <CoverImage
          src={track.cover_url}
          size={80}
          alt={track.name}
          deferMs={idx < 24 ? 0 : 45}
          className="h-9 w-9 shrink-0 rounded-lg object-cover"
          placeholderClassName="h-9 w-9 shrink-0 rounded-lg"
        />

        <div className="min-w-0 flex-1">
          <div
            className={`truncate text-[13px] font-medium ${
              isCurrent ? "text-[#2563EB]" : "text-[#18181B]"
            }`}
          >
            {track.name}
          </div>
          <TrackMetaLinks track={track} disabled={manageMode} />
        </div>
      </div>

      {manageMode ? (
        <div className="ml-4 flex shrink-0 items-center gap-1">
          <button
            type="button"
            disabled={idx === 0}
            onClick={() => onMoveToTop(idx)}
            title="置顶"
            className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-200/70 hover:text-[#18181B] disabled:opacity-30"
          >
            <ArrowUpToLine className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={idx === 0}
            onClick={() => onMoveStep(idx, -1)}
            title="上移"
            className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-200/70 hover:text-[#18181B] disabled:opacity-30"
          >
            <ArrowUp className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={idx >= totalCount - 1}
            onClick={() => onMoveStep(idx, 1)}
            title="下移"
            className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-200/70 hover:text-[#18181B] disabled:opacity-30"
          >
            <ArrowDown className="h-3.5 w-3.5" />
          </button>
          <span className="font-mono-num ml-1 w-12 text-right text-xs text-zinc-400">
            {formatDuration(track.duration_ms)}
          </span>
        </div>
      ) : (
        <div className="ml-4 flex shrink-0 items-center gap-2">
          <button
            onClick={() => onToggleLike(track.id)}
            title={isLiked ? "取消喜欢" : "喜欢"}
            className={`rounded-lg p-1.5 transition active:scale-90 ${
              isLiked
                ? "text-[#E02D3E] hover:bg-[#FFF1F2]"
                : "opacity-0 text-zinc-400 hover:bg-zinc-200/70 hover:text-[#E02D3E] group-hover:opacity-100 focus-visible:opacity-100"
            }`}
          >
            <Heart className={`h-3.5 w-3.5 ${isLiked ? "fill-current" : ""}`} />
          </button>
          <div className="hidden items-center gap-1 group-hover:flex">
            <button
              onClick={() => onPlay(track, idx)}
              title="播放"
              className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-200/70 hover:text-[#18181B]"
            >
              <Play className="h-3.5 w-3.5 fill-current" />
            </button>
            <button
              onClick={() => void api.enqueueNext(track)}
              title="下一首播放"
              className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-200/70 hover:text-[#18181B]"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
            <button
              onClick={() => void api.enqueueTail(track)}
              title="加入播放队列"
              className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-200/70 hover:text-[#18181B]"
            >
              <ListPlus className="h-3.5 w-3.5" />
            </button>
            <button
              onClick={() => onCollect(track)}
              title="收藏到歌单"
              className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-200/70 hover:text-[#2563EB]"
            >
              <FolderPlus className="h-3.5 w-3.5" />
            </button>
            <button
              onClick={() => onComment(track)}
              title="查看评论"
              className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-200/70 hover:text-[#2563EB]"
            >
              <MessageSquare className="h-3.5 w-3.5" />
            </button>
            {canEdit && (
              <button
                onClick={() => onRemoveSingle(track)}
                title="从歌单移除"
                className="rounded-lg p-1.5 text-zinc-500 hover:bg-red-50 hover:text-[#E02D3E]"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <span className="font-mono-num w-12 text-right text-xs text-zinc-400">
            {formatDuration(track.duration_ms)}
          </span>
        </div>
      )}
    </div>
  );
});

export function TrackList() {
  const user = useAuthStore((s) => s.user);
  const playlists = useLibraryStore((s) => s.playlists);
  const currentDetail = useLibraryStore((s) => s.currentDetail);
  const selectedPlaylistId = useLibraryStore((s) => s.selectedPlaylistId);
  const selectPlaylist = useLibraryStore((s) => s.selectPlaylist);
  const subscribePlaylist = useLibraryStore((s) => s.subscribePlaylist);
  const loadingTracks = useLibraryStore((s) => s.loadingTracks);
  const error = useLibraryStore((s) => s.error);
  const likedIds = useLibraryStore((s) => s.likedIds);
  const toggleLike = useLibraryStore((s) => s.toggleLike);
  const openCollectModal = useLibraryStore((s) => s.openCollectModal);
  const openCommentDrawer = useLibraryStore((s) => s.openCommentDrawer);
  const removeTracksFromPlaylist = useLibraryStore((s) => s.removeTracksFromPlaylist);
  const reorderPlaylistTracks = useLibraryStore((s) => s.reorderPlaylistTracks);
  const currentTrackId = usePlayerStore((s) => s.snapshot.current_track?.id ?? null);
  const isPlaying = usePlayerStore((s) => s.snapshot.status === "playing");
  const pushNotice = usePlayerStore((s) => s.pushNotice);

  const tracks = currentDetail?.tracks ?? [];
  const summary = currentDetail?.summary;
  const isOwnPlaylist = Boolean(
    summary &&
      (summary.creator_id != null && user?.uid != null
        ? summary.creator_id === user.uid
        : playlists.some((p) => p.id === summary.id && !p.subscribed))
  );
  const isSubscribed = Boolean(
    summary &&
      (playlists.some((p) => p.id === summary.id && p.subscribed) || summary.subscribed)
  );
  const canEdit = isOwnPlaylist;
  const [subscribing, setSubscribing] = useState(false);

  const [manageMode, setManageMode] = useState(false);
  const [draftTracks, setDraftTracks] = useState<Track[]>([]);
  const [orderDirty, setOrderDirty] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [savingOrder, setSavingOrder] = useState(false);
  const [confirmBatchRemove, setConfirmBatchRemove] = useState(false);
  const [dragFromIdx, setDragFromIdx] = useState<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);
  const [contextMenu, setContextMenu] = useState<TrackContextMenuState | null>(null);

  const scrollRef = useRef<HTMLDivElement>(null);
  const rafRef = useRef<number | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(600);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    setViewportHeight(el.clientHeight);
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        setViewportHeight(entry.contentRect.height);
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = 0;
    }
    setScrollTop(0);
    setManageMode(false);
    setDraftTracks([]);
    setOrderDirty(false);
    setSelectedIds(new Set());
    setConfirmBatchRemove(false);
  }, [summary?.id]);

  useEffect(() => {
    if (manageMode) {
      setDraftTracks(tracks);
      setOrderDirty(false);
      setSelectedIds((prev) => {
        const valid = new Set(tracks.map((t) => t.id));
        const next = new Set<number>();
        prev.forEach((id) => {
          if (valid.has(id)) next.add(id);
        });
        return next;
      });
    }
  }, [tracks, manageMode]);

  const handleScroll = useCallback(() => {
    if (rafRef.current !== null) return;
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      if (scrollRef.current) {
        setScrollTop(scrollRef.current.scrollTop);
      }
    });
  }, []);

  const handlePlay = useCallback(
    (_track: Track, idx: number) => {
      void api.playPlaylist(tracks, idx);
    },
    [tracks]
  );

  const handleToggleLike = useCallback(
    (id: number) => {
      void toggleLike(id);
    },
    [toggleLike]
  );

  const handleCollect = useCallback(
    (track: Track) => openCollectModal([track]),
    [openCollectModal]
  );

  const handleComment = useCallback(
    (track: Track) => openCommentDrawer(track),
    [openCommentDrawer]
  );

  const handleRemoveSingle = useCallback(
    (track: Track) => {
      if (!summary) return;
      void removeTracksFromPlaylist(summary.id, [track.id]).catch((e) => {
        pushNotice("remove_err", `移除失败：${formatError(e)}`);
      });
    },
    [summary, removeTracksFromPlaylist, pushNotice]
  );

  const handleContextMenu = useCallback(
    (e: React.MouseEvent, track: Track, idx: number) => {
      e.preventDefault();
      setContextMenu({
        track,
        x: e.clientX,
        y: e.clientY,
        onPlay: () => void api.playPlaylist(tracks, idx),
        onRemoveFromPlaylist: canEdit ? () => handleRemoveSingle(track) : undefined,
      });
    },
    [tracks, canEdit, handleRemoveSingle]
  );

  const handleToggleSelect = useCallback((id: number) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const handleMoveToTop = useCallback((idx: number) => {
    if (idx <= 0) return;
    setDraftTracks((prev) => {
      const next = [...prev];
      const [item] = next.splice(idx, 1);
      next.unshift(item);
      return next;
    });
    setOrderDirty(true);
  }, []);

  const handleMoveStep = useCallback((idx: number, delta: -1 | 1) => {
    setDraftTracks((prev) => {
      const target = idx + delta;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const [item] = next.splice(idx, 1);
      next.splice(target, 0, item);
      return next;
    });
    setOrderDirty(true);
  }, []);

  const handleDragStart = useCallback((idx: number) => {
    setDragFromIdx(idx);
  }, []);

  const handleDragOverRow = useCallback((e: React.DragEvent, idx: number) => {
    e.preventDefault();
    setDragOverIdx(idx);
    const el = scrollRef.current;
    if (el) {
      const rect = el.getBoundingClientRect();
      if (e.clientY - rect.top < 60) {
        el.scrollTop -= 12;
      } else if (rect.bottom - e.clientY < 60) {
        el.scrollTop += 12;
      }
    }
  }, []);

  const handleDropRow = useCallback(
    (toIdx: number) => {
      if (dragFromIdx !== null && dragFromIdx !== toIdx) {
        setDraftTracks((prev) => {
          const next = [...prev];
          const [moved] = next.splice(dragFromIdx, 1);
          next.splice(toIdx, 0, moved);
          return next;
        });
        setOrderDirty(true);
      }
      setDragFromIdx(null);
      setDragOverIdx(null);
    },
    [dragFromIdx]
  );

  const handleDragEnd = useCallback(() => {
    setDragFromIdx(null);
    setDragOverIdx(null);
  }, []);

  const enterManageMode = () => {
    setDraftTracks(tracks);
    setOrderDirty(false);
    setSelectedIds(new Set());
    setConfirmBatchRemove(false);
    setManageMode(true);
  };

  const exitManageMode = () => {
    if (orderDirty && !window.confirm("当前排序尚未保存，确定放弃修改并退出管理吗？")) {
      return;
    }
    setManageMode(false);
    setOrderDirty(false);
    setSelectedIds(new Set());
    setConfirmBatchRemove(false);
  };

  const handleSaveOrder = async () => {
    if (!summary || !orderDirty || savingOrder) return;
    setSavingOrder(true);
    try {
      await reorderPlaylistTracks(summary.id, draftTracks);
      setOrderDirty(false);
    } catch (e) {
      pushNotice("reorder_err", `保存排序失败：${formatError(e)}`);
    } finally {
      setSavingOrder(false);
    }
  };

  const handleBatchCollect = () => {
    const picked = draftTracks.filter((t) => selectedIds.has(t.id));
    if (picked.length > 0) openCollectModal(picked);
  };

  const handleBatchRemove = async () => {
    if (!summary || selectedIds.size === 0) return;
    try {
      await removeTracksFromPlaylist(summary.id, Array.from(selectedIds));
      setSelectedIds(new Set());
      setConfirmBatchRemove(false);
    } catch (e) {
      pushNotice("batch_remove_err", `批量移除失败：${formatError(e)}`);
    }
  };

  const displayTracks = manageMode ? draftTracks : tracks;
  const allSelected =
    displayTracks.length > 0 && selectedIds.size === displayTracks.length;

  const startIdx = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN);
  const endIdx = Math.min(
    displayTracks.length,
    Math.ceil((scrollTop + viewportHeight) / ROW_HEIGHT) + OVERSCAN
  );
  const visibleTracks = displayTracks.slice(startIdx, endIdx);

  return (
    <main
      ref={scrollRef}
      onScroll={handleScroll}
      className="flex-1 overflow-y-auto px-6 pb-28 pt-2 scroll-pb-28 scroll-pt-3"
    >
      <div className="rounded-[24px] border border-[#E6E8EC]/80 bg-white p-6 shadow-[0_4px_24px_rgba(15,23,42,0.04)]">
        {/* 歌单 Hero 头图区 */}
        <div className="mb-6 flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
          <div className="flex items-center gap-5">
            <CoverImage
              src={summary?.cover_url}
              size={260}
              alt={summary?.name ?? "歌单封面"}
              className="h-28 w-28 shrink-0 rounded-[20px] object-cover shadow-md"
              placeholderClassName="h-28 w-28 shrink-0 rounded-[20px]"
            />
            <div>
              <h2 className="text-2xl font-bold tracking-tight text-[#18181B]">
                {summary?.name ?? "请选择歌单"}
              </h2>
              {summary && (
                <p className="mt-1.5 text-xs text-[#6B7280]">
                  {summary.creator_name} · 共{" "}
                  <span className="font-mono-num">{displayTracks.length}</span> 首歌曲
                </p>
              )}
              {tracks.length > 0 && (
                <div className="mt-4 flex flex-wrap items-center gap-2.5">
                  <button
                    onClick={() => void api.playPlaylist(tracks, 0)}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[#2563EB] px-5 py-2 text-xs font-semibold text-white shadow-md shadow-blue-500/20 transition hover:bg-[#1D4ED8] active:scale-[0.97]"
                  >
                    <Play className="h-3.5 w-3.5 fill-current" />
                    播放全部
                  </button>
                  {canEdit ? (
                    <button
                      type="button"
                      onClick={() =>
                        manageMode ? exitManageMode() : enterManageMode()
                      }
                      className={`inline-flex items-center gap-1.5 rounded-full border px-4 py-2 text-xs font-medium transition active:scale-[0.97] ${
                        manageMode
                          ? "border-[#2563EB]/30 bg-blue-50 text-[#2563EB]"
                          : "border-[#E6E8EC] bg-[#F8F9FB] text-zinc-700 hover:bg-[#ECEEF2]"
                      }`}
                    >
                      <ListChecks className="h-3.5 w-3.5" />
                      {manageMode ? "退出管理" : "管理"}
                    </button>
                  ) : summary ? (
                    <button
                      type="button"
                      disabled={subscribing}
                      onClick={() => {
                        setSubscribing(true);
                        void subscribePlaylist(summary.id, !isSubscribed)
                          .catch((e) => {
                            pushNotice("sub_err", `操作失败：${formatError(e)}`);
                          })
                          .finally(() => setSubscribing(false));
                      }}
                      className={`inline-flex items-center gap-1.5 rounded-full border px-4 py-2 text-xs font-medium transition active:scale-[0.97] disabled:opacity-50 ${
                        isSubscribed
                          ? "border-[#E02D3E]/25 bg-[#FFF1F2] text-[#E02D3E]"
                          : "border-[#E6E8EC] bg-[#F8F9FB] text-zinc-700 hover:bg-[#ECEEF2]"
                      }`}
                    >
                      <Heart className={`h-3.5 w-3.5 ${isSubscribed ? "fill-current" : ""}`} />
                      {isSubscribed ? "已收藏" : "收藏歌单"}
                    </button>
                  ) : null}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* 管理模式工具栏 */}
        {manageMode && (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#E6E8EC] bg-[#F8F9FB] px-4 py-2.5 text-xs">
            <div className="flex items-center gap-3">
              <label className="flex cursor-pointer items-center gap-2 font-medium text-[#18181B]">
                <input
                  type="checkbox"
                  checked={allSelected}
                  onChange={() => {
                    if (allSelected) {
                      setSelectedIds(new Set());
                    } else {
                      setSelectedIds(new Set(displayTracks.map((t) => t.id)));
                    }
                  }}
                  className="h-3.5 w-3.5 rounded border-zinc-300 text-[#2563EB]"
                />
                全选 ({selectedIds.size}/{displayTracks.length})
              </label>

              {selectedIds.size > 0 && (
                <>
                  <button
                    type="button"
                    onClick={handleBatchCollect}
                    className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 font-medium text-zinc-700 shadow-2xs ring-1 ring-black/[0.05] hover:text-[#2563EB]"
                  >
                    <FolderPlus className="h-3.5 w-3.5" />
                    批量收藏
                  </button>
                  {confirmBatchRemove ? (
                    <span className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleBatchRemove()}
                        className="rounded-lg bg-[#E02D3E] px-2.5 py-1 font-medium text-white hover:bg-[#c82333]"
                      >
                        确认移除 {selectedIds.size} 首
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmBatchRemove(false)}
                        className="text-zinc-500 hover:text-zinc-800"
                      >
                        取消
                      </button>
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmBatchRemove(true)}
                      className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 font-medium text-[#E02D3E] shadow-2xs ring-1 ring-black/[0.05] hover:bg-red-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      批量移除
                    </button>
                  )}
                </>
              )}
            </div>

            <div className="flex items-center gap-2">
              {orderDirty && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setDraftTracks(tracks);
                      setOrderDirty(false);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-zinc-600 hover:bg-zinc-200/70"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    还原排序
                  </button>
                  <button
                    type="button"
                    disabled={savingOrder}
                    onClick={() => void handleSaveOrder()}
                    className="inline-flex items-center gap-1 rounded-lg bg-[#2563EB] px-3 py-1 font-semibold text-white shadow-xs hover:bg-[#1D4ED8] disabled:opacity-50"
                  >
                    {savingOrder ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Check className="h-3.5 w-3.5" />
                    )}
                    保存排序
                  </button>
                </>
              )}
            </div>
          </div>
        )}

        {error && (
          <div className="mb-4 flex items-center justify-between rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-600">
            <span>{error}</span>
            {selectedPlaylistId !== null && (
              <button
                type="button"
                onClick={() => void selectPlaylist(selectedPlaylistId, true)}
                className="ml-3 shrink-0 rounded-lg bg-white px-2.5 py-1 font-medium text-red-600 shadow-2xs hover:bg-red-100/60"
              >
                重试
              </button>
            )}
          </div>
        )}

        {loadingTracks ? (
          <div className="py-16 text-center text-xs text-zinc-400">
            正在加载歌曲列表...
          </div>
        ) : displayTracks.length === 0 ? (
          <div className="py-16 text-center text-xs text-zinc-400">
            暂无歌曲
          </div>
        ) : (
          <div
            style={{ height: displayTracks.length * ROW_HEIGHT, position: "relative" }}
          >
            <div style={{ transform: `translateY(${startIdx * ROW_HEIGHT}px)` }}>
              {visibleTracks.map((track, offset) => {
                const idx = startIdx + offset;
                return (
                  <TrackRow
                    key={`${track.id}-${idx}`}
                    track={track}
                    idx={idx}
                    totalCount={displayTracks.length}
                    isCurrent={currentTrackId === track.id}
                    isPlaying={isPlaying}
                    isLiked={likedIds.has(track.id)}
                    canEdit={canEdit}
                    manageMode={manageMode}
                    selected={selectedIds.has(track.id)}
                    isDragOver={dragOverIdx === idx && dragFromIdx !== idx}
                    onPlay={handlePlay}
                    onToggleLike={handleToggleLike}
                    onCollect={handleCollect}
                    onComment={handleComment}
                    onRemoveSingle={handleRemoveSingle}
                    onContextMenu={handleContextMenu}
                    onToggleSelect={handleToggleSelect}
                    onMoveToTop={handleMoveToTop}
                    onMoveStep={handleMoveStep}
                    onDragStart={handleDragStart}
                    onDragOverRow={handleDragOverRow}
                    onDropRow={handleDropRow}
                    onDragEnd={handleDragEnd}
                  />
                );
              })}
            </div>
          </div>
        )}
      </div>

      <TrackContextMenu menu={contextMenu} onClose={() => setContextMenu(null)} />
    </main>
  );
}

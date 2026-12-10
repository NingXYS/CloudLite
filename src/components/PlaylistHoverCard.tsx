import { memo, useEffect, useState } from "react";
import { ListMusic, Play } from "lucide-react";
import { api } from "../api/tauri";
import { useLibraryStore } from "../stores/useLibraryStore";
import {
  DEFAULT_CARD_MOOD_COLOR,
  extractCardMoodColor,
  getCachedCardMoodColor,
  type CardMoodColor,
} from "../utils/color";
import { CoverImage } from "./CoverImage";

interface PlaylistHoverCardProps {
  playlistId: number;
  name: string;
  coverUrl: string;
  badgeText?: string;
  subtitle?: string;
  onOpen: () => void;
  onPlayAll: () => void;
}

export const PlaylistHoverCard = memo(function PlaylistHoverCard({
  playlistId,
  name,
  coverUrl,
  badgeText,
  onOpen,
  onPlayAll,
}: PlaylistHoverCardProps) {
  const previewTracks = useLibraryStore((s) => s.playlistPreviews[playlistId]);
  const loadingPreview = useLibraryStore((s) => Boolean(s.loadingPreviewIds[playlistId]));
  const fetchPlaylistPreview = useLibraryStore((s) => s.fetchPlaylistPreview);
  const warmPlaylistCovers = useLibraryStore((s) => s.warmPlaylistCovers);
  const [mood, setMood] = useState<CardMoodColor>(
    () => getCachedCardMoodColor(coverUrl) ?? DEFAULT_CARD_MOOD_COLOR
  );

  useEffect(() => {
    let active = true;
    const cached = getCachedCardMoodColor(coverUrl);
    if (cached) {
      setMood(cached);
      return;
    }
    void extractCardMoodColor(coverUrl).then((res) => {
      if (active) setMood(res);
    });
    return () => {
      active = false;
    };
  }, [coverUrl]);

  const handleMouseEnter = () => {
    if (previewTracks === undefined) {
      void fetchPlaylistPreview(playlistId);
    }
    warmPlaylistCovers(playlistId);
  };

  return (
    <div
      onClick={onOpen}
      onMouseEnter={handleMouseEnter}
      className="group relative aspect-square w-full cursor-pointer"
    >
      <div
        style={{ backgroundColor: mood.solid }}
        className="relative isolate h-full w-full overflow-hidden rounded-[20px] text-left ring-1 ring-white/50 shadow-[0_6px_20px_rgba(15,23,42,0.08)] [transform:translateZ(0)] [backface-visibility:hidden] transition-[transform,box-shadow] duration-200 will-change-transform group-hover:-translate-y-0.5 group-hover:shadow-[0_12px_28px_rgba(15,23,42,0.16)] dark:ring-white/12 dark:shadow-[0_8px_24px_rgba(0,0,0,0.36)]"
      >
        <CoverImage
          src={coverUrl}
          size={340}
          alt={name}
          loading="eager"
          decoding="auto"
          className="h-full w-full object-cover [transform:translateZ(0)] [backface-visibility:hidden]"
          placeholderClassName="h-full w-full"
          fallbackIcon={<ListMusic className="h-10 w-10 text-zinc-400" />}
        />

        {badgeText && (
          <span className="font-mono-num pointer-events-none absolute top-2.5 right-2.5 z-10 rounded-full border border-white/20 bg-black/55 px-2.5 py-0.5 text-[10px] font-medium text-white/95">
            {badgeText}
          </span>
        )}

        {/* 底部弹起主色渐变面板（纯 GPU translateY 上滑 76px，避免触发布局重排与 WebKitGTK 壁纸闪烁） */}
        <div
          style={{ backgroundColor: mood.solid }}
          className="ease-[cubic-bezier(0.22,1,0.36,1)] absolute inset-x-0 bottom-0 z-20 flex translate-y-[76px] flex-col justify-end px-3 pt-2 pb-2.5 text-white [backface-visibility:hidden] transition-transform duration-300 will-change-transform group-hover:translate-y-0"
        >
          {/* 顶部无缝渐变羽化衔接层：仅在悬停上滑时渐显，常态保持壁纸边缘清晰 */}
          <div
            style={{
              background: `linear-gradient(to top, ${mood.solid} 0%, ${mood.gradientSoft} 50%, ${mood.gradientTop} 100%)`,
            }}
            className="pointer-events-none absolute inset-x-0 -top-10 h-10 opacity-0 transition-opacity duration-300 will-change-[opacity] group-hover:opacity-100"
          />

          <div className="min-w-0">
            <div className="line-clamp-2 text-[13px] font-semibold leading-[1.3] text-white [text-shadow:0_1px_2px_rgba(0,0,0,0.14)]">
              {name}
            </div>
          </div>

          {/* 前 3 首歌曲预览列表：移入延迟 75ms 渐显，移出 0ms 立即淡出 */}
          <div className="pointer-events-none mt-2 h-[66px] space-y-0.5 overflow-hidden opacity-0 transition-opacity duration-150 ease-out group-hover:pointer-events-auto group-hover:opacity-100 group-hover:delay-75 group-hover:duration-200">
            {loadingPreview || previewTracks === undefined ? (
              <div className="space-y-1.5 pt-1">
                <div className="h-3.5 w-4/5 animate-pulse rounded bg-white/15" />
                <div className="h-3.5 w-3/4 animate-pulse rounded bg-white/12" />
                <div className="h-3.5 w-2/3 animate-pulse rounded bg-white/10" />
              </div>
            ) : previewTracks.length === 0 ? (
              <div className="pt-1 text-[11px] text-white/60">暂无歌曲</div>
            ) : (
              previewTracks.slice(0, 3).map((track, idx) => (
                <button
                  key={`${track.id}-${idx}`}
                  type="button"
                  tabIndex={-1}
                  onClick={(e) => {
                    e.stopPropagation();
                    void api.playTrack(track);
                  }}
                  title={`播放 ${track.name}`}
                  className={`flex h-5 w-full items-center gap-1.5 rounded-md px-1 text-left text-[11px] leading-none text-white/95 [text-shadow:0_1px_2px_rgba(0,0,0,0.16)] transition hover:bg-white/15 hover:text-white ${
                    idx >= 1 ? "pr-8" : ""
                  }`}
                >
                  <span className="font-mono-num w-3 shrink-0 text-[10px] text-white/75">
                    {idx + 1}
                  </span>
                  <span className="truncate">{track.name}</span>
                </button>
              ))
            )}
          </div>
        </div>

        {/* 右下角播放按钮：独立于滑动面板之外，原地 0ms 淡出，避免被底边裁切闪烁 */}
        <button
          type="button"
          tabIndex={-1}
          onClick={(e) => {
            e.stopPropagation();
            onPlayAll();
          }}
          title="播放歌单"
          className="pointer-events-none absolute right-2.5 bottom-2 z-30 flex h-7 w-7 items-center justify-center rounded-full text-white opacity-0 transition-[opacity,background-color] duration-150 ease-out hover:bg-white/20 group-hover:pointer-events-auto group-hover:opacity-100 group-hover:delay-75 group-hover:duration-200"
        >
          <Play className="h-4 w-4 translate-x-0.5 fill-current drop-shadow-[0_1px_2px_rgba(0,0,0,0.2)]" />
        </button>
      </div>
    </div>
  );
});

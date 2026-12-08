import { useEffect } from "react";
import { Heart, Play, Sparkles } from "lucide-react";
import { api } from "../api/tauri";
import { useLibraryStore } from "../stores/useLibraryStore";
import { CoverImage } from "./CoverImage";
import { PlaylistHoverCard } from "./PlaylistHoverCard";

export function DiscoverView() {
  const playlists = useLibraryStore((s) => s.playlists);
  const dailyRecommend = useLibraryStore((s) => s.dailyRecommend);
  const openDailyView = useLibraryStore((s) => s.openDailyView);
  const selectPlaylist = useLibraryStore((s) => s.selectPlaylist);
  const prefetchPlaylistPreviews = useLibraryStore((s) => s.prefetchPlaylistPreviews);
  const fetchPlaylistPreview = useLibraryStore((s) => s.fetchPlaylistPreview);

  const likedPlaylist = playlists.find((p) => p.is_liked) ?? null;
  const likedPreviewTracks = useLibraryStore((s) =>
    likedPlaylist ? s.playlistPreviews[likedPlaylist.id] : undefined
  );
  const loadingLikedPreview = useLibraryStore((s) =>
    likedPlaylist ? Boolean(s.loadingPreviewIds[likedPlaylist.id]) : false
  );
  const createdPlaylists = playlists.filter((p) => !p.is_liked && !p.subscribed);
  const subscribedPlaylists = playlists.filter((p) => !p.is_liked && p.subscribed);
  const dailyTracks = dailyRecommend?.tracks.map((t) => t.track) ?? [];
  const dailyCover = dailyTracks[0]?.cover_url ?? "";

  useEffect(() => {
    const ids = [
      ...(likedPlaylist ? [likedPlaylist.id] : []),
      ...createdPlaylists.map((p) => p.id),
      ...subscribedPlaylists.map((p) => p.id),
    ].slice(0, 21);
    if (ids.length === 0) return;
    const timer = window.setTimeout(() => {
      void prefetchPlaylistPreviews(ids);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [playlists, prefetchPlaylistPreviews]);

  const now = new Date();
  const month = now.getMonth() + 1;
  const day = now.getDate().toString().padStart(2, "0");

  const handlePlayLiked = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!likedPlaylist) return;
    try {
      const detail = await api.getPlaylistTracks(likedPlaylist.id, false);
      if (detail.tracks.length > 0) {
        await api.playPlaylist(detail.tracks, 0);
      }
    } catch {
      void selectPlaylist(likedPlaylist.id);
    }
  };

  const handlePlayPlaylist = async (id: number) => {
    try {
      const detail = await api.getPlaylistTracks(id, false);
      if (detail.tracks.length > 0) {
        await api.playPlaylist(detail.tracks, 0);
      }
    } catch {
      void selectPlaylist(id);
    }
  };

  return (
    <main className="flex-1 overflow-y-auto px-6 pb-28 pt-2 scroll-pb-28 scroll-pt-3">
      {/* 顶部双大圆角精选视觉卡 */}
      <section className="mb-6 grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* 每日推荐大卡片 */}
        <div
          onClick={() => void openDailyView()}
          className="group relative h-48 cursor-pointer overflow-hidden rounded-[24px] border border-white/80 bg-gradient-to-br from-[#FFEAD5] via-[#FFF4EE] to-[#FFE8EE] shadow-[0_6px_24px_rgba(15,23,42,0.05)] transition-shadow duration-200 hover:shadow-[0_10px_28px_rgba(15,23,42,0.08)]"
        >
          {dailyCover && (
            <CoverImage
              src={dailyCover}
              size={400}
              alt="每日推荐"
              className="pointer-events-none absolute right-0 top-0 h-full w-1/2 object-cover opacity-30 [mask-image:linear-gradient(to_left,black_30%,transparent_100%)]"
            />
          )}

          <div className="relative z-10 flex items-center gap-2 px-6 pt-5">
            <span className="liquid-glass-pill inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold text-[#EA580C]">
              <Sparkles className="h-3.5 w-3.5" />
              {month}月{day}日
            </span>
            <span className="text-xs font-medium text-zinc-500">
              每日 06:00 更新
            </span>
          </div>

          {/* 底部弹起内容区 */}
          <div
            style={{
              background: "linear-gradient(to bottom, rgba(255,243,236,0.92) 0%, #FFF3EC 42%)",
            }}
            className="ease-[cubic-bezier(0.22,1,0.36,1)] absolute inset-x-0 -bottom-[74px] z-20 flex flex-col justify-end px-6 pt-3 pb-4 transition-[bottom] duration-300 group-hover:bottom-0"
          >
            <div
              style={{
                background: "linear-gradient(to top, rgba(255,243,236,0.92) 0%, rgba(255,243,236,0) 100%)",
              }}
              className="pointer-events-none absolute inset-x-0 -top-6 h-6"
            />

            <div className="pr-14">
              <h2 className="text-[22px] font-bold leading-tight tracking-tight text-[#18181B]">
                每日歌曲推荐
              </h2>
              <p className="mt-0.5 text-xs text-zinc-500">
                {dailyTracks.length > 0
                  ? `为你精选 ${dailyTracks.length} 首今日限定好歌`
                  : "根据你的听歌口味每日定制"}
              </p>
            </div>

            <div className="pointer-events-none mt-2 h-[66px] space-y-0.5 overflow-hidden opacity-0 transition-opacity duration-150 ease-out group-hover:pointer-events-auto group-hover:opacity-100 group-hover:delay-75 group-hover:duration-200">
              {dailyTracks.length === 0 ? (
                <div className="pt-1 text-xs text-zinc-400">正在加载今日推荐...</div>
              ) : (
                dailyTracks.slice(0, 3).map((track, idx) => (
                  <button
                    key={`${track.id}-${idx}`}
                    type="button"
                    tabIndex={-1}
                    onClick={(e) => {
                      e.stopPropagation();
                      void api.playTrack(track);
                    }}
                    title={`播放 ${track.name}`}
                    className="flex h-5 w-full items-center gap-2 rounded-md px-1.5 pr-14 text-left transition hover:bg-[#EA580C]/10"
                  >
                    <span className="font-mono-num w-3 shrink-0 text-[11px] font-semibold text-[#EA580C]/75">
                      {idx + 1}
                    </span>
                    <span className="truncate text-xs font-medium text-[#18181B]">
                      {track.name}
                    </span>
                    {track.artists.length > 0 && (
                      <span className="shrink-0 truncate text-[11px] text-zinc-500">
                        · {track.artists[0]}
                      </span>
                    )}
                  </button>
                ))
              )}
            </div>
          </div>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.stopPropagation();
              if (dailyTracks.length > 0) {
                void api.playPlaylist(dailyTracks, 0);
              } else {
                void openDailyView();
              }
            }}
            title="播放每日推荐"
            className="liquid-glass-pill absolute right-6 bottom-5 z-30 flex h-11 w-11 items-center justify-center rounded-full text-[#EA580C] transition-colors duration-150 hover:bg-white/80"
          >
            <Play className="h-4 w-4 translate-x-0.5 fill-current" />
          </button>
        </div>

        {/* 我喜欢的音乐大卡片 */}
        <div
          onClick={() => likedPlaylist && void selectPlaylist(likedPlaylist.id)}
          onMouseEnter={() => {
            if (likedPlaylist && likedPreviewTracks === undefined) {
              void fetchPlaylistPreview(likedPlaylist.id);
            }
          }}
          className="group relative h-48 cursor-pointer overflow-hidden rounded-[24px] border border-white/80 bg-gradient-to-br from-[#E0F2FE] via-[#F5F9FF] to-[#FFF1F2] shadow-[0_6px_24px_rgba(15,23,42,0.05)] transition-shadow duration-200 hover:shadow-[0_10px_28px_rgba(15,23,42,0.08)]"
        >
          {likedPlaylist?.cover_url && (
            <CoverImage
              src={likedPlaylist.cover_url}
              size={400}
              alt="我喜欢的音乐"
              className="pointer-events-none absolute right-0 top-0 h-full w-1/2 object-cover opacity-25 [mask-image:linear-gradient(to_left,black_30%,transparent_100%)]"
            />
          )}

          <div className="relative z-10 flex items-center gap-2 px-6 pt-5">
            <span className="liquid-glass-pill inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold text-[#F43F5E]">
              <Heart className="h-3.5 w-3.5 fill-current" />
              红心歌单
            </span>
          </div>

          {/* 底部弹起内容区 */}
          <div
            style={{
              background: "linear-gradient(to bottom, rgba(242,247,255,0.92) 0%, #F2F7FF 42%)",
            }}
            className="ease-[cubic-bezier(0.22,1,0.36,1)] absolute inset-x-0 -bottom-[74px] z-20 flex flex-col justify-end px-6 pt-3 pb-4 transition-[bottom] duration-300 group-hover:bottom-0"
          >
            <div
              style={{
                background: "linear-gradient(to top, rgba(242,247,255,0.92) 0%, rgba(242,247,255,0) 100%)",
              }}
              className="pointer-events-none absolute inset-x-0 -top-6 h-6"
            />

            <div className="pr-14">
              <h2 className="text-[22px] font-bold leading-tight tracking-tight text-[#18181B]">
                我喜欢的音乐
              </h2>
              <p className="mt-0.5 text-xs text-zinc-500">
                {likedPlaylist
                  ? `共收藏 ${likedPlaylist.track_count} 首心动单曲`
                  : "正在加载你的红心歌单..."}
              </p>
            </div>

            <div className="pointer-events-none mt-2 h-[66px] space-y-0.5 overflow-hidden opacity-0 transition-opacity duration-150 ease-out group-hover:pointer-events-auto group-hover:opacity-100 group-hover:delay-75 group-hover:duration-200">
              {loadingLikedPreview || likedPreviewTracks === undefined ? (
                <div className="space-y-1.5 pt-1 pr-14">
                  <div className="h-3.5 w-3/4 animate-pulse rounded bg-[#2563EB]/12" />
                  <div className="h-3.5 w-2/3 animate-pulse rounded bg-[#2563EB]/10" />
                  <div className="h-3.5 w-1/2 animate-pulse rounded bg-[#2563EB]/8" />
                </div>
              ) : likedPreviewTracks.length === 0 ? (
                <div className="pt-1 text-xs text-zinc-400">暂无红心歌曲</div>
              ) : (
                likedPreviewTracks.slice(0, 3).map((track, idx) => (
                  <button
                    key={`${track.id}-${idx}`}
                    type="button"
                    tabIndex={-1}
                    onClick={(e) => {
                      e.stopPropagation();
                      void api.playTrack(track);
                    }}
                    title={`播放 ${track.name}`}
                    className="flex h-5 w-full items-center gap-2 rounded-md px-1.5 pr-14 text-left transition hover:bg-[#2563EB]/10"
                  >
                    <span className="font-mono-num w-3 shrink-0 text-[11px] font-semibold text-[#2563EB]/75">
                      {idx + 1}
                    </span>
                    <span className="truncate text-xs font-medium text-[#18181B]">
                      {track.name}
                    </span>
                    {track.artists.length > 0 && (
                      <span className="shrink-0 truncate text-[11px] text-zinc-500">
                        · {track.artists[0]}
                      </span>
                    )}
                  </button>
                ))
              )}
            </div>
          </div>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => void handlePlayLiked(e)}
            title="播放我喜欢的音乐"
            className="liquid-glass-pill absolute right-6 bottom-5 z-30 flex h-11 w-11 items-center justify-center rounded-full text-[#2563EB] transition-colors duration-150 hover:bg-white/80"
          >
            <Play className="h-4 w-4 translate-x-0.5 fill-current" />
          </button>
        </div>
      </section>

      {/* 下方歌单网格：创建的歌单 */}
      <section className="rounded-[24px] border border-[#E6E8EC]/80 bg-white p-6 shadow-[0_4px_24px_rgba(15,23,42,0.04)]">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-base font-semibold tracking-tight text-[#18181B]">
            创建的歌单
          </h3>
          <span className="text-xs text-zinc-400">
            共 {createdPlaylists.length} 个歌单
          </span>
        </div>

        {createdPlaylists.length === 0 ? (
          <div className="py-10 text-center text-xs text-zinc-400">
            暂无创建的歌单
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-5 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5">
            {createdPlaylists.map((pl) => (
              <PlaylistHoverCard
                key={pl.id}
                playlistId={pl.id}
                name={pl.name}
                coverUrl={pl.cover_url}
                badgeText={`${pl.track_count} 首`}
                onOpen={() => void selectPlaylist(pl.id)}
                onPlayAll={() => void handlePlayPlaylist(pl.id)}
              />
            ))}
          </div>
        )}
      </section>

      {/* 收藏的歌单 */}
      {subscribedPlaylists.length > 0 && (
        <section className="mt-6 rounded-[24px] border border-[#E6E8EC]/80 bg-white p-6 shadow-[0_4px_24px_rgba(15,23,42,0.04)]">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="text-base font-semibold tracking-tight text-[#18181B]">
              收藏的歌单
            </h3>
            <span className="text-xs text-zinc-400">
              共 {subscribedPlaylists.length} 个歌单
            </span>
          </div>

          <div className="grid grid-cols-2 gap-5 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5">
            {subscribedPlaylists.map((pl) => (
              <PlaylistHoverCard
                key={pl.id}
                playlistId={pl.id}
                name={pl.name}
                coverUrl={pl.cover_url}
                badgeText={`${pl.track_count} 首`}
                subtitle={pl.creator_name || undefined}
                onOpen={() => void selectPlaylist(pl.id)}
                onPlayAll={() => void handlePlayPlaylist(pl.id)}
              />
            ))}
          </div>
        </section>
      )}
    </main>
  );
}

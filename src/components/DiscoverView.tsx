import { useEffect } from "react";
import { Heart, Play, Sparkles } from "lucide-react";
import { api } from "../api/tauri";
import { useLibraryStore } from "../stores/useLibraryStore";
import { useThemeStore } from "../stores/useThemeStore";
import { CoverImage } from "./CoverImage";
import { PlaylistHoverCard } from "./PlaylistHoverCard";

export function DiscoverView() {
  const playlists = useLibraryStore((s) => s.playlists);
  const dailyRecommend = useLibraryStore((s) => s.dailyRecommend);
  const openDailyView = useLibraryStore((s) => s.openDailyView);
  const selectPlaylist = useLibraryStore((s) => s.selectPlaylist);
  const prefetchPlaylistPreviews = useLibraryStore((s) => s.prefetchPlaylistPreviews);
  const fetchPlaylistPreview = useLibraryStore((s) => s.fetchPlaylistPreview);
  const themeMode = useThemeStore((s) => s.mode);
  const isDark = themeMode === "dark";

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
    ].slice(0, 8);
    if (ids.length === 0) return;
    const timer = window.setTimeout(() => {
      void prefetchPlaylistPreviews(ids);
    }, 600);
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

  const dailySlideBg = isDark
    ? "linear-gradient(to bottom, rgba(44, 24, 28, 0.90) 0%, rgba(32, 19, 24, 0.96) 44%)"
    : "linear-gradient(to bottom, rgba(255, 242, 238, 0.90) 0%, rgba(255, 241, 239, 0.96) 44%)";
  const dailySlideFeather = isDark
    ? "linear-gradient(to top, rgba(44, 24, 28, 0.90) 0%, rgba(44, 24, 28, 0) 100%)"
    : "linear-gradient(to top, rgba(255, 242, 238, 0.90) 0%, rgba(255, 242, 238, 0) 100%)";

  const likedSlideBg = isDark
    ? "linear-gradient(to bottom, rgba(48, 22, 34, 0.90) 0%, rgba(34, 17, 26, 0.96) 44%)"
    : "linear-gradient(to bottom, rgba(255, 241, 244, 0.90) 0%, rgba(255, 242, 246, 0.96) 44%)";
  const likedSlideFeather = isDark
    ? "linear-gradient(to top, rgba(48, 22, 34, 0.90) 0%, rgba(48, 22, 34, 0) 100%)"
    : "linear-gradient(to top, rgba(255, 241, 244, 0.90) 0%, rgba(255, 241, 244, 0) 100%)";

  return (
    <main className="flex-1 overflow-y-auto px-6 pb-6 pt-6 scroll-pb-6 scroll-pt-4">
      {/* 顶部双 ColorOS 17 超椭圆光感精选视觉卡 */}
      <section className="mb-7 grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* 每日推荐大卡片 */}
        <div
          onClick={() => void openDailyView()}
          className="group relative h-48 cursor-pointer"
        >
          <div
            className={`relative isolate h-full w-full overflow-hidden rounded-[24px] border [transform:translateZ(0)] [backface-visibility:hidden] transition-[transform,box-shadow] duration-200 will-change-transform group-hover:-translate-y-0.5 ${
              isDark
                ? "border-white/14 bg-gradient-to-br from-[#3C2224]/90 via-[#281A22]/85 to-[#1F1824]/90 shadow-[inset_0_1px_0_rgba(255,255,255,0.18),0_14px_34px_rgba(0,0,0,0.34)] group-hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.24),0_18px_40px_rgba(0,0,0,0.44)]"
                : "border-white/90 bg-gradient-to-br from-[#FFE4DD]/95 via-[#FFF2EE]/90 to-[#FFE6EE]/95 shadow-[inset_0_1px_0_rgba(255,255,255,0.95),0_10px_28px_rgba(224,45,62,0.08)] group-hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.98),0_14px_34px_rgba(224,45,62,0.13)]"
            }`}
          >
            {dailyCover && (
              <CoverImage
                src={dailyCover}
                size={400}
                alt="每日推荐"
                className="pointer-events-none absolute right-0 top-0 h-full w-1/2 object-cover opacity-35 [transform:translateZ(0)] [backface-visibility:hidden] transition-[transform,opacity] duration-500 ease-out will-change-transform group-hover:scale-105 [mask-image:linear-gradient(to_left,black_30%,transparent_100%)]"
              />
            )}

            <div className="relative z-10 flex items-center gap-2.5 px-6 pt-5">
              <span className="liquid-glass-pill inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold text-[var(--cl-primary)]">
                <Sparkles className="h-3.5 w-3.5" />
                {month}月{day}日
              </span>
              <span className="text-xs font-medium text-[var(--cl-muted)]">
                每日 06:00 更新
              </span>
            </div>

            {/* 底部弹起内容区 */}
            <div
              style={{ background: dailySlideBg }}
              className="ease-[cubic-bezier(0.22,1,0.36,1)] absolute inset-x-0 bottom-0 z-20 flex translate-y-[74px] flex-col justify-end px-6 pt-3 pb-4 [backface-visibility:hidden] transition-transform duration-300 will-change-transform group-hover:translate-y-0"
            >
            <div
              style={{ background: dailySlideFeather }}
              className="pointer-events-none absolute inset-x-0 -top-6 h-6"
            />

            <div className="pr-14">
              <h2 className="text-[22px] font-bold leading-tight tracking-tight text-[var(--cl-ink)]">
                每日歌曲推荐
              </h2>
              <p className="mt-0.5 text-xs text-[var(--cl-muted)]">
                {dailyTracks.length > 0
                  ? `为你精选 ${dailyTracks.length} 首今日限定好歌`
                  : "根据你的听歌口味每日定制"}
              </p>
            </div>

            <div className="pointer-events-none mt-2 h-[66px] space-y-0.5 overflow-hidden opacity-0 transition-opacity duration-150 ease-out group-hover:pointer-events-auto group-hover:opacity-100 group-hover:delay-75 group-hover:duration-200">
              {dailyTracks.length === 0 ? (
                <div className="pt-1 text-xs text-[var(--cl-silver)]">正在加载今日推荐...</div>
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
                    className="flex h-5 w-full items-center gap-2 rounded-md px-1.5 pr-14 text-left transition hover:bg-[var(--cl-primary-soft)]"
                  >
                    <span className="font-mono-num w-3 shrink-0 text-[11px] font-semibold text-[var(--cl-primary)]">
                      {idx + 1}
                    </span>
                    <span className="truncate text-xs font-medium text-[var(--cl-ink)]">
                      {track.name}
                    </span>
                    {track.artists.length > 0 && (
                      <span className="shrink-0 truncate text-[11px] text-[var(--cl-muted)]">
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
            className="liquid-glass-pill absolute right-6 bottom-5 z-30 flex h-11 w-11 items-center justify-center rounded-full text-[var(--cl-primary)] transition hover:scale-105 active:scale-95"
          >
            <Play className="h-4 w-4 translate-x-0.5 fill-current" />
          </button>
          </div>
        </div>

        {/* 我喜欢的音乐大卡片 */}
        <div
          onClick={() => likedPlaylist && void selectPlaylist(likedPlaylist.id)}
          onMouseEnter={() => {
            if (likedPlaylist && likedPreviewTracks === undefined) {
              void fetchPlaylistPreview(likedPlaylist.id);
            }
          }}
          className="group relative h-48 cursor-pointer"
        >
          <div
            className={`relative isolate h-full w-full overflow-hidden rounded-[24px] border [transform:translateZ(0)] [backface-visibility:hidden] transition-[transform,box-shadow] duration-200 will-change-transform group-hover:-translate-y-0.5 ${
              isDark
                ? "border-white/14 bg-gradient-to-br from-[#3D1D2C]/90 via-[#291926]/85 to-[#1E1929]/90 shadow-[inset_0_1px_0_rgba(255,255,255,0.18),0_14px_34px_rgba(0,0,0,0.34)] group-hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.24),0_18px_40px_rgba(0,0,0,0.44)]"
                : "border-white/90 bg-gradient-to-br from-[#FFE4EC]/95 via-[#FFF3F6]/90 to-[#F7EEFF]/95 shadow-[inset_0_1px_0_rgba(255,255,255,0.95),0_10px_28px_rgba(244,63,94,0.08)] group-hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.98),0_14px_34px_rgba(244,63,94,0.13)]"
            }`}
          >
            {likedPlaylist?.cover_url && (
              <CoverImage
                src={likedPlaylist.cover_url}
                size={400}
                alt="我喜欢的音乐"
                className="pointer-events-none absolute right-0 top-0 h-full w-1/2 object-cover opacity-30 [transform:translateZ(0)] [backface-visibility:hidden] transition-[transform,opacity] duration-500 ease-out will-change-transform group-hover:scale-105 [mask-image:linear-gradient(to_left,black_30%,transparent_100%)]"
              />
            )}

            <div className="relative z-10 flex items-center gap-2 px-6 pt-5">
              <span className="liquid-glass-pill inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold text-[var(--cl-primary)]">
                <Heart className="h-3.5 w-3.5 fill-current" />
                红心收藏
              </span>
            </div>

            {/* 底部弹起内容区 */}
            <div
              style={{ background: likedSlideBg }}
              className="ease-[cubic-bezier(0.22,1,0.36,1)] absolute inset-x-0 bottom-0 z-20 flex translate-y-[74px] flex-col justify-end px-6 pt-3 pb-4 [backface-visibility:hidden] transition-transform duration-300 will-change-transform group-hover:translate-y-0"
            >
            <div
              style={{ background: likedSlideFeather }}
              className="pointer-events-none absolute inset-x-0 -top-6 h-6"
            />

            <div className="pr-14">
              <h2 className="text-[22px] font-bold leading-tight tracking-tight text-[var(--cl-ink)]">
                我喜欢的音乐
              </h2>
              <p className="mt-0.5 text-xs text-[var(--cl-muted)]">
                {likedPlaylist
                  ? `共收藏 ${likedPlaylist.track_count} 首心动单曲`
                  : "正在加载你的红心歌单..."}
              </p>
            </div>

            <div className="pointer-events-none mt-2 h-[66px] space-y-0.5 overflow-hidden opacity-0 transition-opacity duration-150 ease-out group-hover:pointer-events-auto group-hover:opacity-100 group-hover:delay-75 group-hover:duration-200">
              {loadingLikedPreview || likedPreviewTracks === undefined ? (
                <div className="space-y-1.5 pt-1 pr-14">
                  <div className="h-3.5 w-3/4 animate-pulse rounded bg-[var(--cl-primary-soft)]" />
                  <div className="h-3.5 w-2/3 animate-pulse rounded bg-[var(--cl-primary-soft)]" />
                  <div className="h-3.5 w-1/2 animate-pulse rounded bg-[var(--cl-primary-soft)]" />
                </div>
              ) : likedPreviewTracks.length === 0 ? (
                <div className="pt-1 text-xs text-[var(--cl-silver)]">暂无红心歌曲</div>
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
                    className="flex h-5 w-full items-center gap-2 rounded-md px-1.5 pr-14 text-left transition hover:bg-[var(--cl-primary-soft)]"
                  >
                    <span className="font-mono-num w-3 shrink-0 text-[11px] font-semibold text-[var(--cl-primary)]">
                      {idx + 1}
                    </span>
                    <span className="truncate text-xs font-medium text-[var(--cl-ink)]">
                      {track.name}
                    </span>
                    {track.artists.length > 0 && (
                      <span className="shrink-0 truncate text-[11px] text-[var(--cl-muted)]">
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
            className="liquid-glass-pill absolute right-6 bottom-5 z-30 flex h-11 w-11 items-center justify-center rounded-full text-[var(--cl-primary)] transition hover:scale-105 active:scale-95"
          >
            <Play className="h-4 w-4 translate-x-0.5 fill-current" />
          </button>
          </div>
        </div>
      </section>

      {/* 下方歌单网格：创建的歌单 */}
      <section>
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-baseline gap-2">
            <h3 className="text-[17px] font-bold tracking-tight text-[var(--cl-ink)]">
              创建的歌单
            </h3>
            <span className="font-mono-num text-xs text-[var(--cl-silver)]">
              {createdPlaylists.length}
            </span>
          </div>
          <span className="text-xs text-[var(--cl-silver)]">
            悬停预览曲目 · 点击进入歌单
          </span>
        </div>

        {createdPlaylists.length === 0 ? (
          <div className="py-10 text-center text-xs text-[var(--cl-silver)]">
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
        <section className="mt-8">
          <div className="mb-4 flex items-center justify-between">
            <div className="flex items-baseline gap-2">
              <h3 className="text-[17px] font-bold tracking-tight text-[var(--cl-ink)]">
                收藏的歌单
              </h3>
              <span className="font-mono-num text-xs text-[var(--cl-silver)]">
                {subscribedPlaylists.length}
              </span>
            </div>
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

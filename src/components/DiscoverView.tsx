import { Heart, Play, Sparkles } from "lucide-react";
import { api } from "../api/tauri";
import { useLibraryStore } from "../stores/useLibraryStore";
import { coverThumb } from "../utils/image";

export function DiscoverView() {
  const playlists = useLibraryStore((s) => s.playlists);
  const dailyRecommend = useLibraryStore((s) => s.dailyRecommend);
  const openDailyView = useLibraryStore((s) => s.openDailyView);
  const selectPlaylist = useLibraryStore((s) => s.selectPlaylist);

  const likedPlaylist = playlists.find((p) => p.is_liked) ?? null;
  const otherPlaylists = playlists.filter((p) => !p.is_liked);
  const dailyTracks = dailyRecommend?.tracks.map((t) => t.track) ?? [];
  const dailyCover = dailyTracks[0]?.cover_url ?? "";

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

  const handlePlayPlaylist = async (e: React.MouseEvent, id: number) => {
    e.stopPropagation();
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
    <main className="flex-1 overflow-y-auto px-6 pb-28 pt-2">
      {/* 顶部双大圆角精选视觉卡 */}
      <section className="mb-6 grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* 每日推荐大卡片 */}
        <div
          onClick={() => void openDailyView()}
          className="group relative flex h-48 cursor-pointer flex-col justify-between overflow-hidden rounded-[24px] border border-white/80 bg-gradient-to-br from-[#FFEAD5] via-[#FFF4EE] to-[#FFE8EE] p-6 shadow-[0_6px_24px_rgba(15,23,42,0.05)] transition-all duration-200 hover:-translate-y-0.5 hover:shadow-[0_12px_32px_rgba(255,106,26,0.12)] active:scale-[0.99]"
        >
          {dailyCover && (
            <img
              src={coverThumb(dailyCover, 400)}
              alt="每日推荐"
              decoding="async"
              className="pointer-events-none absolute right-0 top-0 h-full w-1/2 object-cover opacity-30 [mask-image:linear-gradient(to_left,black_30%,transparent_100%)]"
            />
          )}

          <div className="relative z-10 flex items-center gap-2">
            <span className="liquid-glass-pill inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold text-[#EA580C]">
              <Sparkles className="h-3.5 w-3.5" />
              {month}月{day}日
            </span>
            <span className="text-xs font-medium text-zinc-500">
              每日 06:00 更新
            </span>
          </div>

          <div className="relative z-10 flex items-end justify-between">
            <div>
              <h2 className="text-2xl font-bold tracking-tight text-[#18181B]">
                每日歌曲推荐
              </h2>
              <p className="mt-1 text-xs text-zinc-600">
                {dailyTracks.length > 0
                  ? `为你精选 ${dailyTracks.length} 首今日限定好歌`
                  : "根据你的听歌口味每日定制"}
              </p>
            </div>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (dailyTracks.length > 0) {
                  void api.playPlaylist(dailyTracks, 0);
                } else {
                  void openDailyView();
                }
              }}
              title="播放每日推荐"
              className="liquid-glass-pill flex h-11 w-11 items-center justify-center rounded-full text-[#EA580C] transition-transform duration-150 hover:scale-105 active:scale-95"
            >
              <Play className="h-4 w-4 translate-x-0.5 fill-current" />
            </button>
          </div>
        </div>

        {/* 我喜欢的音乐大卡片 */}
        <div
          onClick={() => likedPlaylist && void selectPlaylist(likedPlaylist.id)}
          className="group relative flex h-48 cursor-pointer flex-col justify-between overflow-hidden rounded-[24px] border border-white/80 bg-gradient-to-br from-[#E0F2FE] via-[#F5F9FF] to-[#FFF1F2] p-6 shadow-[0_6px_24px_rgba(15,23,42,0.05)] transition-all duration-200 hover:-translate-y-0.5 hover:shadow-[0_12px_32px_rgba(37,99,235,0.10)] active:scale-[0.99]"
        >
          {likedPlaylist?.cover_url && (
            <img
              src={coverThumb(likedPlaylist.cover_url, 400)}
              alt="我喜欢的音乐"
              decoding="async"
              className="pointer-events-none absolute right-0 top-0 h-full w-1/2 object-cover opacity-25 [mask-image:linear-gradient(to_left,black_30%,transparent_100%)]"
            />
          )}

          <div className="relative z-10 flex items-center gap-2">
            <span className="liquid-glass-pill inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold text-[#F43F5E]">
              <Heart className="h-3.5 w-3.5 fill-current" />
              红心歌单
            </span>
          </div>

          <div className="relative z-10 flex items-end justify-between">
            <div>
              <h2 className="text-2xl font-bold tracking-tight text-[#18181B]">
                我喜欢的音乐
              </h2>
              <p className="mt-1 text-xs text-zinc-500">
                {likedPlaylist
                  ? `共收藏 ${likedPlaylist.track_count} 首心动单曲`
                  : "正在加载你的红心歌单..."}
              </p>
            </div>

            <button
              type="button"
              onClick={(e) => void handlePlayLiked(e)}
              title="播放我喜欢的音乐"
              className="liquid-glass-pill flex h-11 w-11 items-center justify-center rounded-full text-[#2563EB] transition-transform duration-150 hover:scale-105 active:scale-95"
            >
              <Play className="h-4 w-4 translate-x-0.5 fill-current" />
            </button>
          </div>
        </div>
      </section>

      {/* 下方歌单网格悬浮白卡 */}
      <section className="rounded-[24px] border border-[#E6E8EC]/80 bg-white p-6 shadow-[0_4px_24px_rgba(15,23,42,0.04)]">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-base font-semibold tracking-tight text-[#18181B]">
            你的歌单
          </h3>
          <span className="text-xs text-zinc-400">
            共 {otherPlaylists.length} 个歌单
          </span>
        </div>

        {otherPlaylists.length === 0 ? (
          <div className="py-12 text-center text-xs text-zinc-400">
            暂无其他歌单
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-5 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5">
            {otherPlaylists.map((pl) => (
              <div
                key={pl.id}
                onClick={() => void selectPlaylist(pl.id)}
                className="group cursor-pointer"
              >
                <div className="relative mb-2.5 aspect-square overflow-hidden rounded-[18px] bg-zinc-100 shadow-xs transition-all duration-200 group-hover:-translate-y-0.5 group-hover:shadow-md">
                  {pl.cover_url ? (
                    <img
                      src={coverThumb(pl.cover_url, 300)}
                      alt={pl.name}
                      loading="lazy"
                      decoding="async"
                      className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                    />
                  ) : null}
                  <button
                    type="button"
                    onClick={(e) => void handlePlayPlaylist(e, pl.id)}
                    title="播放歌单"
                    className="liquid-glass-pill absolute right-2.5 bottom-2.5 flex h-9 w-9 translate-y-1 items-center justify-center rounded-full text-[#2563EB] opacity-0 transition-all duration-200 group-hover:translate-y-0 group-hover:opacity-100 hover:scale-105 active:scale-95"
                  >
                    <Play className="h-4 w-4 translate-x-0.5 fill-current" />
                  </button>
                </div>
                <div className="truncate text-[13px] font-medium text-[#18181B] group-hover:text-[#2563EB]">
                  {pl.name}
                </div>
                <div className="mt-0.5 text-[11px] text-zinc-400">
                  {pl.track_count} 首
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}

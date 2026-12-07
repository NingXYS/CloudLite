import { X } from "lucide-react";
import { useLibraryStore } from "../stores/useLibraryStore";
import { CommentPanel } from "./CommentPanel";
import { CoverImage } from "./CoverImage";

export function CommentDrawer() {
  const track = useLibraryStore((s) => s.commentDrawerTrack);
  const closeCommentDrawer = useLibraryStore((s) => s.closeCommentDrawer);

  if (!track) return null;

  return (
    <aside className="liquid-glass-popover my-2 mr-4 flex w-96 shrink-0 flex-col overflow-hidden rounded-[24px]">
      <div className="flex h-14 shrink-0 items-center justify-between border-b border-[#E6E8EC]/80 px-4">
        <div className="flex min-w-0 items-center gap-2.5 pr-2">
          <CoverImage
            src={track.cover_url}
            size={80}
            alt={track.name}
            className="h-8 w-8 shrink-0 rounded-lg object-cover"
            placeholderClassName="h-8 w-8 shrink-0 rounded-lg"
          />
          <div className="min-w-0">
            <div className="truncate text-xs font-semibold text-[#18181B]">
              {track.name}
            </div>
            <div className="truncate text-[11px] text-[#6B7280]">
              {track.artists.join(" / ")}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={closeCommentDrawer}
          className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-100 hover:text-[#18181B]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="min-h-0 flex-1">
        <CommentPanel songId={track.id} variant="drawer" />
      </div>
    </aside>
  );
}

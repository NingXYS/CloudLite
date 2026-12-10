import { useLibraryStore } from "../stores/useLibraryStore";
import type { Track } from "../types";

interface TrackMetaLinksProps {
  track: Track;
  showAlbum?: boolean;
  disabled?: boolean;
  onBeforeNavigate?: () => void;
  className?: string;
}

export function TrackMetaLinks({
  track,
  showAlbum = true,
  disabled = false,
  onBeforeNavigate,
  className = "truncate text-xs text-[var(--cl-muted)]",
}: TrackMetaLinksProps) {
  const openArtist = useLibraryStore((s) => s.openArtist);
  const openAlbum = useLibraryStore((s) => s.openAlbum);
  const search = useLibraryStore((s) => s.search);

  const handleArtistClick = (e: React.MouseEvent, name: string, idx: number) => {
    e.stopPropagation();
    if (disabled) return;
    onBeforeNavigate?.();
    const artistId = track.artist_ids?.[idx];
    if (artistId && artistId > 0) {
      void openArtist(artistId);
    } else {
      void search(name, "artist");
    }
  };

  const handleAlbumClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (disabled || !track.album) return;
    onBeforeNavigate?.();
    if (track.album_id && track.album_id > 0) {
      void openAlbum(track.album_id);
    } else {
      void search(track.album, "album");
    }
  };

  if (disabled) {
    return (
      <div className={className}>
        {track.artists.join(" / ")}
        {showAlbum && track.album ? ` · ${track.album}` : ""}
      </div>
    );
  }

  return (
    <div className={className}>
      {track.artists.map((artist, i) => (
        <span key={`${artist}-${i}`}>
          <button
            type="button"
            onClick={(e) => handleArtistClick(e, artist, i)}
            onDoubleClick={(e) => e.stopPropagation()}
            className="transition hover:text-[var(--cl-primary)] hover:underline"
          >
            {artist}
          </button>
          {i < track.artists.length - 1 && <span> / </span>}
        </span>
      ))}
      {showAlbum && track.album && (
        <>
          <span> · </span>
          <button
            type="button"
            onClick={handleAlbumClick}
            onDoubleClick={(e) => e.stopPropagation()}
            className="transition hover:text-[var(--cl-primary)] hover:underline"
          >
            {track.album}
          </button>
        </>
      )}
    </div>
  );
}

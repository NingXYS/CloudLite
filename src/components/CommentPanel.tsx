import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import {
  Flame,
  Loader2,
  MessageSquare,
  Send,
  ThumbsUp,
  Trash2,
  User,
  X,
} from "lucide-react";
import { api } from "../api/tauri";
import { useAuthStore } from "../stores/useAuthStore";
import { usePlayerStore } from "../stores/usePlayerStore";
import type { SongComment } from "../types";
import { formatError } from "../utils/error";
import { CoverImage } from "./CoverImage";

interface CommentPanelProps {
  songId: number;
  variant?: "drawer" | "nowPlaying";
}

function formatCommentTime(comment: SongComment): string {
  if (comment.time_str) return comment.time_str;
  if (!comment.time_ms) return "";
  const d = new Date(comment.time_ms);
  return `${d.getFullYear()}-${(d.getMonth() + 1).toString().padStart(2, "0")}-${d
    .getDate()
    .toString()
    .padStart(2, "0")}`;
}

function dedupeComments(list: SongComment[]): SongComment[] {
  const seen = new Set<number>();
  const out: SongComment[] = [];
  for (const item of list) {
    if (seen.has(item.comment_id)) continue;
    seen.add(item.comment_id);
    out.push(item);
  }
  return out;
}

function CommentComposer({
  songId,
  dark,
  replyTarget,
  onClearReply,
  onSubmitted,
  onNeedReload,
}: {
  songId: number;
  dark: boolean;
  replyTarget: SongComment | null;
  onClearReply: () => void;
  onSubmitted: (created: SongComment, forSongId: number) => void;
  onNeedReload: () => Promise<void>;
}) {
  const pushNotice = usePlayerStore((s) => s.pushNotice);
  const [draft, setDraft] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    setDraft("");
    setSubmitting(false);
  }, [songId]);

  const handleSubmit = async (e?: FormEvent) => {
    e?.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed || submitting) return;
    const targetSongId = songId;
    const targetReply = replyTarget;
    setSubmitting(true);
    try {
      const created = targetReply
        ? await api.replySongComment(targetSongId, targetReply.comment_id, trimmed)
        : await api.postSongComment(targetSongId, trimmed);
      setDraft("");
      onClearReply();
      if (created) {
        onSubmitted(created, targetSongId);
      } else {
        await onNeedReload();
      }
      pushNotice("comment_ok", "评论已发布");
    } catch (err) {
      pushNotice("comment_error", `发布失败：${formatError(err)}`);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      style={
        dark
          ? {
              borderColor: "var(--np-border)",
              backgroundColor: "var(--np-surface)",
            }
          : undefined
      }
      className={`shrink-0 border-t px-3 pt-2.5 ${
        dark
          ? "rounded-2xl pb-3"
          : "border-[var(--cl-hairline)] bg-[var(--cl-glass-card-bg)] pb-3"
      }`}
    >
      {replyTarget && (
        <div
          style={
            dark
              ? {
                  backgroundColor: "var(--np-hover)",
                  color: "var(--np-fg)",
                }
              : undefined
          }
          className={`mb-1.5 flex items-center justify-between rounded-lg px-2.5 py-1 text-[11px] ${
            dark ? "" : "bg-[var(--cl-primary-soft)] text-[var(--cl-primary)]"
          }`}
        >
          <span className="truncate">回复 @{replyTarget.user.nickname}</span>
          <button
            type="button"
            onClick={onClearReply}
            className="ml-2 shrink-0 rounded p-0.5 hover:bg-white/15"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      )}
      <div className="flex items-end gap-2">
        <textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
              e.preventDefault();
              void handleSubmit();
            }
          }}
          placeholder={
            replyTarget
              ? `回复 @${replyTarget.user.nickname}...`
              : "写下你的评论... (Ctrl+Enter 发送)"
          }
          maxLength={140}
          rows={2}
          style={
            dark
              ? {
                  backgroundColor: "var(--np-inset)",
                  borderColor: "var(--np-border)",
                  color: "var(--np-fg)",
                }
              : undefined
          }
          className={
            dark
              ? "min-h-[52px] flex-1 resize-none rounded-xl border px-3 py-2 text-xs placeholder:text-white/40 outline-none focus:border-white/35"
              : "glass-input min-h-[52px] flex-1 resize-none rounded-xl px-3 py-2 text-xs placeholder-[var(--cl-silver)] outline-none"
          }
        />
        <div className="flex flex-col items-end gap-1">
          <span
            className={`font-mono-num text-[10px] ${dark ? "" : "text-[var(--cl-silver)]"}`}
            style={dark ? { color: "var(--np-idle)" } : undefined}
          >
            {draft.length}/140
          </span>
          <button
            type="submit"
            disabled={!draft.trim() || submitting}
            style={
              dark
                ? {
                    backgroundColor: "var(--np-selected)",
                    color: "var(--np-selected-ink)",
                  }
                : undefined
            }
            className={
              dark
                ? "inline-flex h-8 items-center gap-1 rounded-xl px-3 text-xs font-semibold transition active:scale-95 disabled:opacity-45"
                : "glass-cta inline-flex h-8 items-center gap-1 rounded-xl px-3 text-xs font-medium disabled:opacity-50"
            }
          >
            {submitting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Send className="h-3.5 w-3.5" />
            )}
            发送
          </button>
        </div>
      </div>
    </form>
  );
}

export function CommentPanel({ songId, variant = "drawer" }: CommentPanelProps) {
  const currentUid = useAuthStore((s) => s.user?.uid ?? 0);
  const pushNotice = usePlayerStore((s) => s.pushNotice);

  const [hotComments, setHotComments] = useState<SongComment[]>([]);
  const [comments, setComments] = useState<SongComment[]>([]);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [replyTarget, setReplyTarget] = useState<SongComment | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const reqSeqRef = useRef(0);
  const activeSongIdRef = useRef(songId);
  activeSongIdRef.current = songId;

  const loadInitial = useCallback(async () => {
    const seq = ++reqSeqRef.current;
    setLoading(true);
    setLoadingMore(false);
    setError(null);
    setReplyTarget(null);
    setConfirmDeleteId(null);
    try {
      const page = await api.getSongComments(songId, 20, 0, 0);
      if (seq !== reqSeqRef.current) return;
      setHotComments(page.hot_comments);
      setComments(page.comments);
      setTotal(page.total);
      setHasMore(page.has_more);
    } catch (e) {
      if (seq !== reqSeqRef.current) return;
      setError(formatError(e));
    } finally {
      if (seq === reqSeqRef.current) {
        setLoading(false);
      }
    }
  }, [songId]);

  useEffect(() => {
    void loadInitial();
    return () => {
      reqSeqRef.current++;
    };
  }, [loadInitial]);

  const handleLoadMore = async () => {
    if (loadingMore || !hasMore) return;
    const seq = reqSeqRef.current;
    setLoadingMore(true);
    try {
      const lastTime = comments[comments.length - 1]?.time_ms ?? 0;
      const page = await api.getSongComments(songId, 20, comments.length, lastTime);
      if (seq !== reqSeqRef.current) return;
      setComments((prev) => dedupeComments([...prev, ...page.comments]));
      setHasMore(page.has_more);
      setTotal(page.total || total);
    } catch (e) {
      if (seq !== reqSeqRef.current) return;
      pushNotice("comment_error", `加载更多评论失败：${formatError(e)}`);
    } finally {
      if (seq === reqSeqRef.current) {
        setLoadingMore(false);
      }
    }
  };

  const handleCommentSubmitted = useCallback(
    (created: SongComment, forSongId: number) => {
      if (forSongId !== activeSongIdRef.current) return;
      setComments((prev) => dedupeComments([created, ...prev]));
      setTotal((t) => t + 1);
    },
    []
  );

  const handleToggleLike = async (comment: SongComment) => {
    const targetSongId = songId;
    const nextLiked = !comment.liked;
    const patch = (list: SongComment[]) =>
      list.map((c) =>
        c.comment_id === comment.comment_id
          ? {
              ...c,
              liked: nextLiked,
              liked_count: Math.max(0, c.liked_count + (nextLiked ? 1 : -1)),
            }
          : c
      );

    setHotComments((prev) => patch(prev));
    setComments((prev) => patch(prev));

    try {
      await api.likeSongComment(targetSongId, comment.comment_id, nextLiked);
    } catch (err) {
      if (targetSongId === activeSongIdRef.current) {
        const rollback = (list: SongComment[]) =>
          list.map((c) =>
            c.comment_id === comment.comment_id
              ? { ...c, liked: comment.liked, liked_count: comment.liked_count }
              : c
          );
        setHotComments((prev) => rollback(prev));
        setComments((prev) => rollback(prev));
      }
      pushNotice("comment_like_err", `点赞失败：${formatError(err)}`);
    }
  };

  const handleDelete = async (commentId: number) => {
    const targetSongId = songId;
    try {
      await api.deleteSongComment(targetSongId, commentId);
      if (targetSongId === activeSongIdRef.current) {
        setHotComments((prev) => prev.filter((c) => c.comment_id !== commentId));
        setComments((prev) => prev.filter((c) => c.comment_id !== commentId));
        setTotal((t) => Math.max(0, t - 1));
        setConfirmDeleteId(null);
      }
      pushNotice("comment_del", "评论已删除");
    } catch (err) {
      pushNotice("comment_del_err", `删除失败：${formatError(err)}`);
    }
  };

  const dark = variant === "nowPlaying";

  const renderItem = (c: SongComment) => {
    const isMine = currentUid > 0 && c.user.uid === currentUid;
    return (
      <div
        key={c.comment_id}
        style={
          dark
            ? {
                backgroundColor: "var(--np-surface-soft)",
                borderColor: "var(--np-border)",
              }
            : undefined
        }
        className={`rounded-2xl p-3.5 transition ${
          dark
            ? "border hover:bg-white/[0.09]"
            : "hover:bg-[var(--cl-row-hover)]"
        }`}
      >
        <div className="flex items-start gap-2.5">
          <CoverImage
            src={c.user.avatar_url}
            size={64}
            alt={c.user.nickname}
            className="h-8 w-8 shrink-0 rounded-full object-cover"
            placeholderClassName="h-8 w-8 shrink-0 rounded-full"
            fallbackIcon={<User className="h-3.5 w-3.5" />}
          />
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <span
                className={`truncate text-xs font-semibold ${dark ? "" : "text-[var(--cl-ink)]"}`}
                style={dark ? { color: "var(--np-fg)" } : undefined}
              >
                {c.user.nickname}
              </span>
              <span
                className={`shrink-0 text-[10px] ${dark ? "" : "text-[var(--cl-silver)]"}`}
                style={dark ? { color: "var(--np-idle)" } : undefined}
              >
                {formatCommentTime(c)}
                {c.ip_location ? ` · ${c.ip_location}` : ""}
              </span>
            </div>

            <p
              className={`mt-1 whitespace-pre-wrap break-words text-xs leading-relaxed ${
                dark ? "" : "text-[var(--cl-ink)]"
              }`}
              style={dark ? { color: "var(--np-fg)", opacity: 0.92 } : undefined}
            >
              {c.content}
            </p>

            {c.be_replied && (
              <div
                style={
                  dark
                    ? {
                        backgroundColor: "var(--np-inset)",
                        borderColor: "var(--np-border)",
                        color: "var(--np-muted)",
                      }
                    : undefined
                }
                className={`mt-1.5 rounded-xl border px-2.5 py-1.5 text-[11px] ${
                  dark ? "" : "border-[var(--cl-hairline)] bg-[var(--cl-veil)] text-[var(--cl-muted)]"
                }`}
              >
                <span
                  className={`font-medium ${dark ? "" : "text-[var(--cl-ink)]"}`}
                  style={dark ? { color: "var(--np-fg)" } : undefined}
                >
                  @{c.be_replied.user.nickname}：
                </span>
                <span className={c.be_replied.deleted ? "italic opacity-60" : ""}>
                  {c.be_replied.content}
                </span>
              </div>
            )}

            <div
              className={`mt-2 flex items-center gap-3 text-[11px] ${
                dark ? "" : "text-[var(--cl-muted)]"
              }`}
              style={dark ? { color: "var(--np-muted)" } : undefined}
            >
              <button
                type="button"
                onClick={() => void handleToggleLike(c)}
                className={`inline-flex items-center gap-1 transition active:scale-90 ${
                  c.liked
                    ? "font-semibold text-[var(--cl-primary)]"
                    : dark
                      ? "hover:opacity-100 opacity-80"
                      : "hover:text-[var(--cl-ink)]"
                }`}
              >
                <ThumbsUp className={`h-3 w-3 ${c.liked ? "fill-current" : ""}`} />
                <span className="font-mono-num">
                  {c.liked_count > 0 ? c.liked_count : ""}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setReplyTarget(c)}
                className={dark ? "opacity-80 hover:opacity-100" : "hover:text-[var(--cl-primary)]"}
              >
                回复
              </button>

              {isMine &&
                (confirmDeleteId === c.comment_id ? (
                  <span className="inline-flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handleDelete(c.comment_id)}
                      className="font-medium text-[#FB7185] hover:underline"
                    >
                      确认删除
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(null)}
                      className={dark ? "opacity-65 hover:opacity-100" : "text-zinc-400 hover:text-zinc-600"}
                    >
                      取消
                    </button>
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(c.comment_id)}
                    className={`inline-flex items-center gap-0.5 ${
                      dark
                        ? "opacity-65 hover:text-[#FB7185] hover:opacity-100"
                        : "text-zinc-400 hover:text-[#E02D3E]"
                    }`}
                  >
                    <Trash2 className="h-3 w-3" />
                    删除
                  </button>
                ))}
            </div>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex-1 space-y-4 overflow-y-auto px-3 py-2">
        {loading ? (
          <div
            className={`flex h-40 items-center justify-center text-xs ${
              dark ? "" : "text-zinc-500"
            }`}
            style={dark ? { color: "var(--np-muted)" } : undefined}
          >
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            正在加载评论...
          </div>
        ) : error ? (
          <div
            className={`rounded-xl border p-3 text-xs ${
              dark
                ? "border-rose-400/30 bg-rose-500/15 text-rose-200"
                : "border-red-200 bg-red-50/90 text-red-600"
            }`}
          >
            <div>{error}</div>
            <button
              type="button"
              onClick={() => void loadInitial()}
              className={`mt-2 rounded-lg px-2.5 py-1 text-xs font-medium ${
                dark
                  ? "bg-white/15 text-white hover:bg-white/25"
                  : "bg-white text-red-600 shadow-2xs hover:bg-red-100/60"
              }`}
            >
              重试
            </button>
          </div>
        ) : hotComments.length === 0 && comments.length === 0 ? (
          <div
            className={`flex h-40 flex-col items-center justify-center gap-1.5 text-xs ${
              dark ? "" : "text-zinc-400"
            }`}
            style={dark ? { color: "var(--np-muted)" } : undefined}
          >
            <MessageSquare className="h-6 w-6 opacity-45" />
            <span>暂无评论，来抢沙发吧</span>
          </div>
        ) : (
          <>
            {hotComments.length > 0 && (
              <div>
                <div
                  className={`mb-2 flex items-center gap-1.5 px-2 text-xs font-semibold ${
                    dark ? "text-[#FB7185]" : "text-[#E02D3E]"
                  }`}
                >
                  <Flame className="h-3.5 w-3.5" />
                  精彩评论
                </div>
                <div className="space-y-2">{hotComments.map(renderItem)}</div>
              </div>
            )}

            <div>
              <div
                className={`mb-2 px-2 text-xs font-semibold ${
                  dark ? "" : "text-zinc-500"
                }`}
                style={dark ? { color: "var(--np-muted)" } : undefined}
              >
                最新评论 ({total})
              </div>
              <div className="space-y-2">{comments.map(renderItem)}</div>
            </div>

            {hasMore && (
              <div className="py-2 text-center">
                <button
                  type="button"
                  disabled={loadingMore}
                  onClick={() => void handleLoadMore()}
                  className={
                    dark
                      ? "np-glass-btn rounded-full px-4 py-1.5 text-xs font-medium disabled:opacity-50"
                      : "liquid-glass-pill rounded-full px-4 py-1.5 text-xs font-medium text-[var(--cl-ink)] disabled:opacity-50"
                  }
                >
                  {loadingMore ? "加载中..." : "加载更多评论"}
                </button>
              </div>
            )}
          </>
        )}
      </div>

      {/* 底部发表/回复输入框（独立组件，输入时不触发评论列表重渲染） */}
      <CommentComposer
        songId={songId}
        dark={dark}
        replyTarget={replyTarget}
        onClearReply={() => setReplyTarget(null)}
        onSubmitted={handleCommentSubmitted}
        onNeedReload={loadInitial}
      />
    </div>
  );
}

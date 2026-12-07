import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Music2 } from "lucide-react";
import { useNetworkStore } from "../stores/useNetworkStore";
import { coverThumb } from "../utils/image";

interface CoverImageProps {
  src?: string | null;
  size: number;
  alt: string;
  className?: string;
  placeholderClassName?: string;
  style?: CSSProperties;
  loading?: "lazy" | "eager";
  decoding?: "async" | "sync" | "auto";
  ariaHidden?: boolean;
  fallbackIcon?: ReactNode;
}

const RETRY_DELAYS_MS = [800, 2000];

export function CoverImage({
  src,
  size,
  alt,
  className = "",
  placeholderClassName,
  style,
  loading = "lazy",
  decoding = "async",
  ariaHidden,
  fallbackIcon,
}: CoverImageProps) {
  const isOnline = useNetworkStore((s) => s.isOnline);
  const reconnectTick = useNetworkStore((s) => s.reconnectTick);

  const [status, setStatus] = useState<"loading" | "loaded" | "retrying" | "failed">("loading");
  const [attempt, setAttempt] = useState(0);
  const [reloadSeq, setReloadSeq] = useState(0);

  const prevSrcRef = useRef(src);
  const prevTickRef = useRef(reconnectTick);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (prevSrcRef.current !== src) {
      prevSrcRef.current = src;
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      setAttempt(0);
      setReloadSeq(0);
      setStatus("loading");
    }
  }, [src]);

  useEffect(() => {
    if (reconnectTick !== prevTickRef.current) {
      prevTickRef.current = reconnectTick;
      if (src && status !== "loaded") {
        if (timerRef.current) {
          clearTimeout(timerRef.current);
          timerRef.current = null;
        }
        setAttempt(0);
        setStatus("loading");
        setReloadSeq((s) => s + 1);
      }
    }
  }, [reconnectTick, status, src]);

  useEffect(() => {
    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
    };
  }, []);

  if (!src || status === "retrying" || status === "failed") {
    return (
      <div
        aria-hidden={ariaHidden}
        style={style}
        className={`flex items-center justify-center bg-zinc-100 text-zinc-300 ${
          placeholderClassName ?? className
        }`}
      >
        {fallbackIcon ?? <Music2 className="h-4 w-4" />}
      </div>
    );
  }

  const handleError = () => {
    if (isOnline && attempt < RETRY_DELAYS_MS.length) {
      const delay = RETRY_DELAYS_MS[attempt];
      const nextAttempt = attempt + 1;
      if (timerRef.current) clearTimeout(timerRef.current);
      setStatus("retrying");
      timerRef.current = setTimeout(() => {
        setAttempt(nextAttempt);
        setReloadSeq((s) => s + 1);
        setStatus("loading");
      }, delay);
    } else {
      setStatus("failed");
    }
  };

  return (
    <img
      key={`${src}-${reloadSeq}`}
      src={coverThumb(src, size, reloadSeq)}
      alt={alt}
      loading={loading}
      decoding={decoding}
      referrerPolicy="no-referrer"
      aria-hidden={ariaHidden}
      style={style}
      onLoad={() => setStatus("loaded")}
      onError={handleError}
      className={className}
    />
  );
}

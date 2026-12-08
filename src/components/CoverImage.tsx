import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Music2 } from "lucide-react";
import { useNetworkStore } from "../stores/useNetworkStore";
import { coverThumb } from "../utils/image";
import {
  evictCachedCover,
  getCachedCoverUrl,
  rememberLoadedCover,
} from "../utils/imageCache";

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
  deferMs?: number;
}

const RETRY_DELAYS_MS = [600, 1500, 3000];

export function CoverImage({
  src,
  size,
  alt,
  className = "",
  placeholderClassName,
  style,
  loading = "eager",
  decoding = "auto",
  ariaHidden,
  fallbackIcon,
  deferMs = 0,
}: CoverImageProps) {
  const isOnline = useNetworkStore((s) => s.isOnline);
  const reconnectTick = useNetworkStore((s) => s.reconnectTick);

  const cachedUrl = src ? getCachedCoverUrl(src, size) : null;
  const [attempt, setAttempt] = useState(0);
  const [retryKey, setRetryKey] = useState(0);
  const [failed, setFailed] = useState(!src);
  const [deferReady, setDeferReady] = useState(
    deferMs <= 0 || Boolean(cachedUrl)
  );

  const prevSrcSizeRef = useRef(`${src ?? ""}|${size}`);
  const prevTickRef = useRef(reconnectTick);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const curKey = `${src ?? ""}|${size}`;
    if (prevSrcSizeRef.current !== curKey) {
      prevSrcSizeRef.current = curKey;
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      setAttempt(0);
      setRetryKey(0);
      setFailed(!src);
      setDeferReady(deferMs <= 0 || Boolean(src && getCachedCoverUrl(src, size)));
    }
  }, [src, size, deferMs]);

  useEffect(() => {
    if (!src || deferReady || deferMs <= 0) return;
    const t = setTimeout(() => {
      setDeferReady(true);
    }, deferMs);
    return () => clearTimeout(t);
  }, [src, deferReady, deferMs]);

  useEffect(() => {
    if (reconnectTick !== prevTickRef.current) {
      prevTickRef.current = reconnectTick;
      if (src && failed) {
        if (timerRef.current) {
          clearTimeout(timerRef.current);
          timerRef.current = null;
        }
        setAttempt(0);
        setFailed(false);
        setRetryKey((k) => k + 1);
      }
    }
  }, [reconnectTick, failed, src]);

  useEffect(() => {
    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
    };
  }, []);

  if (!src || failed) {
    if (ariaHidden && !placeholderClassName) {
      return null;
    }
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

  if (!deferReady) {
    if (!placeholderClassName) {
      return null;
    }
    return (
      <div
        aria-hidden={ariaHidden}
        style={style}
        className={`bg-zinc-100 ${placeholderClassName}`}
      />
    );
  }

  const imgUrl = cachedUrl ?? coverThumb(src, size, attempt);

  const handleLoad = () => {
    rememberLoadedCover(src, size, imgUrl);
  };

  const handleError = () => {
    if (cachedUrl) {
      evictCachedCover(src, size);
    }
    if (isOnline && attempt < RETRY_DELAYS_MS.length) {
      const delay = RETRY_DELAYS_MS[attempt];
      const nextAttempt = attempt + 1;
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => {
        setAttempt(nextAttempt);
        setRetryKey((k) => k + 1);
      }, delay);
    } else {
      setFailed(true);
    }
  };

  return (
    <img
      key={`${src}-${size}-${retryKey}`}
      src={imgUrl}
      alt={alt}
      loading={loading}
      decoding={decoding}
      referrerPolicy="no-referrer"
      aria-hidden={ariaHidden}
      style={style}
      onLoad={handleLoad}
      onError={handleError}
      className={className}
    />
  );
}

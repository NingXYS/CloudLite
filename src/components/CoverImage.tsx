import {
  memo,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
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

const RETRY_DELAYS_MS = [350, 900, 2000];

export const CoverImage = memo(function CoverImage({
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
  const [retrying, setRetrying] = useState(false);
  const [loaded, setLoaded] = useState(() => Boolean(cachedUrl));
  const [deferReady, setDeferReady] = useState(
    deferMs <= 0 || Boolean(cachedUrl)
  );

  const imgRef = useRef<HTMLImageElement | null>(null);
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
      const nextCached = src ? getCachedCoverUrl(src, size) : null;
      setAttempt(0);
      setRetryKey(0);
      setFailed(!src);
      setRetrying(false);
      setLoaded(Boolean(nextCached));
      setDeferReady(deferMs <= 0 || Boolean(nextCached));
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
        setRetrying(false);
        setLoaded(false);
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

  const imgUrl = src ? cachedUrl ?? coverThumb(src, size, attempt) : "";

  // 若图片已同步命中 WebKitGTK MemoryCache，首帧直接可见无需渐入
  useLayoutEffect(() => {
    const el = imgRef.current;
    if (el && el.complete && el.naturalWidth > 0 && !loaded) {
      setLoaded(true);
      if (src && imgUrl) {
        rememberLoadedCover(src, size, imgUrl);
      }
    }
  }, [imgUrl, loaded, src, size]);

  if (!src || failed) {
    if (ariaHidden && !placeholderClassName) {
      return null;
    }
    return (
      <div
        aria-hidden={ariaHidden}
        style={style}
        className={`flex items-center justify-center bg-black/[0.04] text-[var(--cl-silver)] dark:bg-white/[0.08] ${
          placeholderClassName ?? className
        }`}
      >
        {fallbackIcon ?? <Music2 className="h-4 w-4" />}
      </div>
    );
  }

  // 延迟挂载或正在静默等待重试期间，绝不保留破损 <img>，彻底杜绝 WebKitGTK 蓝色 [?] 图标与 alt 文本外露
  if (!deferReady || retrying) {
    if (!placeholderClassName) {
      return null;
    }
    return (
      <div
        aria-hidden={ariaHidden}
        style={style}
        className={`bg-black/[0.05] dark:bg-white/[0.08] ${placeholderClassName}`}
      />
    );
  }

  const handleLoad = () => {
    setLoaded(true);
    rememberLoadedCover(src, size, imgUrl);
  };

  const handleError = () => {
    setLoaded(false);
    if (cachedUrl) {
      evictCachedCover(src, size);
    }
    if (isOnline && attempt < RETRY_DELAYS_MS.length) {
      const delay = RETRY_DELAYS_MS[attempt];
      const nextAttempt = attempt + 1;
      setRetrying(true);
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => {
        setAttempt(nextAttempt);
        setRetryKey((k) => k + 1);
        setRetrying(false);
      }, delay);
    } else {
      setFailed(true);
    }
  };

  const hasCustomTransition = /\btransition(?:-[\w[\],]+)?\b/.test(className);
  const transitionClass = hasCustomTransition ? "" : "transition-opacity duration-150";
  const visibilityClass = loaded ? "" : "opacity-0";

  return (
    <img
      ref={imgRef}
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
      className={`${className} ${transitionClass} ${visibilityClass}`.trim()}
    />
  );
});

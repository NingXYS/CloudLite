import { coverThumb } from "./image";

const MAX_SMALL_CACHE_ENTRIES = 240;
const MAX_LARGE_CACHE_ENTRIES = 24;
const SMALL_SIZE_THRESHOLD = 128;
const MAX_PREFETCH_BATCH = 12;

interface CachedEntry {
  resolvedUrl: string;
  img: HTMLImageElement;
  src: string;
  size: number;
}

const smallCache = new Map<string, CachedEntry>();
const largeCache = new Map<string, CachedEntry>();
const cachedSizesBySrc = new Map<string, Set<number>>();
const inflightPrefetch = new Set<string>();

function makeKey(src: string, size: number): string {
  return `${src}|${size}`;
}

function cacheBucket(size: number): Map<string, CachedEntry> {
  return size <= SMALL_SIZE_THRESHOLD ? smallCache : largeCache;
}

function bucketLimit(size: number): number {
  return size <= SMALL_SIZE_THRESHOLD
    ? MAX_SMALL_CACHE_ENTRIES
    : MAX_LARGE_CACHE_ENTRIES;
}

function setCached(cacheKey: string, entry: CachedEntry): void {
  const bucket = cacheBucket(entry.size);
  const limit = bucketLimit(entry.size);

  if (bucket.has(cacheKey)) {
    bucket.delete(cacheKey);
  }
  bucket.set(cacheKey, entry);

  let sizes = cachedSizesBySrc.get(entry.src);
  if (!sizes) {
    sizes = new Set<number>();
    cachedSizesBySrc.set(entry.src, sizes);
  }
  sizes.add(entry.size);

  while (bucket.size > limit) {
    const oldestKey = bucket.keys().next().value;
    if (oldestKey === undefined) break;
    const evicted = bucket.get(oldestKey);
    bucket.delete(oldestKey);
    if (evicted) {
      const s = cachedSizesBySrc.get(evicted.src);
      if (s) {
        s.delete(evicted.size);
        if (s.size === 0) cachedSizesBySrc.delete(evicted.src);
      }
    }
  }
}

export function getCachedCoverUrl(src: string, size: number): string | null {
  if (!src) return null;
  const exactKey = makeKey(src, size);
  const bucket = cacheBucket(size);
  const exact = bucket.get(exactKey);
  if (exact) {
    bucket.delete(exactKey);
    bucket.set(exactKey, exact);
    return exact.resolvedUrl;
  }

  const sizes = cachedSizesBySrc.get(src);
  if (!sizes || sizes.size === 0) return null;
  let bestSize = Infinity;
  for (const s of sizes) {
    if (s >= size && s < bestSize) {
      bestSize = s;
    }
  }
  if (!Number.isFinite(bestSize)) return null;

  const fallbackBucket = cacheBucket(bestSize);
  const fallbackKey = makeKey(src, bestSize);
  const fallback = fallbackBucket.get(fallbackKey);
  if (!fallback) return null;
  fallbackBucket.delete(fallbackKey);
  fallbackBucket.set(fallbackKey, fallback);
  return fallback.resolvedUrl;
}

export function evictCachedCover(src: string, size: number): void {
  if (!src) return;
  cacheBucket(size).delete(makeKey(src, size));
  const sizes = cachedSizesBySrc.get(src);
  if (sizes) {
    sizes.delete(size);
    if (sizes.size === 0) cachedSizesBySrc.delete(src);
  }
}

export function rememberLoadedCover(
  src: string,
  size: number,
  resolvedUrl: string
): void {
  if (!src || !resolvedUrl) return;
  const cacheKey = makeKey(src, size);
  const bucket = cacheBucket(size);
  const existing = bucket.get(cacheKey);
  if (existing) {
    bucket.delete(cacheKey);
    bucket.set(cacheKey, existing);
    return;
  }
  // Pin in WebKitGTK MemoryCache so unmounted virtualized rows retain decoded covers
  const img = new Image();
  img.referrerPolicy = "no-referrer";
  img.src = resolvedUrl;
  setCached(cacheKey, { resolvedUrl, img, src, size });
}

export function prefetchCovers(urls: readonly string[], size: number): void {
  const unique: string[] = [];
  const seen = new Set<string>();
  for (const raw of urls) {
    if (!raw || seen.has(raw)) continue;
    seen.add(raw);
    if (getCachedCoverUrl(raw, size) !== null) continue;
    const cacheKey = makeKey(raw, size);
    if (inflightPrefetch.has(cacheKey)) continue;
    unique.push(raw);
    if (unique.length >= MAX_PREFETCH_BATCH) break;
  }

  for (const src of unique) {
    const cacheKey = makeKey(src, size);
    const resolvedUrl = coverThumb(src, size, 0);
    if (!resolvedUrl) continue;
    inflightPrefetch.add(cacheKey);

    const img = new Image();
    img.referrerPolicy = "no-referrer";
    img.decoding = "async";
    img.onload = () => {
      img.onload = null;
      img.onerror = null;
      inflightPrefetch.delete(cacheKey);
      setCached(cacheKey, { resolvedUrl, img, src, size });
    };
    img.onerror = () => {
      img.onload = null;
      img.onerror = null;
      inflightPrefetch.delete(cacheKey);
    };
    img.src = resolvedUrl;
  }
}

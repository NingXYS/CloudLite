import type { SVGProps } from "react";

type IconProps = SVGProps<SVGSVGElement>;

/** 网易云风格喜欢红心：未喜欢时为细线轮廓，喜欢后为饱满实心 */
export function NcmHeartIcon({
  filled = false,
  ...props
}: IconProps & { filled?: boolean }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <path
        d="M12 20.2C11.7 20.2 11.4 20.08 11.18 19.88C6.02 15.22 3 12.48 3 8.85C3 5.95 5.26 3.75 8.1 3.75C9.74 3.75 11.24 4.53 12 5.75C12.76 4.53 14.26 3.75 15.9 3.75C18.74 3.75 21 5.95 21 8.85C21 12.48 17.98 15.22 12.82 19.88C12.6 20.08 12.3 20.2 12 20.2Z"
        fill={filled ? "currentColor" : "none"}
        stroke="currentColor"
        strokeWidth={filled ? 1.2 : 1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** 网易云手机版风格评论气泡（圆角气泡 + 两条细横线） */
export function NcmCommentIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <path
        d="M12 3.75C7.17 3.75 3.25 7.25 3.25 11.56C3.25 13.73 4.24 15.69 5.85 17.1C5.7 18.23 5.18 19.44 4.56 20.25C6.17 20.11 7.77 19.55 8.98 18.79C9.93 19.16 10.95 19.37 12 19.37C16.83 19.37 20.75 15.87 20.75 11.56C20.75 7.25 16.83 3.75 12 3.75Z"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M8.75 10.4H15.25M8.75 13.4H13.1"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** 网易云手机版风格收藏到歌单（顶部叠层线 + 圆角方框 + 加号） */
export function NcmCollectIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <path
        d="M7.5 4.25H16.5"
        stroke="currentColor"
        strokeWidth="1.65"
        strokeLinecap="round"
      />
      <rect
        x="4.25"
        y="7.25"
        width="15.5"
        height="12.75"
        rx="3.25"
        stroke="currentColor"
        strokeWidth="1.7"
      />
      <path
        d="M12 10.75V16.5M9.125 13.625H14.875"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** 网易云手机版风格播放队列（左上小三角 + 三条横线） */
export function NcmQueueIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <path
        d="M4.5 5.4L8.6 7.8L4.5 10.2V5.4Z"
        fill="currentColor"
      />
      <path
        d="M11.5 7.8H19.75M4.5 13.2H19.75M4.5 18.2H19.75"
        stroke="currentColor"
        strokeWidth="1.85"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** 网易云风格列表循环 */
export function NcmLoopIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <path
        d="M17.2 5.2L19.8 7.6L17.2 10"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M4.5 11.4V10.1C4.5 8.72 5.62 7.6 7 7.6H19.4"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
      <path
        d="M6.8 18.8L4.2 16.4L6.8 14"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M19.5 12.6V13.9C19.5 15.28 18.38 16.4 17 16.4H4.6"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** 网易云风格单曲循环 */
export function NcmLoopOneIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <path
        d="M17.2 5.2L19.8 7.6L17.2 10"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M4.5 11.4V10.1C4.5 8.72 5.62 7.6 7 7.6H19.4"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
      <path
        d="M6.8 18.8L4.2 16.4L6.8 14"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M19.5 12.6V13.9C19.5 15.28 18.38 16.4 17 16.4H4.6"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
      <path
        d="M11.3 10.6L12.3 9.8V14.3"
        stroke="currentColor"
        strokeWidth="1.65"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** 网易云风格随机播放 */
export function NcmShuffleIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <path
        d="M17.4 5.4L19.8 7.6L17.4 9.8"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M17.4 14.2L19.8 16.4L17.4 18.6"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M4.5 7.6H8.1C9.55 7.6 10.45 8.4 11.45 10.05L13.15 13.05C14.15 14.7 15.1 16.4 16.85 16.4H19.4"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
      <path
        d="M4.5 16.4H8.1C9.4 16.4 10.25 15.75 11.05 14.45M13.5 9.85C14.35 8.4 15.25 7.6 16.85 7.6H19.4"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** 网易云风格上一首 */
export function NcmPrevIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <rect x="4.5" y="5.5" width="2.4" height="13" rx="1.2" fill="currentColor" />
      <path
        d="M18.6 6.26C18.6 5.44 17.68 4.96 17 5.42L8.45 11.16C7.86 11.56 7.86 12.44 8.45 12.84L17 18.58C17.68 19.04 18.6 18.56 18.6 17.74V6.26Z"
        fill="currentColor"
      />
    </svg>
  );
}

/** 网易云风格下一首 */
export function NcmNextIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <rect x="17.1" y="5.5" width="2.4" height="13" rx="1.2" fill="currentColor" />
      <path
        d="M5.4 6.26C5.4 5.44 6.32 4.96 7 5.42L15.55 11.16C16.14 11.56 16.14 12.44 15.55 12.84L7 18.58C6.32 19.04 5.4 18.56 5.4 17.74V6.26Z"
        fill="currentColor"
      />
    </svg>
  );
}

/** 网易云风格圆角播放三角 */
export function NcmPlayIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 28 28" fill="none" aria-hidden="true" {...props}>
      <path
        d="M8.5 5.42C8.5 4.24 9.79 3.51 10.8 4.12L23.18 11.7C24.13 12.29 24.13 13.71 23.18 14.3L10.8 21.88C9.79 22.49 8.5 21.76 8.5 20.58V5.42Z"
        fill="currentColor"
      />
    </svg>
  );
}

/** 网易云风格双竖条暂停 */
export function NcmPauseIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 28 28" fill="none" aria-hidden="true" {...props}>
      <rect x="6.5" y="4.5" width="5.2" height="19" rx="2" fill="currentColor" />
      <rect x="16.3" y="4.5" width="5.2" height="19" rx="2" fill="currentColor" />
    </svg>
  );
}

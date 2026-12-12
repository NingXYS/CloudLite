import { useCallback, useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import { RefreshCw, Smartphone } from "lucide-react";
import { api } from "../api/tauri";
import { useAuthStore } from "../stores/useAuthStore";
import type { QrPollStatus } from "../types";

export function AuthModal() {
  const setAuthenticated = useAuthStore((s) => s.setAuthenticated);
  const [qrDataUrl, setQrDataUrl] = useState<string>("");
  const [status, setStatus] = useState<QrPollStatus>("waiting");
  const [scanNickname, setScanNickname] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);
  const mountedRef = useRef(true);
  const flowSeqRef = useRef(0);

  const clearPollTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const startQrFlow = useCallback(async () => {
    clearPollTimer();
    const mySeq = ++flowSeqRef.current;
    setError(null);
    setStatus("waiting");
    setScanNickname(null);

    try {
      const { unikey, qr_url } = await api.authQrCreate();
      if (!mountedRef.current || mySeq !== flowSeqRef.current) return;
      const dataUrl = await QRCode.toDataURL(qr_url, {
        width: 220,
        margin: 2,
        color: { dark: "#14171f", light: "#ffffff" },
      });
      if (!mountedRef.current || mySeq !== flowSeqRef.current) return;
      setQrDataUrl(dataUrl);

      const pollOnce = async () => {
        if (!mountedRef.current || mySeq !== flowSeqRef.current) return;
        try {
          const res = await api.authQrPoll(unikey);
          if (!mountedRef.current || mySeq !== flowSeqRef.current) return;
          setStatus(res.status);
          if (res.nickname) setScanNickname(res.nickname);
          if (res.status === "authorized" && res.user) {
            clearPollTimer();
            setAuthenticated(res.user);
            return;
          }
          if (res.status === "expired") {
            clearPollTimer();
            return;
          }
        } catch (e) {
          if (!mountedRef.current || mySeq !== flowSeqRef.current) return;
          setError(String(e));
        }
        if (mountedRef.current && mySeq === flowSeqRef.current) {
          timerRef.current = window.setTimeout(() => {
            void pollOnce();
          }, 2000);
        }
      };

      timerRef.current = window.setTimeout(() => {
        void pollOnce();
      }, 2000);
    } catch (e) {
      if (!mountedRef.current || mySeq !== flowSeqRef.current) return;
      setError(String(e));
    }
  }, [clearPollTimer, setAuthenticated]);

  useEffect(() => {
    mountedRef.current = true;
    void startQrFlow();
    return () => {
      mountedRef.current = false;
      flowSeqRef.current++;
      clearPollTimer();
    };
  }, [startQrFlow, clearPollTimer]);

  return (
    <div className="flex h-full w-full items-center justify-center px-4">
      <div className="glass-island w-[380px] rounded-[28px] p-8">
        <div className="mb-6 text-center">
          <div className="glass-cta mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl">
            <Smartphone className="h-5 w-5" />
          </div>
          <h1 className="text-lg font-bold tracking-tight text-[var(--cl-ink)]">
            扫码登录 CloudLite
          </h1>
          <p className="mt-1 text-xs text-[var(--cl-muted)]">
            请使用网易云音乐手机 App 扫描下方二维码
          </p>
        </div>

        <div className="relative mx-auto flex h-[220px] w-[220px] items-center justify-center overflow-hidden rounded-2xl border border-white/70 bg-white shadow-sm">
          {qrDataUrl ? (
            <img src={qrDataUrl} alt="登录二维码" className="h-full w-full" />
          ) : (
            <span className="text-xs text-zinc-400">正在生成二维码...</span>
          )}

          {status === "expired" && (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-white/92 backdrop-blur-xs">
              <p className="mb-2 text-xs font-medium text-zinc-700">二维码已过期</p>
              <button
                onClick={() => void startQrFlow()}
                className="glass-cta inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-medium"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                刷新二维码
              </button>
            </div>
          )}

          {status === "scanned" && (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-white/92 px-4 text-center backdrop-blur-xs">
              <p className="text-sm font-medium text-[#E02D3E]">已扫码</p>
              <p className="mt-1 text-xs text-zinc-600">
                {scanNickname ? `${scanNickname}，` : ""}请在手机上点击「确认登录」
              </p>
            </div>
          )}
        </div>

        {error && (
          <p className="mt-4 rounded-xl border border-[var(--cl-primary-border)] bg-[var(--cl-primary-soft)] px-3 py-2 text-center text-xs text-[var(--cl-primary)]">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}

import { useEffect, useRef, useState } from "react";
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

  const startQrFlow = async () => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    setError(null);
    setStatus("waiting");
    setScanNickname(null);

    try {
      const { unikey, qr_url } = await api.authQrCreate();
      const dataUrl = await QRCode.toDataURL(qr_url, {
        width: 220,
        margin: 2,
        color: { dark: "#18181b", light: "#ffffff" },
      });
      setQrDataUrl(dataUrl);

      timerRef.current = window.setInterval(async () => {
        try {
          const res = await api.authQrPoll(unikey);
          setStatus(res.status);
          if (res.nickname) setScanNickname(res.nickname);
          if (res.status === "authorized" && res.user) {
            if (timerRef.current) window.clearInterval(timerRef.current);
            setAuthenticated(res.user);
          } else if (res.status === "expired") {
            if (timerRef.current) window.clearInterval(timerRef.current);
          }
        } catch (e) {
          setError(String(e));
        }
      }, 2000);
    } catch (e) {
      setError(String(e));
    }
  };

  useEffect(() => {
    void startQrFlow();
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
    };
  }, []);

  return (
    <div className="flex h-full w-full items-center justify-center bg-[#F3F4F6]">
      <div className="w-[380px] rounded-[28px] border border-[#E6E8EC] bg-white p-8 shadow-[0_12px_40px_rgba(15,23,42,0.06)]">
        <div className="mb-6 text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#E02D3E] text-white shadow-md shadow-[#E02D3E]/25">
            <Smartphone className="h-5 w-5" />
          </div>
          <h1 className="text-lg font-bold tracking-tight text-[#18181B]">
            扫码登录 CloudLite
          </h1>
          <p className="mt-1 text-xs text-zinc-500">
            请使用网易云音乐手机 App 扫描下方二维码
          </p>
        </div>

        <div className="relative mx-auto flex h-[220px] w-[220px] items-center justify-center overflow-hidden rounded-xl border border-zinc-200 bg-white">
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
                className="inline-flex items-center gap-1.5 rounded-full bg-[#E02D3E] px-4 py-1.5 text-xs font-medium text-white hover:bg-[#c82333]"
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
          <p className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-center text-xs text-red-600">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}

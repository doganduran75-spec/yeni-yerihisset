"use client";
// "Tekrar gönder" düğmeleri için geri sayım (kullanıcı 2026-12-07): e-posta gidince düğme 60 sn kapanır, kalan süre yazar.
// Sunucuda da aynı kural var (src/lib/mail-cooldown.ts).
import { useCallback, useEffect, useState } from "react";
import { MAIL_COOLDOWN_SEC } from "@/lib/mail-cooldown";

export function useCooldown(seconds: number = MAIL_COOLDOWN_SEC) {
  const [until, setUntil] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!until) return;
    const t = setInterval(() => {
      const n = Date.now();
      setNow(n);
      if (n >= until) { setUntil(0); clearInterval(t); }
    }, 1000);
    return () => clearInterval(t);
  }, [until]);
  const start = useCallback(() => { const n = Date.now(); setNow(n); setUntil(n + seconds * 1000); }, [seconds]);
  const left = until ? Math.max(0, Math.ceil((until - now) / 1000)) : 0;
  return { left, start, label: left ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}` : "" };
}

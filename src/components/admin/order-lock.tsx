"use client";

// SİPARİŞ KİLİDİ (kullanıcı 2026-12-23: "paket hazır dediğimde arka planda fatura kesmeye çalışırken sipariş statüleri
// değiştirilebiliyor … yapılan işleme ait bir bilgilendirme göstererek diğer butonları pasif yapmalı. bu o ekrandaki tüm
// butonlar için geçerli"). Sipariş başına tek işlem: biri sürerken ne yapıldığı şeritte yazar, sipariş detayındaki her şey
// pasiftir. Kilit sayfada durur (panel bileşeninde değil) → detay kapatılıp açılsa da işlem bitene kadar sürer.
import { createContext, useCallback, useContext, useMemo, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { siteAlert } from "@/components/ui/site-dialog";

type OrderLock = {
  /** sipariş id → süren işlemin adı */
  running: Record<string, string>;
  /** Kilitle; sipariş zaten işlemdeyse false (çift tıklama) */
  start: (id: string, label: string) => boolean;
  stop: (id: string) => void;
};

export const OrderLockContext = createContext<OrderLock | null>(null);

export function useOrderLock(): OrderLock {
  const [running, setRunning] = useState<Record<string, string>>({});
  const ids = useRef(new Set<string>()); // state beklemeden: aynı anda ikinci tıklama da görülür
  const start = useCallback((id: string, label: string) => {
    if (ids.current.has(id)) {
      siteAlert({ message: "Bu siparişte süren bir işlem var — bitince tekrar dene.", tone: "danger" }); // sessizce yutulmasın
      return false;
    }
    ids.current.add(id);
    setRunning((p) => ({ ...p, [id]: label }));
    return true;
  }, []);
  const stop = useCallback((id: string) => {
    ids.current.delete(id);
    setRunning((p) => { const n = { ...p }; delete n[id]; return n; });
  }, []);
  return useMemo(() => ({ running, start, stop }), [running, start, stop]);
}

/** Sipariş panellerindeki "busy" durumu, ortak kilide bağlı (kilit yoksa kendi durumu). setBusy(true, "ne yapılıyor") */
export function useOrderBusy(orderId: string, label: string): [boolean, (on: boolean, label?: string) => void] {
  const lock = useContext(OrderLockContext);
  const [own, setOwn] = useState(false);
  const mine = useRef(false); // yalnız kendi başlattığı kilidi açar (başka işlemin kilidini değil)
  const set = (on: boolean, l?: string) => {
    if (!lock) return setOwn(on);
    if (on) mine.current = lock.start(orderId, l || label);
    else if (mine.current) { mine.current = false; lock.stop(orderId); }
  };
  return [lock ? !!lock.running[orderId] : own, set];
}

export function OrderLockBanner({ label }: { label?: string }) {
  if (!label) return null;
  return (
    <div role="status" data-order-lock className="sticky top-0 z-20 flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 shadow-md">
      <Loader2 size={18} className="mt-0.5 shrink-0 animate-spin text-amber-700" />
      <div>
        <p className="text-sm font-bold text-amber-900">{label}…</p>
        <p className="text-xs text-amber-800">Bitene kadar bu siparişin diğer düğmeleri kapalı.</p>
      </div>
    </div>
  );
}

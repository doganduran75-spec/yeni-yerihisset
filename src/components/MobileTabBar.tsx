"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Home, Store, Search, Gift, User, X } from "lucide-react";
import SegmentChooser from "@/components/SegmentChooser";
import type { SegmentCovers } from "@/lib/segment-covers";
import { useSectionFlags } from "@/lib/section-flags-client";

// Mobil alt sekme çubuğu (app hissi). Yalnız mobilde; masaüstünde gizli.
// DESIGN.md yeşili (#588E28) + Plus Jakarta Sans etiketler.
const TABS = [
  { href: "/", label: "Ana Sayfa", icon: Home, match: (p: string) => p === "/" },
  { href: "/magaza", label: "Mağaza", icon: Store, match: (p: string) => p.startsWith("/magaza") || p.startsWith("/sezon") || p.startsWith("/products") || p.startsWith("/kategori") || p.startsWith("/marka") },
  { href: "/ara", label: "Arama", icon: Search, match: (p: string) => p.startsWith("/ara") },
  { href: "/firsatlar", label: "Fırsatlar", icon: Gift, match: (p: string) => p.startsWith("/firsatlar") },
  { href: "/account", label: "Profil", icon: User, match: (p: string) => p.startsWith("/account") },
];

export default function MobileTabBar() {
  const pathname = usePathname() || "/";
  const flags = useSectionFlags(); // Fırsatlar kapalıysa sekme yok (2026-11-15)
  const tabs = TABS.filter((t) => t.href !== "/firsatlar" || flags.deals);
  // Mağaza: hangi mağaza? Alttan açılan panel (Yetişkin / 0–4 Yaş İlkadım) — kullanıcı kararı 2026-10-18
  const [shopOpen, setShopOpen] = useState(false);
  useEffect(() => { setShopOpen(false); }, [pathname]); // eslint-disable-line react-hooks/set-state-in-effect
  // Panel görselli (kullanıcı 2026-12-06): kart görselleri panel ilk açıldığında bir kez alınır (/api/segment-covers, 60 sn önbellek)
  const [covers, setCovers] = useState<SegmentCovers>({});
  const coversAsked = useRef(false);
  useEffect(() => {
    if (!shopOpen || coversAsked.current) return;
    coversAsked.current = true;
    fetch("/api/segment-covers").then((r) => (r.ok ? r.json() : {})).then((d) => setCovers(d || {})).catch(() => {});
  }, [shopOpen]);
  // Klavye açıkken (yazı kutusu odakta) alt menü gizlenir: iOS'ta sabit alt çubuk klavyenin üstüne çıkıp formu kapatıyordu
  // (ziyaretçi videosu 2026-11-29 — giriş ve adres formu). body[data-typing] → globals.css gizler.
  useEffect(() => {
    const isField = (el: EventTarget | null) => {
      const e = el as HTMLElement | null;
      if (!e || !e.tagName) return false;
      if (e.isContentEditable || e.tagName === "TEXTAREA" || e.tagName === "SELECT") return true;
      if (e.tagName !== "INPUT") return false;
      return !["checkbox", "radio", "button", "submit", "reset", "range", "color", "file", "image"].includes((e as HTMLInputElement).type);
    };
    const onIn = (ev: FocusEvent) => { if (isField(ev.target)) document.body.dataset.typing = "1"; };
    const onOut = () => {
      // odak başka bir yazı kutusuna geçiyorsa gizli kalsın
      setTimeout(() => { if (!isField(document.activeElement)) delete document.body.dataset.typing; }, 50);
    };
    document.addEventListener("focusin", onIn);
    document.addEventListener("focusout", onOut);
    return () => { document.removeEventListener("focusin", onIn); document.removeEventListener("focusout", onOut); delete document.body.dataset.typing; };
  }, []);

  // Admin panelinde site alt menüsü gösterilmez (admin kendi menüsünü kullanır).
  if (pathname.startsWith("/admin")) return null;
  // Ödeme akışında da görünür (uygulama hissi — kullanıcı kararı 2026-10-24). Yalnız kart formu açıkken gizli
  // (ödemenin ortasında yanlışlıkla çıkılmasın): ödeme sayfası body'ye data-paying koyar → globals.css gizler.

  return (
    <>
    <nav
      className="yh-tabbar md:hidden fixed bottom-0 inset-x-0 z-50 bg-white/95 backdrop-blur border-t border-[#E8E4DC]"
      style={{ fontFamily: "var(--font-jakarta), system-ui, sans-serif", paddingBottom: "env(safe-area-inset-bottom)" }}
      aria-label="Alt menü"
    >
      <ul className={tabs.length === 5 ? "grid grid-cols-5" : "grid grid-cols-4"}>
        {tabs.map((t) => {
          const active = t.match(pathname);
          const Icon = t.icon;
          const inner = (
            <>
              <Icon size={22} strokeWidth={active ? 2.4 : 1.9} />
              <span className="text-[10.5px] font-semibold tracking-wide" style={{ fontWeight: active ? 700 : 500 }}>{t.label}</span>
            </>
          );
          const cls = "flex flex-col items-center justify-center gap-1 h-16 w-full transition-colors";
          return (
            <li key={t.href}>
              {t.href === "/magaza" ? (
                <button type="button" onClick={() => setShopOpen(true)} className={cls} style={{ color: active || shopOpen ? "#3F6D14" : "#8A897F" }} aria-haspopup="dialog">
                  {inner}
                </button>
              ) : (
                <Link href={t.href} className={cls} style={{ color: active ? "#3F6D14" : "#8A897F" }}>{inner}</Link>
              )}
            </li>
          );
        })}
      </ul>
    </nav>
    {/* Panel alt çubuğun DIŞINDA: backdrop-blur'lu kapsayıcı fixed konumu kendine bağlar */}
    {shopOpen && (
        <div className="fixed inset-0 z-[60]" role="dialog" aria-modal="true" aria-label="Mağaza seçimi">
          <button type="button" aria-label="Kapat" className="absolute inset-0 bg-black/40" onClick={() => setShopOpen(false)} />
          <div className="absolute inset-x-0 bottom-0 rounded-t-3xl bg-[#FCFAF6] px-5 pt-4 shadow-2xl animate-in slide-in-from-bottom duration-200"
            style={{ paddingBottom: "calc(env(safe-area-inset-bottom) + 20px)" }}>
            <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-slate-300" />
            <div className="flex items-center justify-between mb-3">
              <p className="text-lg font-black text-slate-900">Hangi mağaza?</p>
              <button type="button" aria-label="Kapat" onClick={() => setShopOpen(false)} className="text-slate-400"><X size={22} /></button>
            </div>
            <SegmentChooser compact images={covers} source="alt_menu" onPick={() => setShopOpen(false)} />
          </div>
        </div>
      )}
    </>
  );
}

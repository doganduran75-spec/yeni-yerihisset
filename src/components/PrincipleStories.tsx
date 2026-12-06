"use client";

/* eslint-disable @next/next/no-img-element */
// PRENSİP HİKÂYESİ — telefonda ilk ziyarette tam ekran (kullanıcı kararları 2026-10-18; eski karşılama videosunun yerine).
//  * Instagram story gibi: üstte TURUNCU ilerleme çubukları; dokun → sonraki (sol kenar → önceki), basılı tut → durur.
//  * Süreler panelden (Ayarlar › Ana Sayfa › Barefoot prensipleri › Hikâyede kaç saniye).
//  * En altta alt menü yüksekliğinde "Alışverişe geç"; hikâye bitince (ya da düğmeyle) hikâye kapanır, ana sayfadaki
//    görselli kategori kutularına inilir. (2026-12-06: sondaki "Mağazanı seç" sorusu kalktı — rakiplerde açılışta soru yok,
//    siteye girmeden önceki her ek adım ziyaretçi kaybettiriyor.)
//  * ÖLÇÜM (kullanıcı 2026-12-06, "hikâyeyi görenle görmeyenin gezinmesini ölçelim"): hikâyeyi görecek ilk ziyaretçilerin
//    yarısına hikâye gösterilmez (yazı-tura satır içi betikte, lib/story-preload.ts). Grup tarayıcıda "görüldü" kaydının
//    başında tutulur (g: gösterildi, x: gösterilmedi); istatistikte "story_ab" adımı → Excel › Hikâye testi.
//  * Gösterilmez: bilgisayarda, daha önce görene, reklamdan / kampanyadan gelene (gclid, fbclid, utm_…), "hareketi azalt"
//    tercihinde. Ana sayfadaki "Barefoot nedir? İzle" yeniden açar; ?hikaye=1 deneme için zorlar.
import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, X } from "lucide-react";
import { useHomeContent } from "@/lib/home-content-context";
import { track } from "@/lib/track";
import { optimizedImg } from "@/lib/principle-image";
import { STORIES_SEEN_KEY, STORY_AD_PARAMS, STORY_WAIT_CLASS, STORY_AB_SHARE } from "@/lib/story-preload";

export const STORIES_OPEN_EVENT = "yh:stories-open";
// Koşullar app/page.tsx'teki erken indirme betiğiyle (lib/story-preload.ts) ortak
const SEEN_KEY = STORIES_SEEN_KEY;
const AD_PARAMS = STORY_AD_PARAMS;
const HOLD_MS = 220;   // bundan uzun basış = duraklat (dokunma sayılmaz)
const ORANGE = "#F97316";

export default function PrincipleStories() {
  const HC = useHomeContent();
  const P = HC.principles;
  const items = P.items.filter((x) => x.show && x.title);
  const [open, setOpen] = useState(false);
  const [idx, setIdx] = useState(0);
  const [paused, setPaused] = useState(false);
  const [progress, setProgress] = useState(0); // 0..1 (aktif hikâye)
  const elapsed = useRef(0);
  const downAt = useRef(0);
  const source = useRef<"ilk" | "tekrar">("ilk");

  const start = useCallback((src: "ilk" | "tekrar") => {
    source.current = src;
    elapsed.current = 0;
    setIdx(0); setProgress(0); setPaused(false); setOpen(true);
    // İlk ziyarette grup "g" (gösterildi) olarak yazılır; tekrar açılışta önceki kayıt (grup) korunur
    try { if (src === "ilk" || !localStorage.getItem(SEEN_KEY)) localStorage.setItem(SEEN_KEY, `${src === "ilk" ? "g" : "t"}:${Date.now()}`); } catch { /* yok */ }
    track("story_shown", { source: src });
  }, []);

  // İlk ziyaret: uygun mu? Hikâye açılmayacaksa siteyi örten zemin (story-preload) hemen kalkar
  const unwait = () => { try { document.documentElement.classList.remove(STORY_WAIT_CLASS); } catch { /* yok */ } };
  useEffect(() => {
    if (!P.storiesEnabled || items.length === 0) { unwait(); return; }
    try {
      const q = new URLSearchParams(window.location.search);
      if (q.get("hikaye") === "1") { start("tekrar"); return; } // eslint-disable-line react-hooks/set-state-in-effect
      if (window.innerWidth >= 768 || localStorage.getItem(SEEN_KEY)) { unwait(); return; }
      if (AD_PARAMS.some((k) => q.has(k)) || [...q.keys()].some((k) => k.startsWith("utm_"))) { unwait(); return; }
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { unwait(); return; }
      // Ölçüm: yarısına gösterilmez (yazı-tura satır içi betikte; betik yoksa burada)
      const w = window as unknown as { __yhStoryAb?: string };
      const g = w.__yhStoryAb || (Math.random() < STORY_AB_SHARE ? "g" : "x");
      if (g === "x") { localStorage.setItem(SEEN_KEY, `x:${Date.now()}`); unwait(); return; }
    } catch { unwait(); return; }
    start("ilk");
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // Hikâye ekrana geldi (üstte, z-70) → arkadaki örtü kalkar; site hikâyenin ARKASINDA hazır bekler
  useEffect(() => { if (open) unwait(); }, [open]);

  // "Barefoot nedir? İzle" bağlantısı
  useEffect(() => {
    const h = () => start("tekrar");
    window.addEventListener(STORIES_OPEN_EVENT, h);
    return () => window.removeEventListener(STORIES_OPEN_EVENT, h);
  }, [start]);

  // Açıkken sayfa kaymasın
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, [open]);

  const idxRef = useRef(0);
  useEffect(() => { idxRef.current = idx; }, [idx]);
  // Hikâye bitti / "Alışverişe geç": hikâye kapanır, ana sayfadaki görselli kategori kutularına inilir (soru yok)
  const finish = useCallback((why: string) => {
    setOpen(false);
    track("story_close", { why, at: idxRef.current + 1 });
    // kapanış işlendikten (sayfa kilidi kalktıktan) sonra kaydır
    setTimeout(() => {
      try { document.getElementById("kategoriler")?.scrollIntoView({ block: "start" }); } catch { /* yok */ }
    }, 60);
  }, []);

  const next = useCallback(() => {
    elapsed.current = 0; setProgress(0);
    const i = idxRef.current;
    if (i + 1 >= items.length) { track("story_complete", { source: source.current }); finish("bitti"); return; }
    track("story_progress", { i: i + 2 });
    setIdx(i + 1);
  }, [items.length, finish]);
  const prev = () => { elapsed.current = 0; setProgress(0); setIdx((i) => Math.max(0, i - 1)); };

  // GÖRSEL GELMEDEN SÜRE BAŞLAMAZ (kullanıcı 2026-11-23: telefonda ilk açılışta görsel yüklenmeden süre doldu, sonraki
  // hikâyeye geçti). Ekrandaki görsel yüklenene (ya da hata verene) kadar çubuk durur, ortada yükleniyor işareti döner.
  // Çok yavaş bağlantıda sonsuza dek beklemesin: 10 sn sonra süre yine başlar.
  const full = !!P.storyFullscreen;
  const cur = items[idx];
  const curImg = (cur ? (full ? cur.imageTall || cur.image : cur.image || cur.imageTall) : "") || "";
  const [ready, setReady] = useState<Record<string, true>>({});
  const markReady = useCallback((u: string) => setReady((r) => (r[u] ? r : { ...r, [u]: true })), []);
  const waiting = open && !!curImg && !ready[curImg];
  useEffect(() => {
    if (!waiting) return;
    const t = setTimeout(() => markReady(curImg), 10000);
    return () => clearTimeout(t);
  }, [waiting, curImg, markReady]);

  // Zamanlayıcı (duraklatılabilir; görsel gelene kadar başlamaz)
  useEffect(() => {
    if (!open || paused || waiting) return;
    const dur = Math.max(1, Number(items[idx]?.seconds) || 4) * 1000;
    let last = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      elapsed.current += now - last; last = now;
      const p = Math.min(1, elapsed.current / dur);
      setProgress(p);
      if (p >= 1) { next(); return; }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [open, paused, waiting, idx, items, next]);

  // GÖRSELLER SIRAYLA (kullanıcı 2026-11-22): önce ekrandaki hikâye, o gelince sıradaki, o gelince bir sonraki…
  // chain: sıradaki görsellerden kaçının yüklenmesine izin var (ekrandaki yüklenince başlar). Eskiden hepsi aynı anda.
  const [chain, setChain] = useState(0);
  const queue = [...new Set(items.map((x) => x.imageTall || x.image).filter(Boolean) as string[])];
  const allowNext = (u: string) => setChain((c) => Math.max(c, queue.indexOf(u) + 2));

  const close = (why: string) => {
    setOpen(false);
    track("story_close", { why, at: idx + 1 });
  };
  const shop = () => { track("story_shop_click", { at: idx + 1 }); finish("alisveris"); };

  if (!open || items.length === 0) return null;
  const it = items[idx];
  // TAM EKRAN (kullanıcı 2026-11-15, Ayarlar › Ana Sayfa › "Hikâye tam ekran"): görsel bütün ekranı kaplar (dik görsel
  // imageTall, yoksa yatay görsel kırpılır), yazı görselin üstünde; çubuklar / başlık / düğme görselin üstünde.
  const tap = {
    onPointerDown: () => { downAt.current = Date.now(); setPaused(true); },
    onPointerUp: (e: React.PointerEvent) => {
      const held = Date.now() - downAt.current;
      setPaused(false);
      if (held >= HOLD_MS) return;
      if (e.clientX / window.innerWidth < 0.3) prev(); else next();
    },
    onPointerCancel: () => setPaused(false),
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  };
  const fullImg = it.imageTall || it.image;
  // Panelden görseli yukarı / aşağı kaydırma (kullanıcı 2026-11-15: ürün her görselde aynı göz hizasında olsun; yeniden üretmeden ayar)
  const shift = Math.max(-25, Math.min(25, Number((it as { shiftUp?: number }).shiftUp) || 0));

  return (
    <div className={`md:hidden fixed inset-0 z-[70] flex flex-col bg-[#F4EFE6]`} role="dialog" aria-modal="true" aria-label="Barefoot nedir?"
      style={{ fontFamily: "var(--font-jakarta), system-ui, sans-serif" }}>
      {/* Tam ekran: görsel arkada, alt yarıda okunurluk için koyu geçiş */}
      {full && (
        <div className="absolute inset-0 select-none touch-manipulation" {...tap}>
          {fullImg && <img key={fullImg} {...optimizedImg(fullImg, "100vw")} fetchPriority="high" onLoad={() => { allowNext(fullImg); markReady(fullImg); }} onError={() => markReady(fullImg)} alt={it.title} draggable={false} className="absolute inset-0 w-full h-full object-cover pointer-events-none" style={shift ? { transform: `translateY(${-shift}%)` } : undefined} />}
          {/* sonraki görseller SIRAYLA önceden yüklensin (kısa sürelerde boş ekran olmasın): biri bitince sıradaki */}
          {queue.slice(0, chain).map((u) => (u !== fullImg ? <img key={`pre-${u}`} {...optimizedImg(u, "100vw")} onLoad={() => { allowNext(u); markReady(u); }} alt="" aria-hidden className="hidden" /> : null))}
          {waiting && <div className="absolute inset-0 flex items-center justify-center pointer-events-none"><Loader2 size={36} className="animate-spin text-[#3F6D14]/70" /></div>}
          {/* Açık krem geçiş: koyu yazı her görselde okunur (kullanıcı 2026-11-15: beyaz yazı yerine) */}
          <div className="absolute inset-x-0 top-0 h-40 bg-gradient-to-b from-[#F4EFE6]/95 via-[#F4EFE6]/60 to-transparent pointer-events-none" />
          <div className="absolute inset-x-0 bottom-0 h-[40%] bg-gradient-to-t from-[#F4EFE6] via-[#F4EFE6]/85 to-transparent pointer-events-none" />
        </div>
      )}
      {/* İlerleme çubukları */}
      <div className="relative flex gap-1.5 px-3 pointer-events-none" style={{ paddingTop: "calc(env(safe-area-inset-top) + 10px)" }}>
        {items.map((x, i) => (
          <div key={x.title} className={`h-[3px] flex-1 rounded-full overflow-hidden bg-black/10`}>
            <div className="h-full rounded-full" style={{ background: ORANGE, width: `${(i < idx ? 1 : i === idx ? progress : 0) * 100}%` }} />
          </div>
        ))}
      </div>
      <div className="relative flex items-center justify-between px-4 pt-3">
        {full ? (
          // Kaçıncı görsel olduğu yalnız üstteki çubuklarda (yazıda "2 / 5" yok — kullanıcı 2026-11-15)
          // Tam ekran: üstte büyük "BAREFOOT NEDİR?" (panelde "Üst yazı"); marka satırı yok (kullanıcı 2026-11-15)
          <span className="text-[26px] leading-none font-black tracking-tight text-[#3F6D14]" style={{ fontFamily: "var(--font-epilogue), system-ui, sans-serif" }}>{P.eyebrow}</span>
        ) : (
          <span className="text-[13px] font-bold text-[#3F6D14]">YeriHisset · Barefoot nedir?</span>
        )}
        <button type="button" aria-label="Kapat" onClick={() => close("x")} className="p-1 text-slate-600"><X size={24} /></button>
      </div>

      {full ? (
        <div className="relative flex-1 min-h-0 flex flex-col justify-end px-6 pb-5 pointer-events-none">
          <h2 className="text-[32px] leading-tight font-black text-[#1C1C19]" style={{ fontFamily: "var(--font-epilogue), system-ui, sans-serif" }}>{it.title}</h2>
          <p className="mt-2 text-[17px] leading-snug text-[#42493A]">{it.text}</p>
        </div>
      ) : (
        <div className="flex-1 min-h-0 flex flex-col select-none touch-manipulation"
          onPointerDown={() => { downAt.current = Date.now(); setPaused(true); }}
          onPointerUp={(e) => {
            const held = Date.now() - downAt.current;
            setPaused(false);
            if (held >= HOLD_MS) return;
            const x = e.clientX / window.innerWidth;
            if (x < 0.3) prev(); else next();
          }}
          onPointerCancel={() => setPaused(false)}
          onContextMenu={(e) => e.preventDefault()}>
          <div className="relative flex-1 min-h-0 flex items-center justify-center px-6">
            {(it.image || it.imageTall) && <img key={it.image || it.imageTall} {...optimizedImg((it.image || it.imageTall)!, "100vw")} fetchPriority="high" onLoad={() => markReady((it.image || it.imageTall)!)} onError={() => markReady((it.image || it.imageTall)!)} alt={it.title} draggable={false} className="max-h-full w-full object-contain pointer-events-none" />}
            {waiting && <Loader2 size={36} className="absolute animate-spin text-[#3F6D14]/70" />}
          </div>
          <div className="px-6 pb-6">
            <h2 className="text-[30px] leading-tight font-black text-[#1C1C19]" style={{ fontFamily: "var(--font-epilogue), system-ui, sans-serif" }}>{it.title}</h2>
            <p className="mt-2 text-[16px] leading-snug text-[#42493A]">{it.text}</p>
          </div>
        </div>
      )}

      {/* Alt menü yüksekliğinde "Alışverişe geç" */}
      <div className={`relative px-4 pt-2 ${full ? "" : "bg-[#F4EFE6]"}`} style={{ paddingBottom: "env(safe-area-inset-bottom)" }}>
        <button type="button" onClick={shop}
          className="w-full h-16 rounded-2xl text-white text-[17px] font-bold active:scale-[0.99] transition-transform" style={{ background: "#3F6D14" }}>
          {P.shopButton}
        </button>
      </div>
    </div>
  );
}

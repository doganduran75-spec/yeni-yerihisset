"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Cookie, X, Lock } from "lucide-react";
import { CONSENT_EVENT, CONSENT_KEY, CONSENT_OPEN_EVENT, consentChoice, setConsent, type ConsentChoice } from "@/lib/consent";
import { sendConsent } from "@/lib/track";

// KVKK çerez onayı — kategorili (zorunlu / istatistik / pazarlama). İlk ziyarette görünür; seçim localStorage'da.
// İlk ekran: [Tümünü Kabul Et] (öne çıkan) · [Tercihler] · [Reddet] — üçü aynı boyutta, reddetmek kabul kadar kolay.
// Tercihler: kategori anahtarları KAPALI başlar (önceden işaretli onay geçersizdir).
// Seçim: onay defterine + bu ziyaretin kaydına yazılır (src/lib/track.ts sendConsent → /api/track).
// Alt bilgideki "Çerez Tercihleri" pencereyi yeniden açar (src/components/CookiePreferencesLink.tsx).

const ALL: ConsentChoice = { stats: true, marketing: true };
const NONE: ConsentChoice = { stats: false, marketing: false };

function Toggle({ on, onChange, locked }: { on: boolean; onChange?: (v: boolean) => void; locked?: boolean }) {
  return (
    <button
      type="button" role="switch" aria-checked={on} disabled={locked}
      onClick={() => onChange?.(!on)}
      className={`relative w-12 h-7 rounded-full shrink-0 transition-colors ${on ? "bg-olive-600" : "bg-slate-300"} ${locked ? "opacity-60" : ""}`}
    >
      <span className={`absolute top-1 w-5 h-5 rounded-full bg-white shadow transition-all ${on ? "left-6" : "left-1"}`} />
    </button>
  );
}

export default function CookieBanner() {
  const [show, setShow] = useState(false);
  const [prefs, setPrefs] = useState(false);
  const [draft, setDraft] = useState<ConsentChoice>(NONE);

  useEffect(() => {
    try {
      if (!localStorage.getItem(CONSENT_KEY)) setShow(true);
    } catch {
      /* yut */
    }
    // "Çerez tercihlerini değiştir" bağlantısı pencereyi tercihler ekranıyla yeniden açar
    const reopen = () => { setDraft(consentChoice() ?? NONE); setPrefs(true); setShow(true); };
    window.addEventListener(CONSENT_OPEN_EVENT, reopen);
    // Panelden düzenlenen sayfa metinlerindeki bağlantı ({{cerez_tercihleri}} → <a data-cookie-prefs>)
    const onClick = (e: MouseEvent) => {
      const a = (e.target as HTMLElement | null)?.closest?.("[data-cookie-prefs]");
      if (a) { e.preventDefault(); reopen(); }
    };
    document.addEventListener("click", onClick);
    // Sipariş adımlarındaki soruyla (StepConsentAsk) seçim yapıldıysa pencere kapanır
    const chosen = () => { setShow(false); setPrefs(false); };
    window.addEventListener(CONSENT_EVENT, chosen);
    return () => { window.removeEventListener(CONSENT_OPEN_EVENT, reopen); document.removeEventListener("click", onClick); window.removeEventListener(CONSENT_EVENT, chosen); };
  }, []);

  function choose(choice: ConsentChoice) {
    const before = consentChoice();
    setConsent(choice); // kaydeder + "yh:consent" olayı → GA / Meta Pixel (MarketingTags) hemen güncellenir
    sendConsent(choice); // onay defteri + ziyaret kaydında seçim (reddedildiyse kayıt anonimleşir)
    setShow(false);
    setPrefs(false);
    // Önceden verilmiş izin geri alındıysa yüklenmiş etiketler sayfa yenilenince kalkar
    if ((before?.marketing && !choice.marketing) || (before?.stats && !choice.stats)) window.location.reload();
  }

  if (!show) return null;

  const btn = "h-11 rounded-xl font-bold text-sm active:scale-95 transition-all";
  const outline = `${btn} border border-slate-300 text-slate-700 bg-white hover:bg-slate-50`;
  const primary = `${btn} bg-olive-600 hover:bg-olive-700 text-white`;

  // ── Tercihler ──
  if (prefs) {
    const row = (title: string, desc: string, control: React.ReactNode) => (
      <div className="flex items-start gap-3 py-3 border-b border-slate-100 last:border-0">
        <div className="flex-1 min-w-0">
          <p className="font-black text-slate-900 text-sm">{title}</p>
          <p className="text-xs text-slate-500 leading-relaxed mt-0.5">{desc}</p>
        </div>
        {control}
      </div>
    );
    return (
      <div className="fixed inset-0 z-[70] flex items-end md:items-center justify-center bg-black/40 backdrop-blur-sm p-3 md:p-4 animate-in fade-in">
        <div className="bg-white rounded-3xl shadow-2xl w-full max-w-lg max-h-[85vh] flex flex-col animate-in slide-in-from-bottom-4">
          <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
            <div className="flex items-center gap-2">
              <Cookie size={18} className="text-olive-600" />
              <h2 className="font-black text-slate-900">Çerez tercihleri</h2>
            </div>
            <button onClick={() => (consentChoice() ? setShow(false) : setPrefs(false))} aria-label="Kapat" className="p-1 text-slate-400 hover:text-slate-600">
              <X size={18} />
            </button>
          </div>
          <div className="overflow-y-auto px-5 py-2">
            {row("Zorunlu", "Sepet, oturum açma, güvenlik ve çerez tercihiniz. Bunlar olmadan site çalışmaz.",
              <span className="flex items-center gap-1 text-[11px] font-bold text-slate-400 shrink-0"><Lock size={12} /> Her zaman açık</span>)}
            {row("İstatistik", "Hangi sayfaların ziyaret edildiğini anlamamıza yardım eder (kendi ziyaret analizimiz ve Google Analytics). Kapalıysa ziyaretiniz kimliğinizle ilişkilendirilmeden, IP adresi saklanmadan yalnız sayılır.",
              <Toggle on={draft.stats} onChange={(v) => setDraft((d) => ({ ...d, stats: v }))} />)}
            {row("Pazarlama", "Instagram, Facebook ve Google reklamlarımızın sonucunu (hangi reklamdan satış geldiğini) ölçmek için Meta Pixel ve Google Ads satış ölçümü. Kapalıysa hiç yüklenmez.",
              <Toggle on={draft.marketing} onChange={(v) => setDraft((d) => ({ ...d, marketing: v }))} />)}
            <p className="text-xs text-slate-500 py-3">
              Ayrıntılar: <Link href="/cerez-politikasi" target="_blank" className="text-olive-700 font-bold underline">Çerez Politikası</Link>
            </p>
          </div>
          <div className="px-5 py-4 border-t border-slate-100 grid grid-cols-2 gap-2">
            <button onClick={() => choose(draft)} className={outline}>Seçimi Kaydet</button>
            <button onClick={() => choose(ALL)} className={primary}>Tümünü Kabul Et</button>
          </div>
        </div>
      </div>
    );
  }

  // ── İlk ekran ──
  // Kullanıcı 2026-12-04: köşedeki küçük kutu mağazanın yeşil süzgeç şeridiyle karışıyor, "engel" gibi duruyordu → kutu ve
  // düğmeler ~2 kat. Reddet / Tercihler / Kabul AYNI boyutta (KVKK: reddetmek kabul kadar kolay).
  // 2026-12-06 (istatistik: kilitleyen karartmalı pencereden sonra telefonda gezinti düştü — kabul edenin ortalama sayfası 10 → 3,8,
  // ziyaret başına ürün görüntüleme 0,84 → 0,53, 2 gün sipariş yok; kullanıcı "yap"): site KİLİTLENMEZ, arka plan KARARTILMAZ —
  // kutu alt menünün üstünde durur, pencere açıkken de gezilir. Mağazanın yeşil / krem görünümüyle karışmasın diye telefonda koyu kutu.
  // Prensip hikâyesi (z-70) bunun üstünde kalır. Bilgisayarda eskisi gibi sağ altta küçük beyaz kutu.
  // 2026-12-24 (kullanıcının yazısı büyütülmüş telefonu: "Tercihler" düğmeden taşıyordu): normalde üçü eşit genişlikte (flex-1 basis-0);
  // yazı büyükse düğme kelimesinden dar olamaz (min-w-min), boyu da yazıyla uzar (min-h) — üçü yine aynı boyda.
  const big = "flex-1 basis-0 min-w-min min-h-[88px] md:min-h-11 rounded-2xl md:rounded-xl font-bold text-base md:text-[13px] leading-tight px-1 py-2 md:py-1 active:scale-95 transition-all";
  const ghost = "border border-white/30 bg-white/10 text-white md:border-slate-300 md:bg-white md:text-slate-700 hover:bg-white/20 md:hover:bg-slate-50";
  return (
    <div className="fixed inset-x-0 bottom-[76px] z-[60] pointer-events-none flex justify-center px-3 md:inset-x-auto md:right-4 md:bottom-4 md:px-0"
      role="dialog" aria-label="Çerez tercihi" data-cookie-banner>
      <div className="pointer-events-auto w-full max-w-lg md:max-w-md rounded-3xl md:rounded-2xl border border-[#232320] md:border-slate-200 bg-[#232320] md:bg-white shadow-2xl p-5 md:p-4 flex flex-col gap-5 md:gap-3 animate-in slide-in-from-bottom-4">
        <div className="flex items-center gap-3">
          <div className="w-14 h-14 md:w-10 md:h-10 rounded-2xl md:rounded-xl bg-white/10 md:bg-olive-50 text-[#F4EFE6] md:text-olive-600 flex items-center justify-center shrink-0">
            <Cookie className="w-7 h-7 md:w-5 md:h-5" />
          </div>
          <h2 className="font-black text-white md:text-slate-900 text-lg md:text-base">Çerez tercihin</h2>
        </div>
        <p className="text-base md:text-sm text-white/80 md:text-slate-600 leading-relaxed">
          Deneyimini iyileştirmek, ziyaretleri analiz etmek ve reklamlarımızı ölçmek için çerez kullanıyoruz. Ayrıntılar:{" "}
          <Link href="/cerez-politikasi" className="text-white md:text-olive-700 font-bold underline">Çerez Politikası</Link>.
        </p>
        <div className="flex gap-2">
          <button onClick={() => choose(NONE)} className={`${big} ${ghost}`}>Reddet</button>
          <button onClick={() => { setDraft(consentChoice() ?? NONE); setPrefs(true); }} className={`${big} ${ghost}`}>Tercihler</button>
          <button onClick={() => choose(ALL)} className={`${big} bg-olive-600 hover:bg-olive-700 text-white`}>Tümünü Kabul Et</button>
        </div>
      </div>
    </div>
  );
}

"use client";

import { useEffect, useState } from "react";
import { BellRing, Check, Loader2 } from "lucide-react";
import { supabase } from "@/lib/supabase";

/* eslint-disable @typescript-eslint/no-explicit-any */

// KAMPANYA İZNİ — TEK METİN, HER EKRANDA AYNI (kullanıcı 2026-12-12: "kampanya onaylama ekranlarını pazarlama yöneticisi
// bakış açısıyla tekrar analiz et, daha çok onay almak istiyorum"). Eskiden düz "Kampanya ve indirimlerden haberdar olmak
// istiyorum (isteğe bağlı)" yazıyordu: fayda yok, gri. Artık müşterinin kazancı yazar. Kutu her zaman İŞARETSİZ başlar,
// izin yalnız müşterinin tıklamasıyla verilir (KVKK / 6563). Hangi ekranın kaç izin getirdiği kayda kaynağıyla düşer.
export const CONSENT_TITLE = "Fırsatları ilk sen duy";
export const CONSENT_TEXT = "Kuponlarım bitmeden hatırlatılsın; yeni model, sezon ve stok haberleri e-postayla gelsin.";
export const CONSENT_NOTE = "Az ve öz · istediğin an tek tıkla çıkarsın";

/** Formlardaki işaretsiz kutu (kayıt, ödeme, şifre belirleme) — eskisinden belirgin, faydası yazılı */
export function ConsentCheckbox({ checked, onChange, className = "" }: { checked: boolean; onChange: (v: boolean) => void; className?: string }) {
  return (
    <label data-consent-box className={`flex items-start gap-3 rounded-2xl border-2 p-3.5 cursor-pointer select-none transition-colors ${checked ? "border-olive-400 bg-olive-50" : "border-olive-100 bg-olive-50/40 hover:border-olive-200"} ${className}`}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-olive-600" />
      <span className="text-sm leading-relaxed">
        <span className="font-bold text-slate-800 flex items-center gap-1.5"><BellRing size={14} className="text-olive-600" /> {CONSENT_TITLE}</span>
        <span className="block text-slate-600">{CONSENT_TEXT}</span>
        <span className="block text-xs text-slate-400 mt-0.5">{CONSENT_NOTE}</span>
      </span>
    </label>
  );
}

type Src = "account_card" | "coupons" | "cart" | "order_done";

/**
 * Tek tıklık izin kartı. İzni olana hiç görünmez (durumu kendisi okur; `known` verilirse onu kullanır).
 * orderId: sipariş tamam ekranı — misafir de izin verebilir (sunucu siparişin son 2 saatte verildiğine bakar).
 * compact: Kuponlarım / sepet içi tek satırlık soru.
 */
export default function ConsentOffer({ src, orderId, known, compact = false, title, text, className = "" }: {
  src: Src; orderId?: string; known?: boolean; compact?: boolean; title?: string; text?: string; className?: string;
}) {
  const [state, setState] = useState<"hidden" | "ask" | "saving" | "done" | "error">(known === false ? "ask" : "hidden");

  useEffect(() => {
    if (known !== undefined || orderId) return; // durum dışarıdan geldi
    supabase.auth.getSession().then(async ({ data: { session } }) => {
      if (!session) return; // üye değilse gösterme (sepet / hesap)
      const { data } = await (supabase as any).from("profiles").select("marketing_consent").eq("id", session.user.id).maybeSingle();
      if (data && !data.marketing_consent) setState("ask");
    }).catch(() => {});
  }, [known, orderId]);

  async function grant() {
    setState("saving");
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const res = await fetch("/api/marketing-consent", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(session?.access_token && !orderId ? { Authorization: `Bearer ${session.access_token}` } : {}) },
        body: JSON.stringify(orderId ? { granted: true, orderId } : { granted: true, src }),
      });
      setState(res.ok ? "done" : "error");
    } catch { setState("error"); }
  }

  if (state === "hidden") return null;
  if (state === "done") {
    return (
      <div data-consent-offer className={`rounded-2xl border border-olive-200 bg-olive-50 p-3.5 text-sm font-bold text-olive-800 flex items-center gap-2 ${className}`}>
        <Check size={16} /> Tamam — fırsatları ilk sen duyacaksın.
      </div>
    );
  }
  const button = (
    <button type="button" onClick={grant} disabled={state === "saving"}
      className="shrink-0 h-10 px-4 rounded-xl bg-olive-600 hover:bg-olive-700 text-white text-sm font-bold disabled:opacity-60 inline-flex items-center gap-1.5">
      {state === "saving" ? <Loader2 size={14} className="animate-spin" /> : <BellRing size={14} />} Evet, haber ver
    </button>
  );
  if (compact) {
    return (
      <div data-consent-offer className={`rounded-2xl border border-olive-100 bg-olive-50/60 p-3 flex items-center gap-3 ${className}`}>
        <p className="flex-1 text-sm text-slate-700 leading-snug">{text || "Kuponun bitmeden e-postayla hatırlatalım mı?"}
          <span className="block text-xs text-slate-400">{CONSENT_NOTE}</span></p>
        {button}
      </div>
    );
  }
  return (
    <div data-consent-offer className={`rounded-2xl border-2 border-olive-100 bg-gradient-to-br from-olive-50 to-white p-5 space-y-3 ${className}`}>
      <p className="font-black text-slate-900 flex items-center gap-2"><BellRing size={18} className="text-olive-600" /> {title || CONSENT_TITLE}</p>
      <p className="text-sm text-slate-600 leading-relaxed">{text || CONSENT_TEXT}</p>
      <div className="flex flex-wrap items-center gap-3">
        {button}
        <span className="text-xs text-slate-400">{CONSENT_NOTE}</span>
      </div>
      {state === "error" && <p className="text-xs font-bold text-red-600">Kaydedilemedi, birazdan tekrar dener misin?</p>}
    </div>
  );
}

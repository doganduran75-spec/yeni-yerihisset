"use client";

import { useEffect, useState } from "react";
import { BellRing, Check, Cookie, Loader2 } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { CONSENT_EVENT, consentChoice, consentFor, openConsentPreferences, setConsent } from "@/lib/consent";
import { sendConsent, track } from "@/lib/track";
import { CONSENT_NOTE, CONSENT_TEXT, CONSENT_TITLE } from "./ConsentOffer";

/* eslint-disable @typescript-eslint/no-explicit-any */

// SİPARİŞ ADIMLARINDA İZİN SORUSU (kullanıcı 2026-12-19: "çerezler %99 bilinçsizce reddediliyor … sepeti onayla, sonra teslimat,
// sonra ödeme. bu sayfalarda tıklanan butonun üstünde kampanya ve çerez sorusu olsun, onayladıkları diğer sayfada gözükmesin ama
// onaylamama seçeneği olsun"). Google Ads / Meta satış ölçümü siparişin verildiği andaki izne bakar — soru siparişten ÖNCE sorulur.
// Kurallar (KVKK çerez rehberi): sipariş izne bağlı DEĞİL, "Hayır" "İzin ver" kadar kolay, her aşamada en fazla bir kez; o aşamada
// "Hayır" denirse 30 gün o aşamada sorulmaz (sonraki aşama yine sorar). İzin verilen soru sonraki sayfalarda görünmez.
// Kampanya: üye → hemen kaydedilir (kaynak "cart"); misafir sepette "Evet" derse niyet sekmede tutulur, ödeme sayfası
// siparişle birlikte gönderir (checkout marketingConsent). Ödeme sayfasında kampanya cevabı sayfanın kendi durumudur (controlled).

export type AskStage = "cart" | "teslimat" | "odeme" | "uyelik";
const NO_KEY = "yh:ask-no";
const QUIET_MS = 30 * 86400_000;
const CHANGE_EVENT = "yh:ask-change";
export const CAMPAIGN_INTENT_KEY = "yh:mc-intent";

function readNo(): Record<string, number> {
  try { return JSON.parse(localStorage.getItem(NO_KEY) || "{}") || {}; } catch { return {}; }
}
/** Bu aşamada bu soruya son 30 günde "Hayır" dendi mi */
export function askDeclined(kind: "cookie" | "campaign", stage: AskStage): boolean {
  const t = readNo()[`${kind}:${stage}`];
  return typeof t === "number" && Date.now() - t < QUIET_MS;
}
function markNo(kind: "cookie" | "campaign", stage: AskStage) {
  try { const m = readNo(); m[`${kind}:${stage}`] = Date.now(); localStorage.setItem(NO_KEY, JSON.stringify(m)); } catch { /* özel mod */ }
  try { window.dispatchEvent(new Event(CHANGE_EVENT)); } catch { /* yut */ }
}
/** Misafir sepette kampanya iznine "Evet" dedi mi (ödeme sayfası siparişle gönderir) */
export function campaignIntent(): boolean {
  try { return sessionStorage.getItem(CAMPAIGN_INTENT_KEY) === "1"; } catch { return false; }
}
function setCampaignIntent() {
  try { sessionStorage.setItem(CAMPAIGN_INTENT_KEY, "1"); } catch { /* özel mod */ }
  try { window.dispatchEvent(new Event(CHANGE_EVENT)); } catch { /* yut */ }
}

/** campaign: "auto" = kendisi bakar (sepet) · {value,onChange} = sayfa tutar (ödeme sayfası) · yok = yalnız çerez sorusu */
export default function StepConsentAsk({ stage, campaign, className = "" }: {
  stage: AskStage; campaign?: "auto" | { value: boolean; onChange: (v: boolean) => void }; className?: string;
}) {
  const [, setTick] = useState(0); // localStorage / izin değişince yeniden çiz (sayfada iki kopya olabilir: telefon + bilgisayar)
  const [ready, setReady] = useState(false);
  const [cookieYes, setCookieYes] = useState(false);
  const [member, setMember] = useState<{ token: string; consent: boolean } | null | undefined>(undefined);
  const [campState, setCampState] = useState<"idle" | "saving" | "done" | "error">("idle");

  useEffect(() => {
    setReady(true); // eslint-disable-line react-hooks/set-state-in-effect -- localStorage yalnız tarayıcıda okunur
    const re = () => setTick((n) => n + 1);
    window.addEventListener(CHANGE_EVENT, re);
    window.addEventListener(CONSENT_EVENT, re);
    return () => { window.removeEventListener(CHANGE_EVENT, re); window.removeEventListener(CONSENT_EVENT, re); };
  }, []);

  useEffect(() => {
    if (campaign !== "auto") return;
    supabase.auth.getSession().then(async ({ data: { session } }) => {
      if (!session) { setMember(null); return; }
      const { data } = await (supabase as any).from("profiles").select("marketing_consent").eq("id", session.user.id).maybeSingle();
      setMember({ token: session.access_token, consent: !!data?.marketing_consent });
    }).catch(() => setMember(null));
  }, [campaign]);

  if (!ready) return null;

  // ── Çerez ──
  const cookieGranted = consentFor("marketing") === true;
  const showCookie = cookieYes || (!cookieGranted && !askDeclined("cookie", stage));
  function cookieAnswer(yes: boolean) {
    if (yes) {
      const all = { stats: true, marketing: true };
      setConsent(all); sendConsent(all); setCookieYes(true);
      track("consent_ask", { stage, kind: "cookie" }); // izinle tam kayıt başladı — hangi aşamanın izin getirdiği
    } else {
      if (consentChoice() === null) { const none = { stats: false, marketing: false }; setConsent(none); sendConsent(none); }
      markNo("cookie", stage);
    }
  }

  // ── Kampanya ──
  let showCamp = false;
  let campGranted = false;
  if (campaign === "auto") {
    campGranted = campState === "done";
    showCamp = campGranted || (member !== undefined && !(member?.consent) && !(member === null && campaignIntent()) && !askDeclined("campaign", stage));
  } else if (campaign) {
    campGranted = campaign.value;
    showCamp = !askDeclined("campaign", stage) && (!campaign.value || campState === "done");
  }
  async function campAnswer(yes: boolean) {
    if (!yes) { if (campaign && campaign !== "auto") campaign.onChange(false); setCampState("idle"); markNo("campaign", stage); return; }
    if (campaign && campaign !== "auto") { campaign.onChange(true); setCampState("done"); track("consent_ask", { stage, kind: "campaign" }); return; }
    if (member === null) { setCampaignIntent(); setCampState("done"); track("consent_ask", { stage, kind: "campaign" }); return; }
    if (!member) return;
    setCampState("saving");
    try {
      const res = await fetch("/api/marketing-consent", {
        method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${member.token}` },
        body: JSON.stringify({ granted: true, src: "cart" }),
      });
      setCampState(res.ok ? "done" : "error");
      if (res.ok) track("consent_ask", { stage, kind: "campaign" });
    } catch { setCampState("error"); }
  }

  if (!showCookie && !showCamp) return null;

  const yesBtn = "h-10 flex-1 rounded-xl bg-olive-600 hover:bg-olive-700 text-white text-sm font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-60";
  const noBtn = "h-10 flex-1 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-sm font-bold";
  const done = (text: string, undo?: () => void) => (
    <p className="text-sm font-bold text-olive-800 flex items-center gap-2"><Check size={16} /> {text}
      {undo && <button type="button" onClick={undo} className="ml-auto text-xs font-bold text-slate-500 underline">Vazgeç</button>}</p>
  );

  return (
    <div data-step-consent={stage} className={`rounded-2xl border-2 border-olive-100 bg-olive-50/50 p-4 space-y-4 text-left normal-case not-italic tracking-normal ${className}`}>
      {showCookie && (
        <div data-ask="cookie" className="space-y-2.5">
          {cookieYes ? done("Teşekkürler — reklamlarımızı artık doğru ölçebileceğiz.") : (<>
            <p className="text-sm leading-relaxed">
              <span className="font-bold text-slate-800 flex items-center gap-1.5"><Cookie size={14} className="text-olive-600" /> Küçük bir ricamız var</span>
              <span className="block text-slate-600">Reklamlarımızın işe yarayıp yaramadığını ölçebilmemiz için çerezlere izin verir misin? Siparişini etkilemez.</span>
              <button type="button" onClick={openConsentPreferences} className="text-xs text-slate-400 underline mt-0.5">Çerez tercihleri</button>
            </p>
            <div className="flex gap-2">
              <button type="button" onClick={() => cookieAnswer(false)} className={noBtn}>Hayır</button>
              <button type="button" onClick={() => cookieAnswer(true)} className={yesBtn}>İzin ver</button>
            </div>
          </>)}
        </div>
      )}
      {showCookie && showCamp && <div className="border-t border-olive-100" />}
      {showCamp && (
        <div data-ask="campaign" className="space-y-2.5">
          {campGranted && campState !== "error" ? done("Tamam — fırsatları ilk sen duyacaksın.", campaign && campaign !== "auto" ? () => campAnswer(false) : undefined) : (<>
            <p className="text-sm leading-relaxed">
              <span className="font-bold text-slate-800 flex items-center gap-1.5"><BellRing size={14} className="text-olive-600" /> {CONSENT_TITLE}</span>
              <span className="block text-slate-600">{CONSENT_TEXT}</span>
              <span className="block text-xs text-slate-400 mt-0.5">{CONSENT_NOTE}</span>
            </p>
            <div className="flex gap-2">
              <button type="button" onClick={() => campAnswer(false)} className={noBtn}>Hayır</button>
              <button type="button" onClick={() => campAnswer(true)} disabled={campState === "saving"} className={yesBtn}>
                {campState === "saving" && <Loader2 size={14} className="animate-spin" />} Evet, haber ver
              </button>
            </div>
            {campState === "error" && <p className="text-xs font-bold text-red-600">Kaydedilemedi, birazdan tekrar dener misin?</p>}
          </>)}
        </div>
      )}
    </div>
  );
}

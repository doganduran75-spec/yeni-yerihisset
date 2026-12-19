"use client";

/* eslint-disable @typescript-eslint/no-explicit-any */
import { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { CheckCircle2, AlertCircle, Loader2, RefreshCw, Undo2, Smile } from "lucide-react";
import { supabase } from "@/lib/supabase";

// SATIŞ SONRASI — "Ayakkabın oldu mu?" (teslim e-postasındaki bağlantı ya da Hesabım).
// Oldu → teşekkür · Olmadı (2026-12-20, kullanıcı: "müşteriye farklı bir deneyim sağlamak istiyorum ama değerini bilsin") →
// müşteri numara SEÇMEZ: sorunu + nasıl ulaşalım (telefon / WhatsApp / e-posta) → yönetici konuşur, değişimi kendisi başlatır ·
// İade → kargo yolu (UPS adresten / Sürat / Aras şubesi) + havalede IBAN.
// Numara seçerek değişim (aşağıdaki "degisim") yalnız yöneticinin "müşteri adına" bağlantısında (y).
// Kurallar ve kayıt: /api/after-sale, src/lib/after-sale.ts

const METHODS = [
  { key: "surat", title: "Sürat Kargo şubesine bırakırım", desc: "Sana en yakın şubeye bırakırsın, ürün hemen yola çıkar." },
  { key: "aras", title: "Aras Kargo şubesine bırakırım", desc: "Sana en yakın şubeye bırakırsın, ürün hemen yola çıkar." },
  { key: "ups", title: "UPS adresimden alsın", desc: "Gelme saatini önceden bilemiyoruz ve adreste teslim edecek biri olmalı. 5 gün içinde gelmezlerse Sürat ya da Aras şubesi için yeni kod göndeririz." },
];

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col items-center p-4 py-10">
      <Link href="/" className="mb-6 text-3xl font-black tracking-tighter text-olive-600">Yeri<span className="text-slate-900">Hisset</span></Link>
      <div className="w-full max-w-lg bg-white rounded-[2rem] shadow-2xl shadow-slate-200/50 p-6 md:p-8">{children}</div>
    </div>
  );
}

function MethodPicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className="space-y-2">
      {METHODS.map((m) => (
        <label key={m.key} className={`flex gap-3 rounded-xl border p-3 cursor-pointer ${value === m.key ? "border-olive-500 bg-olive-50" : "border-slate-200"}`}>
          <input type="radio" checked={value === m.key} onChange={() => onChange(m.key)} className="mt-1 accent-olive-600" />
          <span><span className="block text-sm font-bold text-slate-800">{m.title}</span><span className="block text-xs text-slate-500 mt-0.5">{m.desc}</span></span>
        </label>
      ))}
    </div>
  );
}

function Inner() {
  const params = useSearchParams();
  const r = params.get("r") || "";
  const orderParam = params.get("siparis") || "";
  const y = params.get("y") || ""; // yönetici "müşteri adına" bağlantısı (süre sınırı yok)
  const [state, setState] = useState<"loading" | "ready" | "error" | "done">(r || orderParam ? "loading" : "error");
  const [doneMsg, setDoneMsg] = useState("");
  const [v, setV] = useState<any>(null);
  // Eski e-postalardaki "secim=degisim" müşteri tarafında "Olmadı"ya açılır
  const [mode, setMode] = useState<"" | "oldu" | "olmadi" | "degisim" | "iade">(() => {
    const s0 = params.get("secim") || "";
    if (s0 === "degisim") return y ? "degisim" : "olmadi";
    return (["oldu", "olmadi", "iade"].includes(s0) ? s0 : "") as any;
  });
  // olmadı
  const [talkReason, setTalkReason] = useState("");
  const [contact, setContact] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null); // sunucunun söylediği neden (bağlantı geçersiz / eski sitede kargolanmış …)
  const [busy, setBusy] = useState(false);
  // değişim
  const [exItem, setExItem] = useState<string>("");
  const [dir, setDir] = useState<"up" | "down" | "same" | "">("");
  const [opts, setOpts] = useState<any>(null);
  const [pick, setPick] = useState<string>("");
  const [browse, setBrowse] = useState(false);   // önerilen numara stokta ama müşteri tam listeyi açtı
  const [altLook, setAltLook] = useState(false); // stokta yok → "başka renkte bakalım"
  // iade
  const [retItems, setRetItems] = useState<Set<string>>(new Set());
  const [method, setMethod] = useState("surat");
  const [iban, setIban] = useState("");
  const [ibanName, setIbanName] = useState("");
  const [notifyVariant, setNotifyVariant] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [keep, setKeep] = useState("");
  const [none, setNone] = useState(false); // "İkisi de olmadı"

  const auth = useCallback(async (): Promise<Record<string, string>> => {
    if (r) return {};
    const { data: { session } } = await supabase.auth.getSession();
    return session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {};
  }, [r]);
  const q = (r ? `r=${encodeURIComponent(r)}` : `order=${encodeURIComponent(orderParam)}`) + (y ? `&y=${encodeURIComponent(y)}` : "");

  const load = useCallback(async () => {
    const res = await fetch(`/api/after-sale?${q}`, { headers: await auth(), cache: "no-store" });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) { setLoadErr(res.status === 404 ? j.error || null : null); setState("error"); return; }
    setV(j);
    if (j.items?.length === 1) setExItem(j.items[0].id);
    setRetItems(new Set((j.items || []).filter((i: any) => i.returned < 1).map((i: any) => i.id)));
    setState("ready");
  }, [q, auth]);

  useEffect(() => { if (r || orderParam) load(); }, [load, r, orderParam]);

  async function loadOptions(item: string, d: "up" | "down" | "same") {
    setDir(d); setOpts(null); setPick(""); setErr(null); setBrowse(false); setAltLook(false);
    const res = await fetch(`/api/after-sale?${q}&options=1&item=${item}&dir=${d}`, { headers: await auth() });
    const j = await res.json().catch(() => ({}));
    if (res.ok) { setOpts(j); if (j.suggested?.stock > 0) setPick(j.suggested.variant_id); }
  }

  async function post(payload: any, msg: string) {
    setBusy(true); setErr(null);
    try {
      const res = await fetch("/api/after-sale", { method: "POST", headers: { "Content-Type": "application/json", ...(await auth()) }, body: JSON.stringify({ ...(r ? { r } : { order: orderParam }), ...(y ? { y } : {}), ...payload }) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) { setErr(j.error || "Gönderilemedi, tekrar dener misin?"); return; }
      setDoneMsg(msg); setState("done");
    } finally { setBusy(false); }
  }

  if (state === "loading") return <Shell><div className="py-10 flex justify-center"><Loader2 className="animate-spin text-slate-400" /></div></Shell>;
  if (state === "error") return (
    <Shell>
      <div className="text-center space-y-3">
        <AlertCircle className="text-amber-500 mx-auto" size={44} />
        <h1 className="text-xl font-black text-slate-900">{loadErr ? "Bu sayfa açılamadı" : "Bağlantı geçersiz"}</h1>
        <p className="text-sm text-slate-500">{loadErr || "Bu bağlantı açılamadı."} Siparişini Hesabım › Siparişlerim’den görebilir ya da bize mesaj yazabilirsin.</p>
        <Link href="/account" className="inline-block border rounded-xl px-5 py-2.5 text-sm font-bold text-slate-700">Hesabıma git</Link>
      </div>
    </Shell>
  );
  if (state === "done") return (
    <Shell>
      <div className="text-center space-y-3">
        <CheckCircle2 className="text-green-500 mx-auto" size={48} />
        <h1 className="text-xl font-black text-slate-900">Teşekkürler 🙌</h1>
        <p className="text-sm text-slate-600">{doneMsg}</p>
        <Link href="/magaza" className="inline-block bg-olive-600 text-white rounded-xl px-6 py-3 text-sm font-bold">Alışverişe devam et</Link>
      </div>
    </Shell>
  );

  const c = v.openCase;
  const head = <p className="text-xs font-bold text-slate-400 mb-1">Sipariş {v.orderLabel}</p>;
  const itemsActive = (v.items || []).filter((i: any) => i.returned < 1);

  // ── Açık talep ──
  if (c) {
    if (c.kind === "exchange" && c.status === "alt_delivered") {
      // Yalnız değişim çifti (asıl ürün + yerine giden) — siparişteki diğer ürünler seçilmez
      const pair = new Set((c.items || []).map((x: any) => x.order_item_id));
      const pairItems = itemsActive.filter((i: any) => pair.has(i.id) || pair.has(i.exchange_of));
      // Başka numara da gönderildiyse (kullanıcı 2026-12-02) elinde 3+ çift olur → "Hiçbiri olmadı" / "diğerlerini"
      const many = pairItems.length > 2;
      const noneLabel = many ? "Hiçbiri olmadı" : "İkisi de olmadı";
      if (none) return (
        <Shell>
          {head}
          <h1 className="text-xl font-black text-slate-900 mb-1">{noneLabel}</h1>
          <p className="text-sm text-slate-500 mb-3">Üzgünüz 😔 Kısaca ne olduğunu yaz (ör. “ikisi de küçük”, “43 deneyebilir miyim?”, “iade etmek istiyorum”); seninle iletişime geçelim.</p>
          <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} placeholder="Ne oldu?" className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm" />
          {err && <p className="text-sm text-red-600 mt-3">{err}</p>}
          <button disabled={busy || note.trim().length < 3} onClick={() => post({ action: "none", note }, "Notunu aldık; kısa süre içinde seninle iletişime geçeceğiz.")}
            className="mt-4 w-full h-12 rounded-xl bg-olive-600 text-white font-bold text-sm disabled:opacity-50">Gönder</button>
          <button type="button" onClick={() => { setNone(false); setErr(null); }} className="mt-3 w-full text-sm text-slate-500 underline underline-offset-2">Geri dön</button>
        </Shell>
      );
      return (
        <Shell>
          {head}
          <h1 className="text-xl font-black text-slate-900 mb-1">Hangisi oldu?</h1>
          <p className="text-sm text-slate-500 mb-4">Tuttuğunu seç; {many ? "diğerlerini" : "diğerini"} nasıl göndereceğini söyle, kargo kodunu e-postayla gönderelim.</p>
          <div className="space-y-2 mb-4">
            {(pairItems.length ? pairItems : itemsActive).map((i: any) => (
              <label key={i.id} className={`flex items-center gap-3 rounded-xl border p-3 cursor-pointer ${keep === i.id ? "border-olive-500 bg-olive-50" : "border-slate-200"}`}>
                <input type="radio" checked={keep === i.id} onChange={() => setKeep(i.id)} className="accent-olive-600" />
                <span className="text-sm font-bold text-slate-800">{i.title}{i.size ? ` — ${i.size}` : ""}</span>
              </label>
            ))}
          </div>
          <p className="text-sm font-bold text-slate-700 mb-2">{many ? "Diğerlerini" : "Diğerini"} nasıl göndereceksin?</p>
          <MethodPicker value={method} onChange={setMethod} />
          {err && <p className="text-sm text-red-600 mt-3">{err}</p>}
          <button disabled={busy || !keep} onClick={() => post({ action: "keep", keep_item_id: keep, method }, "Seçimini aldık. Geri gönderim kargo kodunu kısa süre içinde e-postayla göndereceğiz.")}
            className="mt-4 w-full h-12 rounded-xl bg-olive-600 text-white font-bold text-sm disabled:opacity-50">Kaydet</button>
          <button type="button" onClick={() => { setNone(true); setErr(null); }} className="mt-3 w-full text-sm font-bold text-slate-500 underline underline-offset-2">{noneLabel}</button>
        </Shell>
      );
    }
    const msg: Record<string, string> = {
      "exchange:talk": "Notunu aldık; kısa süre içinde seninle iletişime geçeceğiz. Bu arada elindeki ürünü göndermene gerek yok.",
      "exchange:requested": "Değişim talebini aldık; istediğin numarayı kısa süre içinde kargoya veriyoruz.",
      "exchange:waiting_stock": "İstediğin numara stoğa girer girmez sana ayırıp kargoya veriyoruz; kargoya verince e-postayla haber vereceğiz.",
      "exchange:reserved": "İstediğin numara stoğa girdi ve sana ayrıldı; kısa süre içinde kargoya veriyoruz.",
      "exchange:none_fit": "Notunu aldık; kısa süre içinde seninle iletişime geçeceğiz.",
      "exchange:alt_shipped": "Yeni numaran kargoda. Ulaşınca ikisini de dene, hangisinin olduğunu bize söyle.",
      "exchange:keep_chosen": "Seçimini aldık; geri gönderim kargo kodunu e-postayla göndereceğiz.",
      "exchange:label_sent": "Kargo kodunu e-postayla gönderdik. Tutmadığın ürünü bize ulaştırınca değişimin tamamlanır.",
      "return:requested": "İade talebini aldık; kargo kodunu kısa süre içinde e-postayla göndereceğiz.",
      "return:label_sent": "İade kargo kodunu e-postayla gönderdik. Ürün bize ulaşınca ödemeni iade ediyoruz.",
    };
    return (
      <Shell>
        {head}
        <div className="text-center space-y-3">
          {c.kind === "exchange" ? <RefreshCw className="text-olive-600 mx-auto" size={40} /> : <Undo2 className="text-olive-600 mx-auto" size={40} />}
          <h1 className="text-xl font-black text-slate-900">{c.kind === "exchange" ? "Değişim talebin" : "İade talebin"}</h1>
          <p className="text-sm text-slate-600">{msg[`${c.kind}:${c.status}`] ?? "Talebin işleniyor."}</p>
          {c.return_code && <p className="text-sm">Kargo kodun: <b className="font-mono tracking-wider">{c.return_code}</b></p>}
        </div>
      </Shell>
    );
  }

  if (v.fitStatus === "ok" && !v.canAnswer) return (
    <Shell>{head}<div className="text-center space-y-3"><Smile className="text-olive-600 mx-auto" size={44} /><h1 className="text-xl font-black text-slate-900">Ayakkabın sana uydu 🎉</h1><p className="text-sm text-slate-600">İyi günlerde giy! Bir sorun olursa Hesabım’dan bize yazabilirsin.</p></div></Shell>
  );
  if (!v.canAnswer) return (
    <Shell>{head}<div className="text-center space-y-3"><AlertCircle className="text-slate-400 mx-auto" size={40} /><h1 className="text-lg font-black text-slate-900">Bu sipariş için şu an işlem yapılamıyor</h1><p className="text-sm text-slate-500">Sipariş henüz teslim edilmemiş ya da değişim/iade süresi dolmuş olabilir. Hesabım’dan bize mesaj yazabilirsin.</p></div></Shell>
  );

  const exItemObj = v.items.find((i: any) => i.id === exItem);
  return (
    <Shell>
      {head}
      <h1 className="text-xl font-black text-slate-900 mb-1">Ayakkabın oldu mu?</h1>
      <p className="text-sm text-slate-500 mb-4">Acele yok — evde, günün farklı saatlerinde dene. Karar verince bize söyle.</p>

      <div className="grid grid-cols-3 gap-2 mb-5">
        {(y ? [["oldu", "Oldu"], ["degisim", "Değişim"], ["iade", "İade"]] as const : [["oldu", "Oldu"], ["olmadi", "Olmadı"], ["iade", "İade"]] as const).map(([k, l]) => (
          <button key={k} onClick={() => { setMode(k); setErr(null); }} className={`h-11 rounded-xl border text-sm font-bold ${mode === k ? "border-olive-600 bg-olive-600 text-white" : "border-slate-200 text-slate-700"}`}>{l}</button>
        ))}
      </div>

      {mode === "oldu" && (
        <div className="space-y-3">
          <p className="text-sm text-slate-600">Harika! Onaylarsan siparişini tamamlıyoruz.</p>
          <button disabled={busy} onClick={() => post({ action: "ok" }, "Ayakkabının sana uymasına çok sevindik. İyi günlerde giy!")} className="w-full h-12 rounded-xl bg-olive-600 text-white font-bold text-sm disabled:opacity-50">Evet, ayakkabım oldu</button>
        </div>
      )}

      {mode === "olmadi" && (
        <div className="space-y-4" data-olmadi-form>
          <p className="text-sm text-slate-600">Üzüldük 😔 Ne olduğunu anlat; seninle iletişime geçip doğru numarayı ya da modeli birlikte bulalım.</p>
          {itemsActive.length > 1 && (
            <div className="space-y-2">
              <p className="text-sm font-bold text-slate-700">Hangi ürün?</p>
              {itemsActive.map((i: any) => (
                <label key={i.id} className={`flex items-center gap-3 rounded-xl border p-3 cursor-pointer ${exItem === i.id ? "border-olive-500 bg-olive-50" : "border-slate-200"}`}>
                  <input type="radio" checked={exItem === i.id} onChange={() => setExItem(i.id)} className="accent-olive-600" />
                  <span className="text-sm text-slate-800">{i.title}{i.size ? ` — ${i.size}` : ""}</span>
                </label>
              ))}
            </div>
          )}
          <div className="space-y-2">
            <p className="text-sm font-bold text-slate-700">Nasıl geldi?</p>
            <div className="flex flex-wrap gap-2">
              {([["small", "Küçük geldi"], ["big", "Büyük geldi"], ["narrow", "Dar geldi"], ["discomfort", "Bir yeri rahatsız ediyor"], ["other", "Başka bir sebep"]] as const).map(([k, l]) => (
                <button key={k} type="button" onClick={() => setTalkReason(k)} className={`h-10 px-3 rounded-xl border text-xs font-bold ${talkReason === k ? "border-olive-600 bg-olive-50 text-olive-800" : "border-slate-200 text-slate-700"}`}>{l}</button>
              ))}
            </div>
          </div>
          <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3}
            placeholder={talkReason === "discomfort" || talkReason === "other" ? "Kısaca ne olduğunu yaz (ör. topuk sürtüyor)" : "Eklemek istediğin bir not (opsiyonel)"}
            className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm" />
          <div className="space-y-2">
            <p className="text-sm font-bold text-slate-700">Sana nasıl ulaşalım?</p>
            <div className="grid grid-cols-3 gap-2">
              {([["phone", "Telefon"], ["whatsapp", "WhatsApp"], ["email", "E-posta"]] as const).map(([k, l]) => (
                <button key={k} type="button" onClick={() => setContact(k)} className={`h-10 rounded-xl border text-xs font-bold ${contact === k ? "border-olive-600 bg-olive-50 text-olive-800" : "border-slate-200 text-slate-700"}`}>{l}</button>
              ))}
            </div>
            {contact && contact !== "email" && <p className="text-xs text-slate-400">Siparişteki telefon numarandan ulaşacağız.</p>}
          </div>
          {err && <p className="text-sm text-red-600">{err}</p>}
          <button disabled={busy || !exItem || !talkReason || !contact || ((talkReason === "discomfort" || talkReason === "other") && note.trim().length < 3)}
            onClick={() => post({ action: "talk", item: exItem, reason: talkReason, contact, note }, "Notunu aldık; kısa süre içinde seninle iletişime geçeceğiz. Bu arada elindeki ürünü göndermene gerek yok.")}
            className="w-full h-12 rounded-xl bg-olive-600 text-white font-bold text-sm disabled:opacity-50">Gönder</button>
        </div>
      )}

      {mode === "degisim" && y && (
        <div className="space-y-4">
          {v.items.length > 1 && (
            <div className="space-y-2">
              <p className="text-sm font-bold text-slate-700">Hangi ürün?</p>
              {itemsActive.map((i: any) => (
                <label key={i.id} className={`flex items-center gap-3 rounded-xl border p-3 cursor-pointer ${exItem === i.id ? "border-olive-500 bg-olive-50" : "border-slate-200"}`}>
                  <input type="radio" checked={exItem === i.id} onChange={() => { setExItem(i.id); setOpts(null); setDir(""); }} className="accent-olive-600" />
                  <span className="text-sm text-slate-800">{i.title}{i.size ? ` — ${i.size}` : ""}</span>
                </label>
              ))}
            </div>
          )}
          {exItem && (
            <div className="space-y-2">
              <p className="text-sm font-bold text-slate-700">{exItemObj?.title}{exItemObj?.size ? ` (${exItemObj.size})` : ""} nasıl geldi?</p>
              <div className="grid grid-cols-3 gap-2">
                {([["down", "Büyük geldi"], ["up", "Küçük geldi"], ["same", "Başka sebep"]] as const).map(([d, l]) => (
                  <button key={d} onClick={() => { setReason(d === "up" ? "small" : d === "down" ? "big" : "other"); loadOptions(exItem, d); }} className={`h-10 rounded-xl border text-xs font-bold ${dir === d ? "border-olive-600 bg-olive-50 text-olive-800" : "border-slate-200 text-slate-700"}`}>{l}</button>
                ))}
              </div>
            </div>
          )}
          {opts && (() => {
            // SADE AKIŞ (kullanıcı 2026-11-26: önerilen 42 seçili geldiği hâlde numara ızgarası + renk görselleri dikkat dağıttı):
            //  * önerilen numara stokta → yalnız "Harika, 42 numara stokta" + seçili kart (numara / renk yok); isteyen "başka
            //    numara ya da renk" bağlantısıyla tam listeyi açar
            //  * stokta yok → "beklerim" / "başka renkte 42'ye bakalım" (renkler o zaman açılır) / "iade edeyim, gelince haber verin"
            //  * "Başka sebep" (hedef numara yok) → tam liste (numaralar + renkler)
            const hasTarget = !!opts.target && dir !== "same";
            const inStock = hasTarget && !!opts.suggested && opts.suggested.stock > 0;
            const altColors = (opts.colors || []).filter((c: any) => c.target_variant_id);
            const altCount = altColors.length + (opts.others?.length || 0);
            const full = !hasTarget || browse; // tam liste (numaralar + renkler)
            const showSubmit = full || inStock || (altLook && !!pick);
            const sizeGrid = (
              <div className="flex flex-wrap gap-2">
                {opts.same.map((s: any) => (
                  <button key={s.variant_id} disabled={s.stock < 1} onClick={() => setPick(s.variant_id)}
                    className={`min-w-12 h-10 px-3 rounded-lg border text-sm font-bold ${pick === s.variant_id ? "border-olive-600 bg-olive-600 text-white" : s.stock < 1 ? "border-slate-100 text-slate-300 line-through" : "border-slate-300 text-slate-700"}`}>{s.size}</button>
                ))}
              </div>
            );
            const othersBlock = opts.others?.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-bold text-slate-500">Aynı kategoride {opts.target} numarası stokta olanlar:</p>
                {opts.others.map((o: any) => (
                  <label key={o.variant_id} className={`flex items-center gap-3 rounded-xl border p-2 cursor-pointer ${pick === o.variant_id ? "border-olive-500 bg-olive-50" : "border-slate-200"}`}>
                    <input type="radio" checked={pick === o.variant_id} onChange={() => setPick(o.variant_id)} className="accent-olive-600" />
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {o.image && <img src={o.image} alt="" className="w-10 h-10 rounded-lg object-cover" />}
                    <span className="text-sm text-slate-800 flex-1">{o.title} — {o.size}</span>
                  </label>
                ))}
              </div>
            );
            const colorsBlock = (list: any[], title: string) => list.length > 0 && (
              // Aynı modelin diğer renkleri (kullanıcı 2026-11-20: müşteri numarayla birlikte rengi de değiştirmek istedi)
              <div className="space-y-2">
                <p className="text-xs font-bold text-slate-500">{title}</p>
                {list.map((c: any) => (
                  <div key={c.product_id} className={`flex items-center gap-3 rounded-xl border p-2 ${c.sizes.some((s: any) => s.variant_id === pick) ? "border-olive-500 bg-olive-50" : "border-slate-200"}`}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {c.image && <img src={c.image} alt="" className="w-12 h-12 rounded-lg object-cover shrink-0" />}
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-bold text-slate-800 truncate">{c.color}</p>
                      <div className="flex flex-wrap gap-1.5 mt-1">
                        {c.sizes.map((s: any) => (
                          <button key={s.variant_id} type="button" onClick={() => setPick(s.variant_id)}
                            className={`min-w-10 h-8 px-2 rounded-lg border text-xs font-bold ${pick === s.variant_id ? "border-olive-600 bg-olive-600 text-white" : s.variant_id === c.target_variant_id ? "border-olive-400 text-olive-800" : "border-slate-300 text-slate-700"}`}>{s.size}</button>
                        ))}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            );
            return (
            <div className="space-y-3">
              {hasTarget && inStock && !browse && (
                <div data-exchange-instock className="rounded-xl border-2 border-olive-500 bg-olive-50 p-4 text-center space-y-1">
                  <p className="text-lg font-black text-olive-800">Harika, {opts.target} numara stokta ✓</p>
                  <p className="text-sm text-slate-700">{exItemObj?.title} — <b>{opts.target} numara</b> seçildi.</p>
                  <button type="button" onClick={() => setBrowse(true)} className="text-xs text-slate-500 underline">Başka numara ya da renk istiyorum</button>
                </div>
              )}
              {hasTarget && !inStock && !browse && (
                <div data-exchange-nostock className="space-y-2">
                  <p className="text-sm text-amber-700 font-bold">{opts.target} numara bu renkte şu an stokta yok.</p>
                  {!altLook && (
                    <div className="grid gap-2">
                      {opts.suggested && (
                        <button disabled={busy} onClick={() => post({ action: "exchange", reason, note, items: [{ order_item_id: exItem, variant_id: opts.suggested.variant_id, wait: true }] }, `${opts.target} numara stoğa girince gönderip seni haberdar edeceğiz.`)}
                          className="h-11 rounded-xl border border-olive-300 text-olive-800 text-sm font-bold">{opts.target} numarayı beklerim, gelince gönderin</button>
                      )}
                      {altCount > 0 && (
                        <button type="button" onClick={() => { setAltLook(true); setPick(""); }}
                          className="h-11 rounded-xl border border-olive-300 text-olive-800 text-sm font-bold">Başka renkte {opts.target} numaraya bakalım</button>
                      )}
                      {opts.suggested && (
                        <button onClick={() => { setNotifyVariant(opts.suggested.variant_id); setMode("iade"); setRetItems(new Set([exItem])); }}
                          className="h-11 rounded-xl border border-slate-200 text-slate-600 text-sm font-bold">İade edeyim, {opts.target} gelince haber verin</button>
                      )}
                      <button type="button" onClick={() => setBrowse(true)} className="text-xs text-slate-500 underline">Başka numara seçmek istiyorum</button>
                    </div>
                  )}
                  {altLook && (
                    <>
                      {colorsBlock(altColors, `${opts.target} numarası stokta olan renkler:`)}
                      {othersBlock}
                      <button type="button" onClick={() => { setAltLook(false); setPick(""); }} className="text-xs text-slate-500 underline">Geri dön</button>
                    </>
                  )}
                </div>
              )}
              {full && (
                <>
                  {hasTarget && <p className="text-sm text-slate-700 font-bold">İstediğin numarayı seç:</p>}
                  {sizeGrid}
                  {othersBlock}
                  {colorsBlock(opts.colors || [], "Rengini de değiştirmek ister misin?")}
                </>
              )}
              {showSubmit && (
                <>
                  <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder="Eklemek istediğin bir not (opsiyonel)" className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm" />
                  {err && <p className="text-sm text-red-600">{err}</p>}
                  <button disabled={busy || !pick} onClick={() => post({ action: "exchange", reason, note, items: [{ order_item_id: exItem, variant_id: pick }] }, "Değişim talebini aldık; yeni numaranı kısa süre içinde kargoya veriyoruz. Elindekini, yeni numarayı denedikten sonra geri göndereceksin.")}
                    className="w-full h-12 rounded-xl bg-olive-600 text-white font-bold text-sm disabled:opacity-50">{!pick || opts.same.some((s: any) => s.variant_id === pick) ? "Bu numarayı gönderin" : "Seçtiğim ürünü gönderin"}</button>
                  <p className="text-xs text-slate-400 text-center">Yeni numarayı gönderiyoruz; ikisini de deneyip olmayanı geri gönderirsin.</p>
                </>
              )}
              {!showSubmit && err && <p className="text-sm text-red-600">{err}</p>}
            </div>
            );
          })()}
        </div>
      )}

      {mode === "iade" && (
        <div className="space-y-4">
          {notifyVariant && <p className="text-xs text-olive-700 bg-olive-50 rounded-lg p-2">İstediğin numara stoğa girince sana e-postayla haber vereceğiz.</p>}
          <div className="space-y-2">
            <p className="text-sm font-bold text-slate-700">İade edilecek ürün</p>
            {itemsActive.map((i: any) => (
              <label key={i.id} className="flex items-center gap-3 rounded-xl border border-slate-200 p-3 cursor-pointer">
                <input type="checkbox" checked={retItems.has(i.id)} onChange={(e) => setRetItems((p) => { const n = new Set(p); if (e.target.checked) n.add(i.id); else n.delete(i.id); return n; })} className="accent-olive-600" />
                <span className="text-sm text-slate-800">{i.title}{i.size ? ` — ${i.size}` : ""}</span>
              </label>
            ))}
          </div>
          <select value={reason} onChange={(e) => setReason(e.target.value)} className="w-full h-11 rounded-xl border border-slate-200 px-3 text-sm bg-white">
            <option value="">İade sebebi (opsiyonel)</option>
            <option value="small">Küçük geldi</option><option value="big">Büyük geldi</option>
            <option value="Beğenmedim">Beğenmedim</option><option value="Kusurlu / hasarlı">Kusurlu / hasarlı geldi</option><option value="Diğer">Diğer</option>
          </select>
          <div>
            <p className="text-sm font-bold text-slate-700 mb-2">Ürünü nasıl göndereceksin?</p>
            <MethodPicker value={method} onChange={setMethod} />
          </div>
          {v.paymentMethod === "bank_transfer" && (
            <div className="space-y-1">
              <p className="text-sm font-bold text-slate-700">İadenin yatırılacağı IBAN</p>
              <input value={iban} onChange={(e) => setIban(e.target.value.toUpperCase())} placeholder="TR00 0000 0000 0000 0000 0000 00" className="w-full h-11 rounded-xl border border-slate-200 px-3 text-sm font-mono" />
              <input value={ibanName} onChange={(e) => setIbanName(e.target.value)} placeholder="Hesap sahibinin adı soyadı" autoComplete="name" className="w-full h-11 rounded-xl border border-slate-200 px-3 text-sm" />
              <p className="text-xs text-slate-400">Havaleyle ödediğin için ödemeni bu hesaba iade edeceğiz. Hesap senin adına olmalı.</p>
            </div>
          )}
          <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder="Eklemek istediğin bir not (opsiyonel)" className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm" />
          {err && <p className="text-sm text-red-600">{err}</p>}
          <button disabled={busy || retItems.size === 0} onClick={() => post({ action: "return", items: [...retItems], reason, note, method, iban, ibanName, notify_variant_id: notifyVariant }, "İade talebini aldık. Kargo kodunu kısa süre içinde e-postayla göndereceğiz; ürün bize ulaşınca ödemeni iade ediyoruz.")}
            className="w-full h-12 rounded-xl bg-slate-800 text-white font-bold text-sm disabled:opacity-50">İade talebini gönder</button>
        </div>
      )}
    </Shell>
  );
}

export default function DenemeSonucuPage() {
  return <Suspense fallback={null}><Inner /></Suspense>;
}

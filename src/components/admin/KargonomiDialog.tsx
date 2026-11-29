"use client";

/* eslint-disable @typescript-eslint/no-explicit-any */
// Siparişte "Kargoya ver" penceresi (Kargonomi / Basit Kargo — ayarlardan) — akış src/lib/kargonomi-flow.ts:
//   desi → "Teklifleri getir" → firma seç → "Bu firmayla gönder" → kod bekleniyor (pencere açıkken 30 sn'de bir,
//   kapalıyken sunucu 5 dakikada bir sorgular) → kod gelince siparişe yazılır (etiket → kendiliğinden "Kargo hazırlandı" → firma paketi okutunca Kargoda + e-posta).
// exchange: DEĞİŞİM gönderisi (kullanıcı 2026-11-26: "ilk gönderim gibi desi yazma ve teklif isteme ekranı") — aynı pencere,
//   gönderi talepte (order_cases.alt_*, src/lib/exchange-shipping.ts); desi ilk gönderininki gelir, ilk gönderinin firması
//   önerilir ama başka firma seçilebilir; etiket değişim etiketi (printExchangeLabel).
import { useEffect, useState, useCallback } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { siteConfirm } from "@/components/ui/site-dialog";
import { supabase } from "@/lib/supabase";
import { orderLabel } from "@/lib/order-label";
import { normalizeTrPhone, isTrPhone } from "@/lib/phone";
import { printBasitLabel } from "@/lib/basit-label-print";
import { printShippingLabels, printExchangeLabel } from "@/lib/shipping-label";
import { Truck, Loader2, AlertCircle, CheckCircle, Copy, RefreshCw, Send, Printer } from "lucide-react";

type Offer = { id: string; name: string; price: string | null; amount: number | null };

async function call(body: Record<string, unknown>) {
  const { data: { session } } = await supabase.auth.getSession();
  const r = await fetch("/api/kargonomi/ship", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}) },
    body: JSON.stringify(body),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || "Kargo hatası");
  return j;
}

// Değişim modunda talepteki gönderi alanları siparişin kargo alanları gibi okunur (pencere aynı kalır)
function asExchange(ord: any): any {
  const c = ((ord?.order_cases as any[]) || []).find((x) => !x.closed_at) || {};
  return { ...ord, kargonomi_shipment_id: c.alt_shipment_id ?? null, kargo_api: c.alt_kargo_api ?? null, kargonomi_confirmed_at: c.alt_confirmed_at ?? null,
    kargonomi_tracking_code: c.alt_label_code ?? null, kargonomi_provider: c.alt_kargo_provider ?? null, kargonomi_status: c.alt_kargo_status ?? null,
    kargonomi_error: c.alt_kargo_error ?? null, kargonomi_offers: c.alt_offers ?? null, kargonomi_desi: c.alt_desi ?? null,
    kargonomi_checked_at: c.alt_checked_at ?? null, label_printed_at: c.alt_label_printed_at ?? null, shipment_status: "waiting" };
}

export default function KargonomiDialog({ order, onClose, onChanged, exchange = false }: {
  order: any | null;
  onClose: () => void;
  onChanged: (row: any) => void;
  exchange?: boolean;
}) {
  const [o, setO] = useState<any | null>(order);
  const [desi, setDesi] = useState("2");
  const [pick, setPick] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [active, setActive] = useState<{ provider: string; name: string; available: { provider: string; name: string }[] } | null>(null);
  const [want, setWant] = useState<string | null>(null); // ikisi de hazırsa seçilen sağlayıcı
  const [hint, setHint] = useState<string | null>(null); // değişim: ilk gönderinin kargo firması (öneri)
  const [phoneEdit, setPhoneEdit] = useState<string | null>(null); // alıcı telefonunu düzelt (2026-11-29)
  const api = useCallback((body: Record<string, unknown>) => call(exchange ? { ...body, exchange: true } : body), [exchange]);
  useEffect(() => { if (order && !active) call({ op: "info" }).then((j) => setActive({ provider: j.provider, name: j.name, available: j.available || [] })).catch(() => {}); }, [order, active]);

  // Pencere açılınca siparişin (değişimde talebin) güncel kargo alanlarını oku
  const fetchRow = useCallback(async (id: string) => {
    const { data } = await supabase.from("orders").select(exchange ? "*, order_cases(*)" : "*").eq("id", id).single();
    return data ? (exchange ? asExchange(data) : data) : null;
  }, [exchange]);
  const reload = useCallback(async (id: string) => {
    const data = await fetchRow(id);
    if (data) { setO(data); onChanged(data); }
    return data as any;
  }, [onChanged, fetchRow]);

  useEffect(() => {
    if (!order) return;
    let off = false;
    fetchRow(order.id).then(async (data) => {
      if (off) return;
      const d: any = data ?? order;
      setO(d);
      setDesi(d.kargonomi_desi ? String(d.kargonomi_desi) : "2");
      setPick("");
      setErr(null);
      if (exchange) {
        // Desi taslakta yoksa ilk gönderininki; teklif önerisi ilk gönderinin firması
        const j = await call({ op: "alt_info", order_id: order.id, exchange: true }).catch(() => null);
        if (!off && j) { if (!d.kargonomi_desi) setDesi(String(j.desi)); setHint(j.firstCarrier); if (j.suggested) setPick(j.suggested); }
      }
    });
    return () => { off = true; };
  }, [order, exchange, fetchRow]);

  const waiting = !!(o?.kargonomi_confirmed_at && !o?.kargonomi_tracking_code && !o?.kargonomi_error);

  // Kod beklerken pencere açıksa 30 sn'de bir sorgula (sunucu ayrıca 5 dakikada bir sorgular)
  useEffect(() => {
    if (!o?.id || !waiting) return;
    const t = setInterval(() => { api({ op: "check", order_id: o.id }).then(() => reload(o.id)).catch(() => {}); }, 30_000);
    return () => clearInterval(t);
  }, [o?.id, waiting, reload, api]);

  async function run(kind: string, body: Record<string, unknown>) {
    if (!o) return;
    setBusy(kind); setErr(null);
    try {
      const j = await api({ ...body, order_id: o.id });
      if (exchange && kind === "quote" && j?.suggested) setPick(j.suggested); // ilk gönderinin firması seçili gelir
    }
    catch (e: any) { setErr(e?.message || "Hata"); }
    finally { await reload(o.id); setBusy(null); }
  }

  // Firma seçildiyse gönderinin sağlayıcısı; teklif aşamasında pencerede seçilen (yoksa taslağınki, yoksa varsayılan)
  const draftProv = o?.kargonomi_shipment_id ? (o?.kargo_api === "basitkargo" ? "basitkargo" : "kargonomi") : null;
  const chosen = o?.kargonomi_confirmed_at ? draftProv : want ?? draftProv ?? active?.provider ?? null;
  const basit = chosen === "basitkargo";
  const canChoose = !o?.kargonomi_confirmed_at && (active?.available.length ?? 0) > 1;
  const pname = basit ? "Basit Kargo" : o?.kargonomi_shipment_id || active ? "Kargonomi" : "";
  const offers: Offer[] = (o?.kargonomi_offers as Offer[]) || [];
  const sorted = [...offers].sort((a, b) => (a.id === "-1" ? -1 : b.id === "-1" ? 1 : (a.amount ?? 1e9) - (b.amount ?? 1e9)));
  let addr: Record<string, string> = {};
  try { addr = typeof o?.shipping_address === "string" ? JSON.parse(o.shipping_address) : o?.shipping_address ?? {}; } catch { /* boş */ }

  return (
    <Dialog open={!!order} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="sm:max-w-[460px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Truck size={18} className="text-purple-600" /> {exchange ? "Değişim gönderisi" : "Kargoya ver"}{pname ? ` (${pname})` : ""}</DialogTitle>
          <DialogDescription>Sipariş {o ? orderLabel(o) : ""}{exchange ? " — yeni numara müşteriye" : ""}{exchange && hint ? ` · ilk gönderi: ${hint}` : ""}</DialogDescription>
        </DialogHeader>

        {o && (
          <div className="space-y-4 py-1 text-sm">
            <div className="bg-slate-50 border rounded-lg p-3 text-xs text-muted-foreground space-y-0.5">
              <p className="font-semibold text-slate-700">{addr.name}</p>
              <p>{addr.address}</p>
              <p>{addr.district && `${addr.district}, `}{addr.city} · {addr.phone}</p>
              {/* Yalnız numara eksik / hatalıysa (kasadaki eski hata, 2026-11-29): müşteriden tam numarayı al, buraya yaz */}
              {!exchange && !o.kargonomi_confirmed_at && !o.kargonomi_tracking_code && !isTrPhone(normalizeTrPhone(addr.phone)) && phoneEdit === null && (
                <p className="text-red-600 font-semibold pt-1">
                  Telefon eksik ({normalizeTrPhone(addr.phone).length} rakam) — müşteriden tam numarayı al.{" "}
                  <button type="button" className="underline text-purple-700" data-kargo-phone-edit onClick={() => setPhoneEdit(normalizeTrPhone(addr.phone))}>Doğru numarayı yaz</button>
                </p>
              )}
              {phoneEdit !== null && (
                <div className="flex items-center gap-2 pt-2">
                  <Input value={phoneEdit} inputMode="numeric" placeholder="532 111 11 11 (başında 0 olmadan)" className="h-9 bg-white" onChange={(e) => setPhoneEdit(normalizeTrPhone(e.target.value))} />
                  <Button size="sm" disabled={!!busy || !isTrPhone(phoneEdit)} onClick={async () => { await run("phone", { op: "set_phone", phone: phoneEdit }); setPhoneEdit(null); }}>Kaydet</Button>
                  <Button size="sm" variant="outline" onClick={() => setPhoneEdit(null)}>Vazgeç</Button>
                </div>
              )}
            </div>

            {o.kargonomi_tracking_code ? (
              <div className="space-y-2">
                <div className="flex items-center gap-3 bg-green-50 border border-green-200 rounded-xl p-3">
                  <CheckCircle size={20} className="text-green-600 shrink-0" />
                  <p className="text-sm font-semibold text-green-800">{exchange ? "Kargo kodu geldi — değişim etiketini bas, paketi hazırla, sonra talepte “Alternatifi gönder”." : "Kargo kodu geldi — etiketi bas; sipariş kendiliğinden “Kargo hazırlandı” olur, kurye alınca “Kargoda”."}</p>
                </div>
                <div className="flex items-center justify-between bg-slate-50 border rounded-lg p-3">
                  <span><span className="text-xs text-muted-foreground">{o.kargonomi_provider || o.cargo_provider || "Kargo"} kodu</span>
                    <code className="block font-mono font-bold">{o.kargonomi_tracking_code}</code></span>
                  <button onClick={() => navigator.clipboard.writeText(o.kargonomi_tracking_code)} className="text-blue-500 text-xs flex items-center gap-1"><Copy size={12} /> Kopyala</button>
                </div>
                {exchange && (
                  <Button className="w-full gap-1.5" variant={o.label_printed_at ? "outline" : "default"} disabled={!!busy} onClick={async () => {
                    setBusy("label"); setErr(null);
                    const r = await printExchangeLabel(o.id);
                    if (!r.ok) setErr(r.error || "Etiket hazırlanamadı");
                    await reload(o.id);
                    setBusy(null);
                  }}>{busy === "label" ? <Loader2 size={14} className="animate-spin" /> : <Printer size={14} />} {o.label_printed_at ? "Değişim etiketini yeniden yazdır" : "Değişim etiketini yazdır"}</Button>
                )}
                {!exchange && !basit && (
                  // Etiket buradan da basılır (kullanıcı 2026-11-05) — sipariş detayındaki "Etiket yazdır" ile aynı (src/lib/shipping-label.ts);
                  // basılınca sipariş kendiliğinden "Kargo hazırlandı" (MIG 20261165). Teslimat notu sipariş detayındaki etiket kutusunda.
                  <Button className="w-full gap-1.5" variant={o.label_printed_at ? "outline" : "default"} disabled={!!busy} onClick={async () => {
                    setBusy("label"); setErr(null);
                    const r = await printShippingLabels([o.id]);
                    if (r.error) setErr(r.error);
                    else if (!r.printed && r.skipped.length) setErr(`Etiket basılmadı: ${r.skipped[0].reason}.`);
                    await reload(o.id);
                    setBusy(null);
                  }}>{busy === "label" ? <Loader2 size={14} className="animate-spin" /> : <Printer size={14} />} {o.label_printed_at ? "Etiketi yeniden yazdır" : "Etiketi yazdır"}</Button>
                )}
                {!exchange && basit && (
                  <div className="flex gap-2">
                    <Button className="flex-1 gap-1.5" disabled={!!busy} onClick={async () => {
                      setBusy("label"); setErr(null);
                      const r = await printBasitLabel(o.id, o.kargonomi_tracking_code);
                      if (!r.ok) setErr(r.error || "Etiket alınamadı"); else await reload(o.id);
                      setBusy(null);
                    }}>{busy === "label" ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />} Basit Kargo etiketini yazdır</Button>
                    {!["shipped", "delivered", "undelivered", "returned"].includes(o.shipment_status) && (
                      <Button variant="outline" className="text-red-600" disabled={!!busy} onClick={async () => {
                        if (await siteConfirm({ title: "Gönderi iptal edilsin mi?", message: "Basit Kargo barkodu iptal edilir (ücret iade), kod siparişten silinir. Kurye aldıysa iptal Basit Kargo panelinden.", confirmText: "İptal et", tone: "danger" })) run("cancel", { op: "cancel" });
                      }}>{busy === "cancel" ? <Loader2 size={14} className="animate-spin" /> : null} İptal et</Button>
                    )}
                  </div>
                )}
                {o.kargonomi_status && <p className="text-[11px] text-muted-foreground">{basit ? "Basit Kargo" : "Kargonomi"} durumu: {o.kargonomi_status}{o.kargonomi_error ? ` — ${o.kargonomi_error}` : ""}{o.kargonomi_checked_at ? ` · son sorgu ${new Date(o.kargonomi_checked_at).toLocaleString("tr-TR")}` : ""}</p>}
              </div>
            ) : o.kargonomi_confirmed_at ? (
              <div className="space-y-3">
                {o.kargonomi_error ? (
                  <div className="flex items-start gap-2 bg-red-50 border border-red-200 rounded-lg p-3 text-red-700">
                    <AlertCircle size={16} className="shrink-0 mt-0.5" /> {o.kargonomi_error}
                  </div>
                ) : (
                  <div className="flex items-start gap-3 bg-purple-50 border border-purple-200 rounded-lg p-3 text-purple-900">
                    <Loader2 size={18} className="animate-spin shrink-0 mt-0.5" />
                    <div>
                      <p className="font-semibold">Kargo kodu bekleniyor{o.kargonomi_provider ? ` — ${o.kargonomi_provider}` : ""}</p>
                      <p className="text-xs mt-0.5">Firmaya göre birkaç saniye – 10+ dakika sürer. Pencereyi kapatabilirsin: kod gelince siparişe yazılır; etiketi basınca sipariş kendiliğinden “Kargo hazırlandı” olur.</p>
                      <p className="text-[11px] text-purple-700 mt-1">Durum: {o.kargonomi_status || "—"}{o.kargonomi_checked_at ? ` · son sorgu ${new Date(o.kargonomi_checked_at).toLocaleTimeString("tr-TR")}` : ""}</p>
                    </div>
                  </div>
                )}
                <div className="flex gap-2">
                  <Button variant="outline" className="flex-1 gap-1.5" disabled={!!busy} onClick={() => run("check", { op: "check" })}>
                    {busy === "check" ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />} Şimdi sorgula
                  </Button>
                  <Button variant="outline" className="flex-1 text-red-600" disabled={!!busy} onClick={async () => {
                    if (await siteConfirm({ title: "Gönderi iptal edilsin mi?", message: `${pname || "Kargo"} gönderisi iptal edilir (kargoya verilmemişse). Sonra yeniden teklif alabilirsin.`, confirmText: "İptal et", tone: "danger" })) run("cancel", { op: "cancel" });
                  }}>{busy === "cancel" ? <Loader2 size={14} className="animate-spin" /> : null} İptal et</Button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                {canChoose && (
                  <div className="space-y-1">
                    <span className="text-xs font-medium">Kargo entegrasyonu</span>
                    <div className="flex gap-1 rounded-lg border p-1">
                      {active!.available.map((a) => (
                        <button key={a.provider} type="button" disabled={!!busy} onClick={() => { setWant(a.provider); setPick(""); }}
                          className={`flex-1 rounded-md px-2 py-1.5 text-xs font-semibold ${chosen === a.provider ? "bg-purple-600 text-white" : "text-slate-600 hover:bg-slate-100"}`}>{a.name}</button>
                      ))}
                    </div>
                    {draftProv && chosen !== draftProv && <p className="text-[11px] text-muted-foreground">Teklifleri getirince {draftProv === "basitkargo" ? "Basit Kargo" : "Kargonomi"} taslağı silinir.</p>}
                  </div>
                )}
                <div className="flex items-end gap-2">
                  <label className="flex-1 space-y-1">
                    <span className="text-xs font-medium">Desi</span>
                    <Input type="number" min="0.5" max="300" step="0.5" value={desi} onChange={(e) => setDesi(e.target.value)} />
                  </label>
                  <Button className="gap-1.5" disabled={!!busy || !(Number(desi) > 0)} onClick={() => run("quote", { op: "quote", desi: Number(desi), ...(chosen ? { provider: chosen } : {}) })}>
                    {busy === "quote" ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />} {offers.length ? "Teklifleri yenile" : "Teklifleri getir"}
                  </Button>
                </div>

                {sorted.length > 0 && (!draftProv || draftProv === chosen) && (
                  <div className="rounded-lg border divide-y">
                    {sorted.map((f) => {
                      const off = f.id !== "-1" && f.amount == null;
                      return (
                        <label key={f.id} className={`flex items-center gap-2 px-3 py-2 ${off ? "opacity-50" : "cursor-pointer hover:bg-slate-50"}`}>
                          <input type="radio" name="kargo" disabled={off} checked={pick === f.id} onChange={() => setPick(f.id)} />
                          <span className="flex-1 font-medium">{f.id === "-1" ? "Otomatik (en ucuz firma)" : f.name}</span>
                          {f.id !== "-1" && f.price?.includes(" · ") && <span className="text-[11px] text-muted-foreground">{f.price.split(" · ")[1]}</span>}
                          <span className="w-24 text-right text-xs text-slate-600 tabular-nums">{f.id === "-1" ? "" : f.amount != null ? `${f.amount.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ₺` : f.price ?? "—"}</span>
                        </label>
                      );
                    })}
                  </div>
                )}

                <div className="flex gap-2">
                  {o.kargonomi_shipment_id && (
                    <Button variant="outline" disabled={!!busy} onClick={() => run("cancel", { op: "cancel" })}>Vazgeç</Button>
                  )}
                  <Button className="flex-1 gap-1.5 bg-purple-600 hover:bg-purple-700" disabled={!!busy || !pick || (!!draftProv && draftProv !== chosen)}
                    onClick={() => run("confirm", { op: "confirm", provider_id: pick })}>
                    {busy === "confirm" ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />} Bu firmayla gönder
                  </Button>
                </div>
              </div>
            )}

            {err && (
              <div className="flex items-start gap-2 bg-red-50 border border-red-200 rounded-lg p-3 text-red-700">
                <AlertCircle size={16} className="shrink-0 mt-0.5" /> {err}
              </div>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

"use client";

/* eslint-disable @typescript-eslint/no-explicit-any */

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Users, TrendingUp, Banknote, CheckCircle2, XCircle, Clock, Pencil } from "lucide-react";
import { cn } from "@/lib/utils";
import { ledgerLabel } from "@/lib/affiliate-cash";
import AffiliateCreateForm from "@/components/admin/AffiliateCreateForm";

type Affiliate = {
  id: string;
  code: string;
  status: string;
  commission_rate: number;
  total_clicks: number;
  total_orders: number;
  total_earnings: number;
  total_paid: number;
  credit_balance: number;
  cash_balance: number;        // nakit / havale alacağı (src/lib/affiliate-cash.ts)
  payout_method: string;
  created_at: string;
  application_answers: any;
  profiles: { first_name: string | null; last_name: string | null; email: string | null } | null;
};

const affName = (a: Affiliate) => `${a.profiles?.first_name ?? ""} ${a.profiles?.last_name ?? ""}`.trim() || "—";

type Conversion = {
  id: string;
  affiliate_id: string;
  order_id: string;
  order_amount: number;
  commission_rate: number;
  commission_amount: number;
  status: string;
  created_at: string;
};

export default function AdminAffiliatesPage() {
  const [affiliates, setAffiliates] = useState<Affiliate[]>([]);
  const [conversions, setConversions] = useState<Conversion[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [activeView, setActiveView] = useState<"affiliates" | "conversions" | "payout" | "rates">("affiliates");

  // ── Hakediş (dönemsel YeriHisset Kredisi) ────────────────────────────────
  function lastMonthPeriod(): string {
    const d = new Date();
    d.setDate(1);
    d.setMonth(d.getMonth() - 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  }
  const [period, setPeriod] = useState<string>(lastMonthPeriod());
  // Panodan "Hakediş işlenecek" → ?view=payout&period=YYYY-MM (o dönem açılır)
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (q.get("view") === "payout") setActiveView("payout"); // eslint-disable-line react-hooks/set-state-in-effect
    const p = q.get("period");
    if (p && /^\d{4}-\d{2}$/.test(p)) setPeriod(p);
  }, []);
  const [payoutBusy, setPayoutBusy] = useState(false);
  const [payoutPreview, setPayoutPreview] = useState<any | null>(null);
  const [payoutMsg, setPayoutMsg] = useState<string | null>(null);
  // "Kendi siparişi olabilir" (ortağın telefonu / adresi / adı) — yönetici işaretlerse komisyon yine yazılır
  const [includeSuspects, setIncludeSuspects] = useState<Set<string>>(new Set());
  // Önizlemede ortağın sipariş dökümü açık mı (kullanıcı 2026-12-01: sipariş no, tutar, matrah, oran)
  const [openAff, setOpenAff] = useState<Set<string>>(new Set());

  // ── Nakit / havale: "Ödeme yaptım" + hareketler ──────────────────────────
  const tl = (n: number) => `₺${Number(n || 0).toLocaleString("tr-TR", { minimumFractionDigits: 2 })}`;
  const [payForm, setPayForm] = useState<{ id: string; amount: string; method: "havale" | "nakit"; paid_on: string; note: string } | null>(null);
  const [payBusy, setPayBusy] = useState(false);
  const [payMsg, setPayMsg] = useState<string | null>(null);
  const [ledgerFor, setLedgerFor] = useState<string | null>(null);
  const [ledger, setLedger] = useState<any[]>([]);

  async function openLedger(id: string) {
    if (ledgerFor === id) { setLedgerFor(null); return; }
    setLedgerFor(id);
    setLedger([]);
    // Tek hesap (2026-12-01): YeriHisset Kredisi hareketleri (hakediş, sepette kullanım, nakit / havale ödemesi) +
    // eski alacak defteri (2026-11-29 – 12-01 arası nakit seçilen hakedişler) birlikte, en yeni üstte
    const [{ data: a }, { data: b }] = await Promise.all([
      (supabase as any).from("store_credit_ledger").select("id, type, amount, balance_after, period, note, created_at").eq("affiliate_id", id).order("created_at", { ascending: false }).limit(100),
      (supabase as any).from("affiliate_cash_ledger").select("*").eq("affiliate_id", id).order("created_at", { ascending: false }).limit(100),
    ]);
    setLedger([...(a || []), ...((b || []) as any[]).map((x) => ({ ...x, legacy: true }))]
      .sort((x: any, y: any) => String(y.created_at).localeCompare(String(x.created_at))));
  }

  async function savePayment() {
    if (!payForm) return;
    setPayBusy(true);
    setPayMsg(null);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const res = await fetch("/api/admin/affiliate/payout", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}) },
        body: JSON.stringify({ mode: "cash_payment", payment: { affiliate_id: payForm.id, amount: payForm.amount, method: payForm.method, paid_on: payForm.paid_on, note: payForm.note } }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) { setPayMsg(data.error || "Kaydedilemedi."); return; }
      const id = payForm.id;
      setPayForm(null);
      await fetchData();
      if (ledgerFor === id) { setLedgerFor(null); void openLedger(id); }
    } catch {
      setPayMsg("Bağlantı hatası.");
    } finally {
      setPayBusy(false);
    }
  }

  async function runPayout(mode: "preview" | "commit") {
    setPayoutBusy(true);
    setPayoutMsg(null);
    if (mode === "preview") setPayoutPreview(null);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const res = await fetch("/api/admin/affiliate/payout", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}),
        },
        body: JSON.stringify({ period, mode, include: [...includeSuspects] }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setPayoutMsg(data.error || "İşlem başarısız.");
        return;
      }
      if (mode === "preview") {
        setPayoutPreview(data);
        setIncludeSuspects(new Set(data.includedSuspects || []));
        if (!data.summary?.length && !data.suspects?.length) setPayoutMsg("Bu dönemde işlenecek hakediş bulunamadı.");
      } else {
        setPayoutMsg(`✓ ${data.committed} sipariş işlendi, toplam ₺${Number(data.grandTotal).toLocaleString("tr-TR", { minimumFractionDigits: 2 })} ortakların hesabına yazıldı. Nakit / havale gönderdiğinde Satış Ortakları'nda “Nakit / havale gönderdim” de${data.emailed ? `; ${data.emailed} ortağa e-posta gönderildi` : ""}.`);
        setPayoutPreview(null);
        setIncludeSuspects(new Set());
        fetchData();
      }
    } catch {
      setPayoutMsg("Bağlantı hatası.");
    } finally {
      setPayoutBusy(false);
    }
  }

  useEffect(() => {
    fetchData();
  }, []);

  async function fetchData() {
    setLoading(true);

    const [{ data: affs }, { data: convs }] = await Promise.all([
      supabase
        .from("affiliate_profiles")
        .select("*, profiles(first_name, last_name, email)")
        .order("created_at", { ascending: false }),
      supabase
        .from("affiliate_conversions")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(100),
    ]);

    setAffiliates((affs as Affiliate[]) || []);
    setConversions((convs as Conversion[]) || []);
    setLoading(false);
  }

  // ── Komisyon oranları: ortak bazlı + yeni başvurular için varsayılan ──
  const [rateEdit, setRateEdit] = useState<{ id: string; value: string } | null>(null);
  const [rateMsg, setRateMsg] = useState<string | null>(null);
  const [defaultRate, setDefaultRate] = useState<string>("10");
  const [settingsId, setSettingsId] = useState<string | null>(null);
  const [defaultSaved, setDefaultSaved] = useState(false);

  useEffect(() => {
    (async () => {
      const { data } = await (supabase as any).from("settings").select("id, affiliate_default_rate").limit(1).maybeSingle();
      if (data) { setSettingsId(data.id); setDefaultRate(String(Number(data.affiliate_default_rate ?? 10))); }
    })();
  }, []);

  function parseRate(v: string): number | null {
    const n = Number(String(v).replace(",", "."));
    return Number.isFinite(n) && n >= 0 && n <= 50 ? Math.round(n * 100) / 100 : null;
  }

  async function saveRate() {
    if (!rateEdit) return;
    const n = parseRate(rateEdit.value);
    if (n === null) { setRateMsg("Oran 0 ile 50 arasında olmalı."); return; }
    const { error } = await (supabase as any).from("affiliate_profiles").update({ commission_rate: n }).eq("id", rateEdit.id);
    if (error) { setRateMsg("Kaydedilemedi: " + error.message); return; }
    setRateEdit(null);
    setRateMsg(null);
    fetchData();
  }

  async function saveDefaultRate() {
    const n = parseRate(defaultRate);
    if (n === null || !settingsId) { setRateMsg("Varsayılan oran 0 ile 50 arasında olmalı."); return; }
    const { error } = await (supabase as any).from("settings").update({ affiliate_default_rate: n }).eq("id", settingsId);
    if (error) { setRateMsg("Kaydedilemedi: " + error.message); return; }
    setRateMsg(null);
    setDefaultSaved(true);
    setTimeout(() => setDefaultSaved(false), 2000);
  }

  async function updateAffiliateStatus(id: string, status: string) {
    await supabase
      .from("affiliate_profiles")
      .update({ status })
      .eq("id", id);
    fetchData();
  }

  async function updateConversionStatus(id: string, status: string) {
    await supabase
      .from("affiliate_conversions")
      .update({ status })
      .eq("id", id);
    fetchData();
  }

  const totalPendingCommissions = conversions
    .filter((c) => c.status === "pending")
    .reduce((sum, c) => sum + Number(c.commission_amount), 0);

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-blue-600" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Satış Ortaklığı Yönetimi</h1>
        <p className="text-muted-foreground text-sm mt-1">
          Satış ortakları ve komisyon ödemelerini yönetin.
        </p>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: "Toplam Ortak", value: affiliates.length, icon: Users, color: "blue" },
          { label: "Aktif", value: affiliates.filter((a) => a.status === "active").length, icon: CheckCircle2, color: "green" },
          { label: "Bekleyen Komisyon", value: `₺${totalPendingCommissions.toLocaleString("tr-TR", { minimumFractionDigits: 2 })}`, icon: Clock, color: "amber" },
          { label: "Toplam Dönüşüm", value: conversions.filter((c) => c.status !== "cancelled").length, icon: TrendingUp, color: "purple" },
        ].map(({ label, value, icon: Icon, color }) => (
          <Card key={label} className="border-none shadow-sm">
            <CardContent className="p-5 flex items-center gap-4">
              <div className={cn(
                "w-12 h-12 rounded-xl flex items-center justify-center shrink-0",
                color === "blue" ? "bg-blue-50 text-blue-600" :
                color === "green" ? "bg-green-50 text-green-600" :
                color === "amber" ? "bg-amber-50 text-amber-600" :
                "bg-purple-50 text-purple-600"
              )}>
                <Icon size={24} />
              </div>
              <div>
                <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider">{label}</p>
                <p className="text-2xl font-black">{value}</p>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Tabs */}
      <div className="flex gap-2 border-b">
        {(["affiliates", "conversions", "payout", "rates"] as const).map((view) => (
          <button
            key={view}
            onClick={() => setActiveView(view)}
            className={cn(
              "px-4 py-2 text-sm font-bold border-b-2 transition-colors -mb-px",
              activeView === view
                ? "border-blue-600 text-blue-600"
                : "border-transparent text-muted-foreground hover:text-foreground"
            )}
          >
            {view === "affiliates" ? "Satış Ortakları" : view === "conversions" ? "Komisyonlar" : view === "payout" ? "Hakediş (Dönem)" : "Komisyon Ayarları"}
          </button>
        ))}
      </div>

      {/* Komisyon Ayarları: varsayılan oran + ortak bazlı oranlara genel bakış */}
      {activeView === "rates" && (
        <div className="space-y-4">
          <Card className="border-none shadow-sm">
            <CardContent className="p-5 space-y-3 text-sm">
              <p className="font-bold text-slate-800">Varsayılan komisyon oranı</p>
              <div className="flex flex-wrap items-center gap-3">
                <span className="inline-flex items-center gap-1">
                  %<input
                    value={defaultRate}
                    onChange={(e) => setDefaultRate(e.target.value)}
                    className="w-20 h-9 rounded-md border px-2"
                    inputMode="decimal"
                  />
                </span>
                <Button size="sm" onClick={saveDefaultRate}>{defaultSaved ? "✓ Kaydedildi" : "Kaydet"}</Button>
              </div>
              <ul className="text-xs text-muted-foreground list-disc pl-4 space-y-1">
                <li>Yeni onaylanan ortaklara bu oran verilir; /affiliate tanıtım sayfasında da bu oran yazar.</li>
                <li>Mevcut ortakların oranı değişmez — aşağıdan ya da Satış Ortakları listesinde “%… komisyon” yazısına tıklayarak tek tek değiştirilir.</li>
                <li>Hakediş, “Hesaba İşle” anındaki orana göre hesaplanır — ay ortasında değiştirirsen o ayın tamamına yeni oran uygulanır.</li>
              </ul>
              {rateMsg && <p className="text-xs font-bold text-red-600">{rateMsg}</p>}
            </CardContent>
          </Card>

          <Card className="border-none shadow-sm">
            <CardContent className="p-5">
              <p className="font-bold text-slate-800 text-sm mb-3">Ortak bazlı oranlar</p>
              {affiliates.length === 0 ? (
                <p className="text-sm text-muted-foreground">Henüz satış ortağı yok.</p>
              ) : (
                <div className="divide-y">
                  {affiliates.map((aff) => {
                    const differs = Number(aff.commission_rate) !== Number(String(defaultRate).replace(",", "."));
                    return (
                      <div key={aff.id} className="flex flex-wrap items-center gap-3 py-2.5 text-sm">
                        <span className="font-semibold text-slate-900 min-w-[160px]">{affName(aff)}</span>
                        <span className="font-mono text-xs text-blue-600">{aff.code}</span>
                        {aff.status !== "active" && <Badge variant="secondary" className="text-[10px]">Askıda</Badge>}
                        <span className="ml-auto inline-flex items-center gap-2">
                          {differs && <span className="text-[10px] font-bold text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded">Özel oran</span>}
                          {rateEdit?.id === aff.id ? (
                            <span className="inline-flex items-center gap-1">
                              %<input
                                autoFocus
                                value={rateEdit.value}
                                onChange={(e) => setRateEdit({ id: aff.id, value: e.target.value })}
                                onKeyDown={(e) => { if (e.key === "Enter") saveRate(); if (e.key === "Escape") setRateEdit(null); }}
                                className="w-16 h-7 rounded-md border px-2 text-sm"
                                inputMode="decimal"
                              />
                              <Button size="sm" className="h-7 px-2 text-xs" onClick={saveRate}>Kaydet</Button>
                              <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => setRateEdit(null)}>Vazgeç</Button>
                            </span>
                          ) : (
                            <button
                              onClick={() => { setRateEdit({ id: aff.id, value: String(aff.commission_rate) }); setRateMsg(null); }}
                              className="inline-flex items-center gap-1 rounded-md px-2 py-1 hover:bg-slate-100 font-bold text-slate-800"
                              title="Oranı değiştir"
                            >
                              %{aff.commission_rate} <Pencil size={12} />
                            </button>
                          )}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {activeView === "affiliates" && (
        <div className="space-y-3">
          <AffiliateCreateForm defaultRate={defaultRate} onCreated={fetchData} />
          {rateMsg && <p className="text-xs font-bold text-red-600">{rateMsg}</p>}
          {affiliates.length === 0 ? (
            <Card className="border-none shadow-sm">
              <CardContent className="p-12 text-center text-muted-foreground">
                Henüz affiliate başvurusu yok.
              </CardContent>
            </Card>
          ) : (
            affiliates.map((aff) => (
              <Card key={aff.id} className="border-none shadow-sm">
                <CardContent className="p-5">
                  <div className="flex flex-wrap items-start gap-4 justify-between">
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-black text-slate-900">{affName(aff)}</span>
                        <span className="text-xs text-muted-foreground">{aff.profiles?.email}</span>
                        <Badge
                          className={cn(
                            "text-[10px] font-bold border-none",
                            aff.status === "active" ? "bg-green-100 text-green-700" : "bg-red-100 text-red-700"
                          )}
                        >
                          {aff.status === "active" ? "Aktif" : "Askıya Alındı"}
                        </Badge>
                      </div>
                      <div className="flex items-center gap-3 text-sm text-muted-foreground flex-wrap">
                        <span className="font-mono font-bold text-blue-600">?ref={aff.code}</span>
                        {rateEdit?.id === aff.id ? (
                          <span className="inline-flex items-center gap-1">
                            %<input
                              autoFocus
                              value={rateEdit.value}
                              onChange={(e) => setRateEdit({ id: aff.id, value: e.target.value })}
                              onKeyDown={(e) => { if (e.key === "Enter") saveRate(); if (e.key === "Escape") setRateEdit(null); }}
                              className="w-16 h-7 rounded-md border px-2 text-sm text-slate-900"
                              inputMode="decimal"
                            />
                            <Button size="sm" className="h-7 px-2 text-xs" onClick={saveRate}>Kaydet</Button>
                            <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => setRateEdit(null)}>Vazgeç</Button>
                          </span>
                        ) : (
                          <button
                            onClick={() => { setRateEdit({ id: aff.id, value: String(aff.commission_rate) }); setRateMsg(null); }}
                            className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 hover:bg-slate-100 text-slate-700 font-bold"
                            title="Oranı değiştir"
                          >
                            %{aff.commission_rate} komisyon <Pencil size={12} />
                          </button>
                        )}
                        <span>{aff.total_clicks ?? 0} tıklama</span>
                        <span>
                          {conversions.filter((c) => c.affiliate_id === aff.id && c.status !== "cancelled").length} satış
                        </span>
                        <span>
                          ₺{conversions
                            .filter((c) => c.affiliate_id === aff.id && c.status !== "cancelled")
                            .reduce((sum, c) => sum + Number(c.commission_amount), 0)
                            .toLocaleString("tr-TR", { minimumFractionDigits: 2 })} komisyon
                        </span>
                        <span className="font-bold text-green-700">
                          ₺{Number(aff.credit_balance ?? 0).toLocaleString("tr-TR", { minimumFractionDigits: 2 })} YHK bakiye
                        </span>
                        {/* Eski alacak (2026-11-29 – 12-01 arası nakit seçilen hakediş) — kalmadıysa görünmez */}
                        {Number(aff.cash_balance) !== 0 && (
                          <span className="font-bold text-amber-700" data-aff-cash-balance>{tl(aff.cash_balance)} eski alacak (nakit / havale)</span>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-2 pt-1">
                        {Number(aff.credit_balance) > 0 && (
                          <Button size="sm" variant="outline" className="h-7 text-xs font-bold" data-aff-pay
                            onClick={() => { setPayMsg(null); setPayForm({ id: aff.id, amount: String(Number(aff.credit_balance)), method: "havale", paid_on: new Date().toISOString().slice(0, 10), note: "" }); }}>
                            <Banknote size={13} className="mr-1" /> Nakit / havale gönderdim
                          </Button>
                        )}
                        <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => openLedger(aff.id)}>
                          {ledgerFor === aff.id ? "Hareketleri gizle" : "Hesap hareketleri"}
                        </Button>
                      </div>
                      {payForm?.id === aff.id && (
                        <div className="mt-2 flex flex-wrap items-end gap-2 rounded-lg border border-amber-200 bg-amber-50/60 p-3 text-sm">
                          <p className="w-full text-xs text-slate-600">Gönderdiğin tutar ortağın hesabındaki <b>{tl(aff.credit_balance)}</b> bakiyeden düşer (en fazla bu kadar).</p>
                          <label className="space-y-1"><span className="block text-[11px] font-bold text-slate-500">Gönderilen tutar (₺)</span>
                            <input value={payForm.amount} onChange={(e) => setPayForm({ ...payForm, amount: e.target.value })} inputMode="decimal" className="h-8 w-28 rounded-md border px-2" /></label>
                          <label className="space-y-1"><span className="block text-[11px] font-bold text-slate-500">Yöntem</span>
                            <select value={payForm.method} onChange={(e) => setPayForm({ ...payForm, method: e.target.value === "nakit" ? "nakit" : "havale" })} className="h-8 rounded-md border px-2">
                              <option value="havale">Havale</option><option value="nakit">Nakit</option>
                            </select></label>
                          <label className="space-y-1"><span className="block text-[11px] font-bold text-slate-500">Gün</span>
                            <input type="date" value={payForm.paid_on} onChange={(e) => setPayForm({ ...payForm, paid_on: e.target.value })} className="h-8 rounded-md border px-2" /></label>
                          <label className="space-y-1 flex-1 min-w-[160px]"><span className="block text-[11px] font-bold text-slate-500">Not (isteğe bağlı)</span>
                            <input value={payForm.note} onChange={(e) => setPayForm({ ...payForm, note: e.target.value })} placeholder="ör. Ekim hakedişi" className="h-8 w-full rounded-md border px-2" /></label>
                          <Button size="sm" className="h-8 font-bold" disabled={payBusy} onClick={savePayment}>{payBusy ? "Kaydediliyor…" : "Kaydet"}</Button>
                          <Button size="sm" variant="ghost" className="h-8" onClick={() => setPayForm(null)}>Vazgeç</Button>
                          {payMsg && <p className="w-full text-xs font-bold text-red-600">{payMsg}</p>}
                        </div>
                      )}
                      {ledgerFor === aff.id && (
                        <div className="mt-2 rounded-lg border border-slate-200 text-xs divide-y" data-aff-ledger>
                          {ledger.length === 0 ? <p className="p-3 text-muted-foreground">Henüz hareket yok.</p> : ledger.map((l) => (
                            <div key={l.id} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 px-3 py-2">
                              <span className="text-slate-500 w-20">{new Date(l.paid_on || l.created_at).toLocaleDateString("tr-TR")}</span>
                              <span className="font-semibold text-slate-800 flex-1 min-w-[140px]">
                                {ledgerLabel(l)}{l.legacy ? " · eski alacak" : ""}
                                {l.note && (l.type === "payment" || l.type === "cash_payout") && <span className="font-normal text-slate-500"> · {l.note}</span>}
                              </span>
                              <span className={cn("font-bold", Number(l.amount) >= 0 ? "text-green-700" : "text-slate-700")}>{Number(l.amount) >= 0 ? "+" : "−"}{tl(Math.abs(Number(l.amount)))}</span>
                              <span className="text-slate-500 w-28 text-right">kalan {tl(l.balance_after)}</span>
                            </div>
                          ))}
                        </div>
                      )}
                      {aff.application_answers && (
                        <div className="text-xs text-muted-foreground mt-1">
                          Platform: {aff.application_answers.platform} ·
                          Takipçi: {aff.application_answers.audience_size} ·
                          İçerik: {aff.application_answers.content_type}
                        </div>
                      )}
                    </div>
                    <div className="flex gap-2">
                      {aff.status === "active" ? (
                        <Button
                          size="sm"
                          variant="outline"
                          className="text-red-600 border-red-200 hover:bg-red-50 font-bold"
                          onClick={() => updateAffiliateStatus(aff.id, "suspended")}
                        >
                          <XCircle size={14} className="mr-1" /> Askıya Al
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          className="bg-green-600 hover:bg-green-700 font-bold"
                          onClick={() => updateAffiliateStatus(aff.id, "active")}
                        >
                          <CheckCircle2 size={14} className="mr-1" /> Aktifleştir
                        </Button>
                      )}
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))
          )}
        </div>
      )}

      {activeView === "payout" && (
        <div className="space-y-5">
          <Card className="border-none shadow-sm">
            <CardContent className="p-5 space-y-4">
              <div>
                <h3 className="font-black text-slate-900">Dönemsel Hakediş Hesaplama</h3>
                <p className="text-sm text-muted-foreground mt-1">
                  Seçilen ay içinde <b>ödeme + sevkiyat + fatura tamamlanan</b>, iade edilmemiş, atıflı
                  (link veya affiliate kuponu) siparişlerden komisyonu hesaplar: <b>ürün tutarı − indirim − iade = matrah</b> (kargo hariç),
                  <b>matrah × oran = komisyon</b>. Önizlemede ortağın adına tıklayınca sipariş sipariş döküm açılır. “Hesaba İşle”
                  tutarı ortağın hesabına yazar; nakit / havale gönderdiğinde Satış Ortakları&apos;nda <b>“Nakit / havale gönderdim”</b>
                  de, aynı hesaptan düşer. Aynı sipariş iki kez işlenmez.
                </p>
              </div>
              <div className="flex flex-wrap items-end gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-bold uppercase text-muted-foreground">Dönem (Ay)</label>
                  <input
                    type="month"
                    value={period}
                    onChange={(e) => { setPeriod(e.target.value); setPayoutPreview(null); setPayoutMsg(null); }}
                    className="h-10 rounded-lg border border-slate-200 px-3 text-sm font-mono"
                  />
                </div>
                <Button onClick={() => runPayout("preview")} disabled={payoutBusy || !period} variant="outline" className="font-bold h-10">
                  {payoutBusy ? "Hesaplanıyor…" : "Hesapla (Önizleme)"}
                </Button>
                {(payoutPreview?.summary?.length > 0 || payoutPreview?.suspects?.length > 0) && (
                  <Button
                    onClick={() => {
                      if (confirm(`${payoutPreview.period} dönemi için toplam ₺${Number(payoutPreview.grandTotal).toLocaleString("tr-TR", { minimumFractionDigits: 2 })} ortakların hesabına işlenecek. Onaylıyor musunuz?`)) runPayout("commit");
                    }}
                    disabled={payoutBusy}
                    className="bg-green-600 hover:bg-green-700 font-bold h-10 gap-1.5"
                  >
                    <Banknote size={15} /> Hesaba İşle
                  </Button>
                )}
              </div>
              {payoutMsg && (
                <div className={cn("text-sm font-medium rounded-lg px-3 py-2",
                  payoutMsg.startsWith("✓") ? "bg-green-50 text-green-700 border border-green-100" : "bg-amber-50 text-amber-700 border border-amber-100")}>
                  {payoutMsg}
                </div>
              )}
            </CardContent>
          </Card>

          {payoutPreview?.suspects?.length > 0 && (
            <Card className="border-none shadow-sm border-l-4 border-l-amber-400">
              <CardContent className="p-5 space-y-2">
                <h4 className="font-bold text-slate-800">Kendi siparişi olabilir — komisyon yazılmayacak</h4>
                <p className="text-xs text-muted-foreground">Teslimat telefonu, adresi ya da alıcı adı ortağınkiyle aynı (ortak kendi linkiyle başka e-postayla almış olabilir). Gerçek müşteriyse işaretle, önizlemeyi yenile; “Hesaba İşle”de işaretsizler komisyonsuz kapanır.</p>
                <div className="divide-y">
                  {payoutPreview.suspects.map((x: any) => (
                    <label key={x.order_id} className="flex items-center gap-3 py-2 cursor-pointer">
                      <input type="checkbox" className="h-4 w-4 accent-green-600" checked={includeSuspects.has(x.order_id)}
                        onChange={(e) => setIncludeSuspects((prev) => { const n = new Set(prev); if (e.target.checked) n.add(x.order_id); else n.delete(x.order_id); return n; })} />
                      <span className="min-w-0 flex-1">
                        <span className="font-bold text-slate-900">{x.label}</span> <span className="text-xs text-muted-foreground">· {x.name || x.code} ({x.code}) · {x.reason}</span>
                      </span>
                      <span className="text-sm font-bold text-slate-500 shrink-0">₺{Number(x.commission).toLocaleString("tr-TR", { minimumFractionDigits: 2 })}</span>
                    </label>
                  ))}
                </div>
                {includeSuspects.size > 0 && (
                  <Button size="sm" variant="outline" onClick={() => runPayout("preview")} disabled={payoutBusy} className="font-bold">İşaretlileri dahil edip önizlemeyi yenile</Button>
                )}
              </CardContent>
            </Card>
          )}

          {payoutPreview?.summary?.length > 0 && (
            <Card className="border-none shadow-sm">
              <CardContent className="p-5">
                <div className="flex items-center justify-between mb-3">
                  <h4 className="font-bold text-slate-800">{payoutPreview.period} — Önizleme</h4>
                  <span className="text-sm font-black text-green-600">
                    Toplam ₺{Number(payoutPreview.grandTotal).toLocaleString("tr-TR", { minimumFractionDigits: 2 })}
                    <span className="text-xs font-medium text-muted-foreground"> · {payoutPreview.orderCount} sipariş</span>
                  </span>
                </div>
                <div className="divide-y">
                  {payoutPreview.summary.map((s: any) => (
                    <div key={s.affiliate_id} className="py-2.5" data-payout-aff>
                      <button type="button" className="w-full flex items-center justify-between gap-3 text-left"
                        onClick={() => setOpenAff((prev) => { const n = new Set(prev); if (n.has(s.affiliate_id)) n.delete(s.affiliate_id); else n.add(s.affiliate_id); return n; })}>
                        <div className="min-w-0">
                          <p className="font-bold text-slate-900 truncate">{s.name || s.email || "—"}</p>
                          <p className="text-xs text-muted-foreground">
                            <span className="font-mono text-blue-600">?ref={s.code}</span> · {s.order_count} sipariş · hesapta şu an {tl(s.credit_balance)}
                            <span className="ml-1 font-semibold text-slate-600 underline">{openAff.has(s.affiliate_id) ? "dökümü gizle" : "siparişleri gör"}</span>
                          </p>
                        </div>
                        <p className="font-black text-green-600 shrink-0">+{tl(s.total_commission)}</p>
                      </button>
                      {openAff.has(s.affiliate_id) && (
                        <div className="mt-2 overflow-x-auto rounded-lg border border-slate-200" data-payout-orders>
                          <table className="w-full min-w-[760px] text-xs">
                            <thead className="bg-slate-50 text-slate-500"><tr className="text-left">
                              <th className="p-2">Sipariş</th><th className="p-2">Sipariş günü</th><th className="p-2">Tamamlandı</th><th className="p-2">Müşteri</th><th className="p-2">Atıf</th>
                              <th className="p-2 text-right">Ödenen (kargo dahil)</th><th className="p-2 text-right">Ürün tutarı</th><th className="p-2 text-right">İndirim</th><th className="p-2 text-right">İade</th>
                              <th className="p-2 text-right">Matrah</th><th className="p-2 text-right">Oran</th><th className="p-2 text-right">Komisyon</th>
                            </tr></thead>
                            <tbody>
                              {(s.orders || []).map((o: any) => (
                                <tr key={o.order_id} className="border-t">
                                  <td className="p-2 font-bold"><a href={`/admin/orders?id=${o.order_id}`} target="_blank" rel="noreferrer" className="text-blue-700 hover:underline">{o.label}</a></td>
                                  <td className="p-2">{o.created_at ? new Date(o.created_at).toLocaleDateString("tr-TR") : "—"}</td>
                                  <td className="p-2">{o.completed_at ? new Date(o.completed_at).toLocaleDateString("tr-TR") : "—"}</td>
                                  <td className="p-2">{o.customer || "—"}</td>
                                  <td className="p-2">{o.via}</td>
                                  <td className="p-2 text-right">{tl(o.order_total)}</td>
                                  <td className="p-2 text-right">{tl(o.items_total)}</td>
                                  <td className="p-2 text-right">{o.discount ? `−${tl(o.discount)}` : "—"}</td>
                                  <td className="p-2 text-right">{o.refunded ? `−${tl(o.refunded)}` : "—"}</td>
                                  <td className="p-2 text-right font-semibold">{tl(o.matrah)}</td>
                                  <td className="p-2 text-right">%{o.rate}</td>
                                  <td className="p-2 text-right font-black text-green-700">{tl(o.commission)}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
                <p className="text-[11px] text-muted-foreground mt-3">
                  Bu bir önizlemedir; hesaplara yansıması için “Hesaba İşle”ye basın.
                </p>
              </CardContent>
            </Card>
          )}

          {/* Süreçteki atıflı siparişler (kullanıcı 2026-12-01: "işin başında sürecin sağlıklı ilerlediğini görmek istiyorum") */}
          {payoutPreview && (
            <Card className="border-none shadow-sm" data-payout-pending>
              <CardContent className="p-5 space-y-2">
                <h4 className="font-bold text-slate-800">Süreçteki siparişler — hakedişi henüz doğmadı ({(payoutPreview.pending || []).length})</h4>
                <p className="text-xs text-muted-foreground">Ortağa atıflı, son 120 günün tamamlanmamış siparişleri ve bekledikleri adım. Tamamlandığı ayın hakedişine girer. Komisyon tahminidir (kargo dahil tutar üzerinden); kesini hakedişte hesaplanır.</p>
                {(payoutPreview.pending || []).length === 0 ? <p className="text-sm text-muted-foreground">Bekleyen sipariş yok.</p> : (
                  <div className="overflow-x-auto rounded-lg border border-slate-200">
                    <table className="w-full min-w-[640px] text-xs">
                      <thead className="bg-slate-50 text-slate-500"><tr className="text-left">
                        <th className="p-2">Sipariş</th><th className="p-2">Gün</th><th className="p-2">Ortak</th><th className="p-2">Müşteri</th><th className="p-2">Atıf</th>
                        <th className="p-2 text-right">Tutar</th><th className="p-2 text-right">Tahmini komisyon</th><th className="p-2">Bekleyen adım</th>
                      </tr></thead>
                      <tbody>
                        {payoutPreview.pending.map((o: any) => (
                          <tr key={o.order_id} className="border-t">
                            <td className="p-2 font-bold"><a href={`/admin/orders?id=${o.order_id}`} target="_blank" rel="noreferrer" className="text-blue-700 hover:underline">{o.label}</a></td>
                            <td className="p-2">{new Date(o.created_at).toLocaleDateString("tr-TR")}</td>
                            <td className="p-2">{o.name || o.code} <span className="font-mono text-blue-600">({o.code})</span></td>
                            <td className="p-2">{o.customer || "—"}</td>
                            <td className="p-2">{o.via}</td>
                            <td className="p-2 text-right">{tl(o.total)}</td>
                            <td className="p-2 text-right">~{tl(o.estimate)}</td>
                            <td className="p-2 font-semibold text-amber-700">{o.stage}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </CardContent>
            </Card>
          )}
        </div>
      )}

      {activeView === "conversions" && (
        <div className="space-y-3">
          {conversions.length === 0 ? (
            <Card className="border-none shadow-sm">
              <CardContent className="p-12 text-center text-muted-foreground">
                Henüz komisyon kaydı yok.
              </CardContent>
            </Card>
          ) : (
            conversions.map((conv) => {
              const aff = affiliates.find((a) => a.id === conv.affiliate_id);
              return (
                <Card key={conv.id} className="border-none shadow-sm">
                  <CardContent className="p-5 flex flex-wrap items-center justify-between gap-4">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-slate-900">
                          {aff?.profiles?.first_name} {aff?.profiles?.last_name}
                        </span>
                        <span className="font-mono text-xs text-blue-600">?ref={aff?.code}</span>
                      </div>
                      <div className="text-sm text-muted-foreground">
                        Sipariş #{conv.order_id.slice(0, 8)} · ₺{Number(conv.order_amount).toLocaleString("tr-TR")} ·
                        {new Date(conv.created_at).toLocaleDateString("tr-TR")}
                      </div>
                    </div>
                    <div className="flex items-center gap-4">
                      <div className="text-right">
                        <p className="font-black text-green-600">
                          +₺{Number(conv.commission_amount).toLocaleString("tr-TR", { minimumFractionDigits: 2 })}
                        </p>
                        <p className="text-xs text-muted-foreground">%{conv.commission_rate}</p>
                      </div>
                      <Badge
                        className={cn(
                          "font-bold border-none",
                          conv.status === "paid" ? "bg-green-100 text-green-700" :
                          conv.status === "approved" ? "bg-blue-100 text-blue-700" :
                          conv.status === "cancelled" ? "bg-red-100 text-red-700" :
                          "bg-amber-100 text-amber-700"
                        )}
                      >
                        {conv.status === "paid" ? "Ödendi" :
                         conv.status === "approved" ? "Onaylandı" :
                         conv.status === "cancelled" ? "İptal" : "Bekliyor"}
                      </Badge>
                      <div className="flex gap-1">
                        {conv.status === "pending" && (
                          <Button
                            size="sm"
                            className="bg-blue-600 hover:bg-blue-700 font-bold h-8 text-xs"
                            onClick={() => updateConversionStatus(conv.id, "approved")}
                          >
                            Onayla
                          </Button>
                        )}
                        {conv.status === "approved" && (
                          <Button
                            size="sm"
                            className="bg-green-600 hover:bg-green-700 font-bold h-8 text-xs"
                            onClick={() => updateConversionStatus(conv.id, "paid")}
                          >
                            <Banknote size={12} className="mr-1" /> Ödendi
                          </Button>
                        )}
                        {(conv.status === "pending" || conv.status === "approved") && (
                          <Button
                            size="sm"
                            variant="outline"
                            className="text-red-600 border-red-200 h-8 text-xs"
                            onClick={() => updateConversionStatus(conv.id, "cancelled")}
                          >
                            İptal
                          </Button>
                        )}
                      </div>
                    </div>
                  </CardContent>
                </Card>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}

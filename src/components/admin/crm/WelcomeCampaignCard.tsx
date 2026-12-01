"use client";

/* eslint-disable @typescript-eslint/no-explicit-any */
// HOŞ GELDİN — ESKİ SİTE MÜŞTERİLERİ (kullanıcı 2026-12-01): CRM › Kampanyalar'ın en üstü. Kullanıcının planı: kişileri getir →
// 10 uygun kişiyi seç → gönder → siteyi / ziyaretçileri izle → 15-20 dk sonra sonraki 10. Son 3 günde e-posta alanlar ve
// zaten hoş geldin almışlar seçilmez. Sunucu: /api/admin/crm/campaigns (welcome_audience / welcome_send), src/lib/welcome-legacy.ts
import { useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Loader2, Users, Send, Sparkles, FlaskConical } from "lucide-react";
import { siteAlert, siteConfirm } from "@/components/ui/site-dialog";

type Row = { user_id: string; email: string; first_name: string | null; last_name: string | null; consent: boolean; has_password: boolean;
  order_count: number; last_order_at: string | null; last_mailed_at: string | null; welcomed_at: string | null; coupon_used: boolean };

async function api(body: Record<string, unknown>) {
  const { data: { session } } = await supabase.auth.getSession();
  const r = await fetch("/api/admin/crm/campaigns", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}) },
    body: JSON.stringify(body),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
  return j;
}
const daysAgo = (iso: string | null) => (iso ? Math.floor((Date.now() - new Date(iso).getTime()) / 86400000) : null);
const ago = (iso: string | null) => { const d = daysAgo(iso); return d === null ? "—" : d === 0 ? "bugün" : `${d} gün önce`; };

export default function WelcomeCampaignCard() {
  const [source, setSource] = useState<"woo_yerihisset" | "woo_attipas">("woo_yerihisset");
  const [rows, setRows] = useState<Row[] | null>(null);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [skipDays, setSkipDays] = useState("3");
  const [busy, setBusy] = useState<"" | "load" | "test" | "send">("");

  const skip = Number(skipDays) || 0;
  const eligible = (r: Row) => !r.welcomed_at && !(skip && r.last_mailed_at && (daysAgo(r.last_mailed_at) ?? 999) < skip);
  const stats = useMemo(() => {
    const all = rows || [];
    const sent = all.filter((r) => r.welcomed_at);
    return { total: all.length, eligible: all.filter(eligible).length, sent: sent.length,
      password: sent.filter((r) => r.has_password).length, used: sent.filter((r) => r.coupon_used).length };
  }, [rows, skip]); // eslint-disable-line react-hooks/exhaustive-deps

  async function load(src = source) {
    setBusy("load");
    try { setRows((await api({ op: "welcome_audience", source: src })).rows || []); setSel(new Set()); }
    catch (e: any) { siteAlert({ title: "Kişiler getirilemedi", message: e.message, tone: "danger" }); }
    finally { setBusy(""); }
  }
  function pickNext(n = 10) {
    setSel(new Set((rows || []).filter(eligible).slice(0, n).map((r) => r.user_id)));
  }
  async function test() {
    setBusy("test");
    try {
      const r = await api({ op: "welcome_send", source, test: true });
      siteAlert({ title: "Deneme kuyrukta", message: `${r.queued} deneme e-postası ${r.to} adresine birkaç dakika içinde gelir.`, tone: "success" });
    } catch (e: any) { siteAlert({ title: "Deneme gönderilemedi", message: e.message, tone: "danger" }); }
    finally { setBusy(""); }
  }
  async function send() {
    const chosen = (rows || []).filter((r) => sel.has(r.user_id));
    if (!chosen.length) return siteAlert({ message: "Listeden kişi seç (ör. “Sıradaki 10 kişiyi seç”)." });
    const c = chosen.filter((r) => r.consent).length;
    const msg = `${chosen.length} kişiye hoş geldin e-postası gidecek (${c} izinli → e-postada %10 kupon yazar, ${chosen.length - c} izinsiz → yalnız bilgilendirme).`
      + (source === "woo_yerihisset" ? `\nHepsinin hesabına %10 Dodura kuponu (30 gün) tanımlanır.` : "");
    if (!(await siteConfirm({ title: "Gönderilsin mi?", message: msg, confirmText: "Gönder" }))) return;
    setBusy("send");
    try {
      const r = await api({ op: "welcome_send", source, userIds: chosen.map((x) => x.user_id) });
      siteAlert({ title: "Kuyrukta", message: `${r.queued} e-posta birkaç dakika içinde gider${r.assigned ? ` · ${r.assigned} kişiye kupon tanımlandı` : ""}. İlk gönderimde e-posta onaya düşer: Pano › E-posta onayı › Gönder.`, tone: "success" });
      await load();
    } catch (e: any) { siteAlert({ title: "Gönderilemedi", message: e.message, tone: "danger" }); }
    finally { setBusy(""); }
  }

  const tab = (k: typeof source, label: string) => (
    <button type="button" onClick={() => { setSource(k); setRows(null); setSel(new Set()); }}
      className={`rounded-full border px-3 h-8 text-sm font-semibold ${source === k ? "border-olive-600 bg-olive-50 text-olive-800" : "border-slate-200 text-slate-600"}`}>{label}</button>
  );
  return (
    <Card data-welcome-card className="border-olive-200">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base"><Sparkles size={18} className="text-olive-600" /> Hoş geldin — eski site müşterileri</CardTitle>
        <CardDescription>
          “Sitemiz yenilendi, hesabın hazır” e-postası. Kampanya izni olmayana e-postada indirim yazmaz; kupon hesabında bekler.
          Şifresi olmayana kalıcı “Şifremi belirle” bağlantısı (45 gün), şifresi olana “Giriş yap”. Aynı kişiye ikinci kez gitmez.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          {tab("woo_yerihisset", "Eski YeriHisset müşterileri (%10 Dodura kuponu)")}
          {tab("woo_attipas", "Eski Attipas müşterileri")}
        </div>
        <div className="flex flex-wrap items-end gap-3 text-sm">
          <label className="space-y-1"><span className="block text-xs font-semibold">Son … günde e-posta alanı seçme</span>
            <Input className="h-9 w-20" inputMode="numeric" value={skipDays} onChange={(e) => setSkipDays(e.target.value.replace(/\D/g, ""))} /></label>
          <Button variant="outline" onClick={() => load()} disabled={!!busy} className="gap-1.5">{busy === "load" ? <Loader2 size={14} className="animate-spin" /> : <Users size={14} />} Kişileri getir</Button>
          <Button variant="outline" onClick={test} disabled={!!busy} className="gap-1.5" data-welcome-test>{busy === "test" ? <Loader2 size={14} className="animate-spin" /> : <FlaskConical size={14} />} Kendime deneme gönder</Button>
        </div>
        {rows && (
          <>
            <p className="text-xs text-muted-foreground" data-welcome-stats>
              {stats.total} kişi · {stats.eligible} gönderilebilir · <b>{stats.sent}</b> kişiye gitti → {stats.password} şifre belirledi / girdi · {stats.used} kuponu kullandı
            </p>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <Button size="sm" onClick={() => pickNext(10)} disabled={!!busy} data-welcome-pick>Sıradaki 10 kişiyi seç</Button>
              <button className="underline text-muted-foreground" onClick={() => setSel(new Set())}>seçimi temizle</button>
              <span className="ml-auto font-semibold">{sel.size} seçili</span>
              <Button size="sm" onClick={send} disabled={!!busy || !sel.size} className="gap-1.5" data-welcome-send>{busy === "send" ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />} Seçilenlere gönder</Button>
            </div>
            <div className="max-h-96 overflow-auto rounded-lg border">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 sticky top-0"><tr className="text-left">
                  <th className="p-2 w-8"></th><th className="p-2">Kişi</th><th className="p-2">İzin</th><th className="p-2">Şifre</th><th className="p-2">Sipariş</th><th className="p-2">Son sipariş</th><th className="p-2">Son e-posta</th><th className="p-2">Hoş geldin</th>
                </tr></thead>
                <tbody>{rows.map((r) => {
                  const ok = eligible(r);
                  return (
                    <tr key={r.user_id} className={`border-t ${ok ? "" : "text-slate-400"}`}>
                      <td className="p-2"><input type="checkbox" disabled={!ok} checked={sel.has(r.user_id)} onChange={() => { const n = new Set(sel); if (n.has(r.user_id)) n.delete(r.user_id); else n.add(r.user_id); setSel(n); }} /></td>
                      <td className="p-2"><b>{[r.first_name, r.last_name].filter(Boolean).join(" ") || "—"}</b><div className="text-muted-foreground">{r.email}</div></td>
                      <td className="p-2">{r.consent ? <span className="text-green-700 font-bold">Var</span> : "Yok"}</td>
                      <td className="p-2">{r.has_password ? "Var" : "Yok"}</td>
                      <td className="p-2">{r.order_count}</td>
                      <td className="p-2">{ago(r.last_order_at)}</td>
                      <td className="p-2">{ago(r.last_mailed_at)}</td>
                      <td className="p-2">{r.welcomed_at ? <span className="text-olive-700 font-semibold">{ago(r.welcomed_at)}{r.coupon_used ? " · kupon kullandı" : ""}</span> : "—"}</td>
                    </tr>
                  );
                })}</tbody>
              </table>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}

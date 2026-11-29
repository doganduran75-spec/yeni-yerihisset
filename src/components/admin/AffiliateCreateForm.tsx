"use client";

// "Satış ortağı ekle" (kullanıcı 2026-11-29) — sunucu: /api/admin/affiliate/create, kural: src/lib/affiliate-create.ts.
// Hesap yoksa şifresiz üye açılır, Kişiler'deki kaydı bağlanır, kupon açılır, eski sitedeki bu kodlu siparişler bağlanır.
import { useState } from "react";
import { supabase } from "@/lib/supabase";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Loader2, UserPlus } from "lucide-react";

const EMPTY = { email: "", first_name: "", last_name: "", phone: "", code: "", coupon_code: "", coupon_percent: "10", rate: "10", payout_method: "cash" };

export default function AffiliateCreateForm({ defaultRate, onCreated }: { defaultRate: string; onCreated: () => void }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ ...EMPTY, rate: defaultRate || "10" });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const set = (k: keyof typeof EMPTY, v: string) => setF((x) => ({ ...x, [k]: v }));

  async function save() {
    setBusy(true);
    setMsg(null);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const res = await fetch("/api/admin/affiliate/create", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}) },
        body: JSON.stringify(f),
      });
      const d = await res.json();
      if (!res.ok || !d.ok) { setMsg({ ok: false, text: d.error || "Kaydedilemedi." }); return; }
      setMsg({ ok: true, text: `✓ Satış ortağı eklendi (${d.account === "new" ? "yeni şifresiz üye açıldı" : "var olan üye"})${d.coupon ? ` · ${d.coupon}` : ""} · eski siteden ${d.linked} sipariş bağlandı.` });
      setF({ ...EMPTY, rate: defaultRate || "10" });
      onCreated();
    } catch {
      setMsg({ ok: false, text: "Bağlantı hatası." });
    } finally {
      setBusy(false);
    }
  }

  const inp = "h-9 w-full rounded-md border border-slate-200 px-2 text-sm";
  const lab = "block text-[11px] font-bold text-slate-500 mb-1";
  if (!open) {
    return (
      <div className="space-y-2">
        <Button size="sm" className="font-bold gap-1.5" onClick={() => { setOpen(true); setMsg(null); }} data-aff-create-open>
          <UserPlus size={15} /> Satış ortağı ekle
        </Button>
        {msg?.ok && <p className="text-sm font-medium text-green-700">{msg.text}</p>}
      </div>
    );
  }
  return (
    <Card className="border-none shadow-sm" data-aff-create>
      <CardContent className="p-5 space-y-4">
        <div>
          <h3 className="font-black text-slate-900">Satış ortağı ekle</h3>
          <p className="text-xs text-muted-foreground mt-1">
            E-postayla üye aranır; yoksa şifresiz üye açılır (ortağa e-posta gitmez). Kişiler&apos;de aynı e-postayla kayıt varsa
            bu üyeye bağlanır. Kupon kodu yazarsan kupon açılır ve eski sitede bu kodla verilmiş siparişler ortağa bağlanır.
          </p>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <label><span className={lab}>E-posta</span><input className={inp} value={f.email} onChange={(e) => set("email", e.target.value)} /></label>
          <label><span className={lab}>Ad</span><input className={inp} value={f.first_name} onChange={(e) => set("first_name", e.target.value)} /></label>
          <label><span className={lab}>Soyad</span><input className={inp} value={f.last_name} onChange={(e) => set("last_name", e.target.value)} /></label>
          <label><span className={lab}>Telefon (isteğe bağlı)</span><input className={inp} value={f.phone} onChange={(e) => set("phone", e.target.value)} inputMode="tel" /></label>
          <label><span className={lab}>Ortak kodu (bağlantıda ?ref=)</span><input className={inp} value={f.code} onChange={(e) => set("code", e.target.value)} placeholder="elena" /></label>
          <label><span className={lab}>Kupon kodu</span><input className={inp} value={f.coupon_code} onChange={(e) => set("coupon_code", e.target.value)} placeholder="ELENA10" /></label>
          <label><span className={lab}>Kupon indirimi (%)</span><input className={inp} value={f.coupon_percent} onChange={(e) => set("coupon_percent", e.target.value)} inputMode="decimal" /></label>
          <label><span className={lab}>Komisyon (%)</span><input className={inp} value={f.rate} onChange={(e) => set("rate", e.target.value)} inputMode="decimal" /></label>
          <label><span className={lab}>Ödeme şekli</span>
            <select className={inp} value={f.payout_method} onChange={(e) => set("payout_method", e.target.value)}>
              <option value="cash">Nakit / havale</option><option value="credit">Site kredisi</option>
            </select></label>
        </div>
        <div className="flex items-center gap-2">
          <Button className="font-bold" disabled={busy} onClick={save}>{busy ? <Loader2 size={15} className="animate-spin mr-1" /> : null}Kaydet</Button>
          <Button variant="ghost" onClick={() => setOpen(false)}>Kapat</Button>
        </div>
        {msg && <p className={msg.ok ? "text-sm font-medium text-green-700" : "text-sm font-bold text-red-600"}>{msg.text}</p>}
      </CardContent>
    </Card>
  );
}

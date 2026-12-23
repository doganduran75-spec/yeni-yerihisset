"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */

// Sipariş detayında teslimat adresi + adres tarifi; "Adresi düzelt" (kullanıcı 2026-12-07, YH38462: tarif adresin içindeydi,
// kargo firması reddetti). Tarif kargo firmasına gitmez, etikette altta büyük basılır. Kargo firması seçildiyse düzeltilmez
// (önce gönderi iptal). Sunucu: /api/kargonomi/ship op "set_address" (src/lib/kargonomi-flow.ts setOrderAddress).
import { useState } from "react";
import { Loader2, Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { supabase } from "@/lib/supabase";
import { siteAlert } from "@/components/ui/site-dialog";
import { ADDRESS_NOTE_MAX } from "@/lib/address-note";
import { useOrderBusy } from "@/components/admin/order-lock";

type O = { id: string; shipping_address?: any; kargonomi_confirmed_at?: string | null; kargonomi_tracking_code?: string | null };

const parse = (v: unknown): any => {
  try { return typeof v === "string" ? JSON.parse(v) : v || {}; } catch { return { address: String(v || "") }; }
};

export default function OrderAddressBox({ order, editable, onChange }: { order: O; editable: boolean; onChange: (fields: Record<string, any>) => void }) {
  const a = parse(order.shipping_address);
  const [edit, setEdit] = useState<{ address: string; note: string } | null>(null);
  const [busy, setBusy] = useOrderBusy(order.id, "Adres kaydediliyor");
  const locked = !!(order.kargonomi_confirmed_at || order.kargonomi_tracking_code);

  async function save() {
    if (!edit) return;
    setBusy(true);
    let d: any = {};
    let err = "";
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const res = await fetch("/api/kargonomi/ship", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}) },
        body: JSON.stringify({ op: "set_address", order_id: order.id, address: edit.address, note: edit.note }),
      });
      d = await res.json().catch(() => ({}));
      if (!res.ok) err = d.error || `HTTP ${res.status}`;
    } catch (e: any) { err = e?.message || "Bağlantı hatası"; } finally { setBusy(false); }
    if (err) return siteAlert({ title: "Adres kaydedilemedi", message: err, tone: "danger" });
    onChange({ shipping_address: d.shipping_address, kargonomi_shipment_id: null });
    setEdit(null);
  }

  if (edit) {
    return (
      <div className="text-sm bg-muted/30 p-3 rounded-lg border h-full space-y-2" data-address-edit>
        <p className="text-xs font-semibold text-slate-700">{a.name}</p>
        <label className="block text-[11px] font-semibold text-slate-500">Açık adres (kargo firmasına gider)</label>
        <textarea value={edit.address} onChange={(e) => setEdit({ ...edit, address: e.target.value })} rows={3} maxLength={500}
          className="w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs" />
        <label className="block text-[11px] font-semibold text-slate-500">Adres tarifi (etikette altta büyük basılır, kargo firmasına gitmez)</label>
        <Input value={edit.note} onChange={(e) => setEdit({ ...edit, note: e.target.value })} maxLength={ADDRESS_NOTE_MAX} className="h-8 text-xs bg-white" />
        <p className="text-[11px] text-muted-foreground">{a.district ? `${a.district}, ` : ""}{a.city} · {a.phone}</p>
        <div className="flex gap-2 justify-end">
          <Button size="sm" variant="outline" className="h-8" onClick={() => setEdit(null)} disabled={busy}>Vazgeç</Button>
          <Button size="sm" className="h-8 gap-1.5" onClick={save} disabled={busy || edit.address.trim().length < 10}>
            {busy && <Loader2 size={13} className="animate-spin" />} Kaydet
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="text-sm bg-muted/30 p-3 rounded-lg border h-full space-y-1.5">
      <p className="text-muted-foreground leading-relaxed whitespace-pre-wrap text-xs">
        {`${a.name || ""}\n${a.address || ""}\n${a.district ? a.district + ", " : ""}${a.city || ""}\n${a.phone || ""}`}
      </p>
      {a.note && (
        <p className="text-xs text-slate-700 bg-amber-50 border border-amber-200 rounded px-2 py-1" data-address-note-view>
          <span className="font-semibold">Adres tarifi:</span> {a.note}
        </p>
      )}
      {editable && !locked && (
        <button type="button" className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:underline" data-address-edit-open
          onClick={() => setEdit({ address: String(a.address || ""), note: String(a.note || "") })}>
          <Pencil size={12} /> Adresi düzelt
        </button>
      )}
    </div>
  );
}

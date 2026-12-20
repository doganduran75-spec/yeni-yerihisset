"use client";

import { useCartStore, CartItem, GiftVariant, PendingGift } from "@/store/useCartStore";
import { pickSuggestions } from "@/lib/cart-suggest";
import Image from "next/image";
import Link from "next/link";
import {
  ShoppingBag, Trash2, Plus, Minus, ArrowLeft, ChevronRight,
  ShieldCheck, CreditCard, User, Gift, X, Check, Ticket, Loader2, Banknote,
} from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { trackCouponApply } from "@/lib/analytics";
import { amountToFreeShipping } from "@/lib/shipping-fee";
import CheckoutStepper from "@/components/CheckoutStepper";
import ConsentOffer from "@/components/consent/ConsentOffer";
import StepConsentAsk from "@/components/consent/StepConsentAsk";

// ── Varyant Seçici Modal ─────────────────────────────────────────────────────
function GiftVariantModal({
  title,
  image,
  originalPrice,
  variants,
  hasVariants,
  onConfirm,
  onDismiss,
}: {
  title: string;
  image: string;
  originalPrice: number;
  variants: GiftVariant[];
  hasVariants: boolean;
  onConfirm: (variant: GiftVariant | null) => void;
  onDismiss: () => void;
}) {
  const [selected, setSelected] = useState<GiftVariant | null>(null);

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4 bg-black/40 backdrop-blur-sm animate-in fade-in">
      <div className="bg-white rounded-3xl shadow-2xl w-full max-w-sm p-6 space-y-5 animate-in slide-in-from-bottom-4">
        {/* Başlık */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2">
            <Gift size={18} className="text-olive-600" />
            <span className="font-bold text-slate-900 text-sm">Hediyenizi Seçin</span>
          </div>
          <button onClick={onDismiss} className="p-1 text-slate-400 hover:text-slate-600">
            <X size={16} />
          </button>
        </div>

        {/* Ürün önizleme */}
        <div className="flex items-center gap-3 p-3 bg-olive-50 rounded-2xl">
          {image ? (
            <Image src={image} alt={title} width={56} height={56} className="w-14 h-14 rounded-xl object-cover flex-shrink-0" />
          ) : (
            <div className="w-14 h-14 rounded-xl bg-olive-100 flex items-center justify-center flex-shrink-0">
              <Gift size={20} className="text-olive-400" />
            </div>
          )}
          <div>
            <p className="font-semibold text-slate-900 text-sm">{title}</p>
            <div className="flex items-center gap-1.5 mt-0.5">
              <span className="text-xs text-slate-400 line-through">
                ₺{originalPrice.toLocaleString("tr-TR")}
              </span>
              <Badge className="bg-olive-600 text-white text-[10px] px-1.5 py-0">Ücretsiz</Badge>
            </div>
          </div>
        </div>

        {/* Varyant seçimi */}
        {hasVariants && (
          <div className="space-y-2">
            <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide">Seçenek Seçin</p>
            <div className="flex flex-wrap gap-2">
              {variants.map((v) => (
                <button
                  key={v.id}
                  onClick={() => setSelected(v)}
                  className={cn(
                    "px-3 py-1.5 rounded-full text-sm font-medium border-2 transition-all",
                    selected?.id === v.id
                      ? "border-olive-600 bg-olive-600 text-white"
                      : "border-slate-200 text-slate-700 hover:border-olive-300"
                  )}
                >
                  {v.value}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Butonlar */}
        <div className="flex gap-2">
          <Button
            variant="outline"
            className="flex-1 rounded-xl text-sm"
            onClick={onDismiss}
          >
            Vazgeç
          </Button>
          <Button
            className="flex-1 rounded-xl bg-olive-600 hover:bg-olive-700 text-sm gap-1.5"
            disabled={hasVariants && !selected}
            onClick={() => onConfirm(hasVariants ? selected : null)}
          >
            <Check size={14} /> Ekle
          </Button>
        </div>
      </div>
    </div>
  );
}

// ── Normal Sepet Kartı ───────────────────────────────────────────────────────
function CartCard({
  item,
  onRemove,
  onUpdateQty,
}: {
  item: CartItem;
  onRemove: () => void;
  onUpdateQty: (qty: number) => void;
}) {
  return (
    <Card className="border-none shadow-sm overflow-hidden group hover:shadow-md transition-shadow">
      <CardContent className="p-4 md:p-6">
        <div className="flex gap-4 md:gap-6">
          <div className="w-24 h-32 md:w-32 md:h-40 bg-slate-50 rounded-2xl overflow-hidden shrink-0 border border-slate-100">
            <Image src={item.image} alt={item.title} width={200} height={260} className="w-full h-full object-cover" />
          </div>
          <div className="flex-1 flex flex-col justify-between py-1">
            <div className="space-y-1">
              <div className="flex justify-between items-start gap-4">
                <h3 className="font-bold text-slate-900 md:text-lg line-clamp-1">{item.title}</h3>
                <button onClick={onRemove} className="p-2 text-slate-300 hover:text-red-500 transition-colors">
                  <Trash2 size={18} />
                </button>
              </div>
              {item.variant_name && (
                <p className="text-sm font-bold text-olive-600 uppercase tracking-widest">{item.variant_name}</p>
              )}
            </div>
            <div className="flex items-end justify-between">
              <div className="flex flex-col gap-1">
                <div className="flex items-center gap-1 border-2 border-slate-100 rounded-xl p-0.5 bg-slate-50 w-fit">
                  <button
                    onClick={() => onUpdateQty(item.quantity - 1)}
                    disabled={item.quantity <= 1}
                    className="p-2 hover:bg-white rounded-lg transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
                  >
                    <Minus size={14} />
                  </button>
                  <span className="w-8 text-center font-bold text-sm">{item.quantity}</span>
                  <button
                    onClick={() => onUpdateQty(item.quantity + 1)}
                    disabled={item.stock > 0 && item.quantity >= item.stock}
                    className="p-2 hover:bg-white rounded-lg transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
                  >
                    <Plus size={14} />
                  </button>
                </div>
                {item.stock > 0 && item.quantity >= item.stock && (
                  <span className="text-[10px] font-bold text-amber-600">Stoktaki son {item.stock} ürün</span>
                )}
              </div>
              <div className="text-right">
                <p className="text-lg font-black text-slate-900">
                  ₺{(item.price * item.quantity).toLocaleString("tr-TR", { minimumFractionDigits: 2 })}
                </p>
                <p className="text-[10px] text-slate-400 font-bold">
                  BİRİM: ₺{item.price.toLocaleString("tr-TR")}
                </p>
              </div>
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

// ── İndirimlerin: hesaptaki kuponlar + YeriHisset Kredisi (kullanıcı kararları 2026-10-24) ─────────────
// Hesabına tanımlı kuponları listeden seçer (birden çok — aynı tür dahil birleşir); 2026-12-10'dan beri
// "Kupon kodun var mı?" ile kod da yazılabilir (kullanıcı: satış ortağı kuponu MERT10 girilebilsin);
// kampanya bağlantısından gelen kod da burada görünür. Kredi "Kullan" ile sepette uygulanır, ödeme adımı bunu alır.
// Geçersiz kalan kupon (alt limit, kapsam dışı ürün…) sebebiyle gösterilir ve seçimden çıkar.
function CouponSection({
  cartTotal,
  onApplied,
  onCredit,
}: {
  cartTotal: number;
  onApplied: (discount: number, freeShipping: boolean) => void;
  onCredit: (amount: number) => void;
}) {
  const { couponCode, setCouponCode, addCouponCode, creditUse, setCreditUse, items } = useCartStore();
  const [codeOpen, setCodeOpen] = useState(false);
  const [codeInput, setCodeInput] = useState("");
  const [typed, setTyped] = useState(""); // son yazılan kod — geçmezse hatası kutunun altında kalır
  /* eslint-disable @typescript-eslint/no-explicit-any */
  const [userCoupons, setUserCoupons] = useState<any[]>([]);
  const [scopeNames, setScopeNames] = useState<Record<string, string>>({});
  const [results, setResults] = useState<Record<string, { ok: boolean; discount?: number; free_shipping?: boolean; error?: string; name?: string }>>({});
  const [loading, setLoading] = useState(false);
  const [loggedIn, setLoggedIn] = useState<boolean | null>(null);
  const [creditBalance, setCreditBalance] = useState(0);
  const [discountTotal, setDiscountTotal] = useState(0);

  const onAppliedRef = useRef(onApplied);
  onAppliedRef.current = onApplied;
  const onCreditRef = useRef(onCredit);
  onCreditRef.current = onCredit;
  const tracked = useRef<Set<string>>(new Set());
  const selected = couponCode.split(",").map((c) => c.trim().toUpperCase()).filter(Boolean);

  // Kullanıcı + hesabına tanımlı kuponlar + kredi bakiyesi
  useEffect(() => {
    (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      setLoggedIn(!!user);
      if (!user) return;
      const { data: uc } = await supabase.from("user_coupons").select("*, coupons(*)").eq("user_id", user.id);
      const now = new Date();
      // Kişiye özel süre (CRM kampanyası — atandığı andan başlar): kupon süresinden erken olan geçerli
      for (const x of (uc as any[]) || []) {
        if (x.coupons && x.expires_at && (!x.coupons.expires_at || new Date(x.expires_at) < new Date(x.coupons.expires_at)))
          x.coupons = { ...x.coupons, expires_at: x.expires_at };
      }
      const list = ((uc as any[]) || []).filter((x) => {
        const c = x.coupons;
        if (!c || !c.is_active) return false;
        if (c.expires_at && new Date(c.expires_at) < now) return false;
        if (x.use_count >= (x.max_uses ?? c.per_user_limit)) return false;
        return true;
      });
      setUserCoupons(list);
      // Kapsam adları (marka / kategori)
      const bIds = [...new Set(list.flatMap((x) => x.coupons?.brand_ids || []))];
      const cIds = [...new Set(list.flatMap((x) => x.coupons?.category_ids || []))];
      const names: Record<string, string> = {};
      if (bIds.length) for (const b of ((await supabase.from("brands").select("id, name").in("id", bIds)).data as any[]) || []) names[b.id] = b.name;
      if (cIds.length) for (const c of ((await supabase.from("categories").select("id, name").in("id", cIds)).data as any[]) || []) names[c.id] = c.name;
      setScopeNames(names);
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (session?.access_token) {
          const r = await fetch("/api/affiliate/stats", { headers: { Authorization: `Bearer ${session.access_token}` } });
          const d = await r.json();
          setCreditBalance(Number(d?.affiliate?.credit_balance || 0));
        }
      } catch { /* kredi yoksa görünmez */ }
    })();
  }, []);

  // Seçili kuponları doğrula (sepet değişince de) — geçersiz olan seçimden çıkar, sebebi görünür kalır
  const itemsKey = items.map((i) => `${i.id}:${i.quantity}`).join("|");
  useEffect(() => {
    if (!selected.length) { setResults({}); setDiscountTotal(0); onAppliedRef.current(0, false); return; }
    let active = true;
    (async () => {
      setLoading(true);
      try {
        const { data: { session } } = await supabase.auth.getSession();
        const res = await fetch("/api/coupons/validate", {
          method: "POST",
          headers: { "Content-Type": "application/json", ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}) },
          body: JSON.stringify({ codes: selected, cartTotal, items: items.map((i) => ({ product_id: i.product_id, quantity: i.quantity, price: i.price, is_gift: i.is_gift })) }),
        });
        const d: any = await res.json().catch(() => ({}));
        if (!active) return;
        const map: Record<string, any> = {};
        for (const r of (d.results as any[]) || []) map[r.code] = r.ok ? { ok: true, discount: r.discount_amount, free_shipping: r.free_shipping, name: r.name } : { ok: false, error: r.error };
        setResults((prev) => ({ ...prev, ...map }));
        for (const r of (d.results as any[]) || []) {
          if (tracked.current.has(r.code)) continue;
          tracked.current.add(r.code);
          trackCouponApply(r.ok ? { code: r.code, success: true, discount: r.discount_amount || 0 } : { code: r.code, success: false, reason: r.error });
        }
        const good = ((d.results as any[]) || []).filter((r) => r.ok);
        const bad = ((d.results as any[]) || []).filter((r) => !r.ok).map((r) => r.code);
        if (bad.length) setCouponCode(selected.filter((c) => !bad.includes(c)).join(","));
        const total = good.reduce((a, r) => a + Number(r.discount_amount || 0), 0);
        setDiscountTotal(Math.min(total, cartTotal));
        onAppliedRef.current(Math.min(total, cartTotal), good.some((r) => r.free_shipping));
      } catch {
        if (active) onAppliedRef.current(0, false);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [couponCode, cartTotal, itemsKey]);

  // Kredi: kullanılan tutar bakiye ve (indirim sonrası) sepet tutarını geçemez
  const creditMax = Math.max(0, Math.min(creditBalance, cartTotal - discountTotal));
  const creditApplied = Math.min(creditUse, creditMax);
  useEffect(() => { onCreditRef.current(creditApplied); }, [creditApplied]);

  const toggle = (code: string) => {
    const c = code.toUpperCase();
    setCouponCode((selected.includes(c) ? selected.filter((x) => x !== c) : [...selected, c]).join(","));
  };
  const tl = (n: number) => `₺${Number(n).toLocaleString("tr-TR", { minimumFractionDigits: 2 })}`;
  const detail = (c: any) => {
    const parts: string[] = [];
    parts.push(c.type === "percentage" ? `%${Number(c.amount)} indirim` : c.type === "fixed" ? `${tl(c.amount)} indirim` : "Ücretsiz kargo");
    const scope = [...(c.brand_ids || []), ...(c.category_ids || [])].map((id: string) => scopeNames[id]).filter(Boolean);
    if (scope.length) parts.push(`yalnız ${scope.join(", ")}`);
    if (Number(c.min_order_amount || 0) > 0) parts.push(`${tl(c.min_order_amount)} ve üstü`);
    if (c.expires_at) {
      const days = Math.ceil((new Date(c.expires_at).getTime() - Date.now()) / 86400000);
      parts.push(days <= 1 ? "bugün bitiyor" : `${days} gün kaldı`);
    }
    return parts.join(" · ");
  };

  if (loggedIn === null) return null;
  if (loggedIn === false) {
    return (
      <p className="text-xs text-slate-500 flex items-center gap-1.5">
        <Ticket size={13} className="text-olive-600" /> Kupon kodun ya da YeriHisset Kredin varsa{" "}
        <Link href="/login?redirect=/sepet" className="font-bold text-olive-600 underline">giriş yap</Link>.
      </p>
    );
  }
  // Hesaptaki kuponlar + kampanya bağlantısından gelen (hesapta olmayan) kodlar
  const known = new Set(userCoupons.map((x) => String(x.coupons?.code || "").toUpperCase()));
  const extra = selected.filter((c) => !known.has(c));
  const hasList = userCoupons.length > 0 || extra.length > 0 || creditBalance > 0;
  const applyTyped = () => {
    const c = codeInput.trim().toUpperCase().replace(/\s+/g, "");
    if (!c) return;
    setTyped(c);
    addCouponCode(c);
    setCodeInput("");
  };
  const typedRes = typed ? results[typed] : undefined;

  return (
    <div className="space-y-2.5">
      {hasList && (
      <h4 className="text-xs font-black uppercase tracking-wider flex items-center gap-2 text-olive-700">
        <Ticket size={14} className="text-olive-600" /> İndirimlerin {loading && <Loader2 size={12} className="animate-spin" />}
      </h4>
      )}
      {[...userCoupons.map((x) => ({ code: String(x.coupons?.code || "").toUpperCase(), c: x.coupons })), ...extra.map((code) => ({ code, c: null as any }))].map(({ code, c }) => {
        const on = selected.includes(code);
        const r = results[code];
        return (
          <label key={code} className={cn("flex items-start gap-3 rounded-2xl border-2 px-3 py-2.5 cursor-pointer transition-colors",
            on ? "border-olive-400 bg-olive-50/60" : "border-dashed border-slate-200 bg-white hover:border-olive-200")}>
            <input type="checkbox" checked={on} onChange={() => toggle(code)} className="mt-1 h-4 w-4 accent-olive-600 shrink-0" />
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-bold text-slate-900">{c?.name || r?.name || "Kampanya indirimi"}</span>
              <span className="block text-[11px] text-slate-500">{c ? detail(c) : code}</span>
              {r && !r.ok && <span className="block text-[11px] font-bold text-red-600">{r.error}</span>}
            </span>
            {on && r?.ok && (
              <span className="shrink-0 text-xs font-black text-green-700">{r.free_shipping && !r.discount ? "Kargo ücretsiz" : `-${tl(r.discount || 0)}`}</span>
            )}
          </label>
        );
      })}
      {creditBalance > 0 && (
        <div className={cn("flex items-center gap-3 rounded-2xl border-2 px-3 py-2.5", creditApplied > 0 ? "border-emerald-300 bg-emerald-50/60" : "border-dashed border-slate-200")}>
          <Banknote size={16} className="text-emerald-600 shrink-0" />
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-bold text-slate-900">YeriHisset Kredin</span>
            <span className="block text-[11px] text-slate-500">Bakiye {tl(creditBalance)}{creditApplied > 0 ? ` · ${tl(creditApplied)} kullanılıyor` : ""}</span>
          </span>
          {creditApplied > 0
            ? <button type="button" onClick={() => setCreditUse(0)} className="text-xs font-bold text-slate-500 underline">Kaldır</button>
            : <button type="button" disabled={creditMax <= 0} onClick={() => setCreditUse(creditBalance)} className="text-xs font-black text-white bg-emerald-600 rounded-full px-3 py-1.5 disabled:opacity-40">Kullan</button>}
        </div>
      )}
      {/* Kupon kodu yaz (kullanıcı 2026-12-10) — geçen kod yukarıdaki listeye eklenir, geçmeyenin sebebi burada */}
      <div data-coupon-code-box>
        {!codeOpen ? (
          <button type="button" onClick={() => setCodeOpen(true)} className="text-xs font-bold text-olive-700 underline underline-offset-2 flex items-center gap-1.5">
            <Ticket size={13} className="text-olive-600" /> Kupon kodun var mı?
          </button>
        ) : (
          <div className="space-y-1.5">
            <div className="flex gap-2">
              <input
                value={codeInput}
                onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); applyTyped(); } }}
                placeholder="Kupon kodu"
                maxLength={40}
                autoCapitalize="characters"
                autoFocus
                className="flex-1 min-w-0 h-10 rounded-xl border-2 border-slate-200 focus:border-olive-500 outline-none px-3 text-sm font-bold tracking-wide uppercase"
                data-coupon-code-input
              />
              <button type="button" onClick={applyTyped} disabled={!codeInput.trim() || loading}
                className="shrink-0 h-10 rounded-xl bg-olive-600 hover:bg-olive-700 text-white text-sm font-bold px-4 disabled:opacity-40">
                Uygula
              </button>
            </div>
            {typedRes && !typedRes.ok && <p className="text-[11px] font-bold text-red-600">{typed}: {typedRes.error}</p>}
            {typedRes?.ok && <p className="text-[11px] font-bold text-green-700">{typed} uygulandı.</p>}
          </div>
        )}
      </div>
      {/* Kuponu olan üyeye: "bitmeden hatırlatalım mı?" (2026-12-12 izin artırma) — izni olana görünmez */}
      {loggedIn && userCoupons.length > 0 && <ConsentOffer src="cart" compact />}
    </div>
  );
}

// ── Ödül (ücretsiz ürün) satırları ───────────────────────────────────────────
type RewardGroup = { key: string; group: string | null; confirmed: CartItem[]; pending: PendingGift[] };

function RewardRows({ onPickVariant }: { onPickVariant: (p: PendingGift) => void }) {
  const { items, pendingGifts, confirmGift, dismissGift, removeItem } = useCartStore();

  const confirmedGifts = items.filter((i) => i.is_gift);
  const pending = pendingGifts ?? [];
  if (confirmedGifts.length === 0 && pending.length === 0) return null;

  // Grupla: aynı selection_group → tek grup; grup yoksa (null) her ödül kendi grubu
  const map = new Map<string, RewardGroup>();
  const keyOf = (grp: string | null, id: string) => (grp ? `g:${grp}` : `s:${id}`);
  for (const it of confirmedGifts) {
    const k = keyOf(it.selection_group ?? null, it.id);
    if (!map.has(k)) map.set(k, { key: k, group: it.selection_group ?? null, confirmed: [], pending: [] });
    map.get(k)!.confirmed.push(it);
  }
  for (const p of pending) {
    const k = keyOf(p.selection_group ?? null, p.rule_id);
    if (!map.has(k)) map.set(k, { key: k, group: p.selection_group ?? null, confirmed: [], pending: [] });
    map.get(k)!.pending.push(p);
  }
  const groups = [...map.values()];

  function pick(p: PendingGift) {
    if (p.has_variants) onPickVariant(p);
    else confirmGift(p.rule_id, null);
  }

  return (
    <div className="space-y-3">

      {groups.map((g) => {
        const chosen = g.confirmed[0];

        // ── Seçim yapılmış grup: seçileni öne çıkar, diğerlerini pasif göster ──
        if (chosen) {
          return (
            <div key={g.key} className="rounded-xl bg-white shadow-sm ring-2 ring-olive-200 p-4 md:p-6 space-y-2">
              <div className="flex items-center gap-4 md:gap-6">
                <div className="w-24 h-32 md:w-32 md:h-40 bg-olive-50 rounded-2xl overflow-hidden shrink-0 border border-olive-100 flex items-center justify-center">
                  {chosen.image ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <Image src={chosen.image} alt={chosen.title} width={200} height={260} className="w-full h-full object-cover" />
                  ) : (
                    <Gift size={18} className="text-olive-300" />
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-[11px] font-black text-olive-700 uppercase tracking-wide flex items-center gap-1"><Check size={12} className="text-green-600" /> 🎁 Hediyen sepette</p>
                  <p className="font-bold text-slate-900 md:text-lg leading-snug line-clamp-2">{chosen.title}</p>
                  {chosen.variant_name && (
                    <p className="text-xs font-semibold text-olive-600">{chosen.variant_name}</p>
                  )}
                  <div className="flex items-center gap-2 mt-0.5">
                    {(chosen.original_price ?? 0) > 0 && (
                      <span className="text-xs text-slate-400 line-through">₺{(chosen.original_price ?? 0).toLocaleString("tr-TR")}</span>
                    )}
                    <Badge className="bg-olive-600 text-white text-[11px] px-2 py-0.5 font-black">ÜCRETSİZ</Badge>
                  </div>
                </div>
                <button
                  onClick={() => removeItem(chosen.id)}
                  className="p-1.5 text-slate-300 hover:text-red-400 transition-colors shrink-0"
                  title="Kaldır"
                >
                  <X size={16} />
                </button>
              </div>

              {/* Aynı gruptaki diğer seçenekler — pasif */}
              {g.pending.length > 0 && (
                <div className="pt-2 border-t border-olive-100 space-y-1.5">
                  <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wide">Diğer seçenekler</p>
                  {g.pending.map((p) => (
                    <div key={p.rule_id} className="flex items-center justify-between gap-2">
                      <span className="text-xs text-slate-500 truncate">{p.title}</span>
                      <button
                        onClick={() => pick(p)}
                        className="text-[11px] font-bold text-olive-600 hover:text-olive-800 whitespace-nowrap border border-olive-200 rounded-full px-2.5 py-0.5 hover:bg-olive-100 transition-colors"
                      >
                        {p.has_variants ? "Renk seç" : "Bunu seç"}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        }

        // ── Henüz seçilmemiş grup: teklif kartları ──
        return (
          <div key={g.key} className="space-y-2">
            {g.group && g.pending.length > 1 && (
              <p className="text-[10px] font-bold text-olive-600 uppercase tracking-wide">Birini seçin</p>
            )}
            {g.pending.map((p) => (
              <div key={p.rule_id} className="flex items-center gap-4 md:gap-6 rounded-xl border-2 border-dashed border-olive-300 bg-olive-50/40 p-4 md:p-6">
                <div className="w-24 h-32 md:w-32 md:h-40 bg-white rounded-2xl overflow-hidden shrink-0 border border-olive-100 flex items-center justify-center">
                  {p.image ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <Image src={p.image} alt={p.title} width={200} height={260} className="w-full h-full object-cover" />
                  ) : (
                    <Gift size={18} className="text-olive-300" />
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-[11px] font-black text-olive-700 uppercase tracking-wide">🎁 Sana hediye</p>
                  <p className="font-bold text-slate-900 md:text-lg leading-snug line-clamp-2">{p.title}</p>
                  <div className="flex items-center gap-2 mt-0.5">
                    {p.original_price > 0 && (
                      <span className="text-xs text-slate-400 line-through">
                        ₺{p.original_price.toLocaleString("tr-TR")}
                      </span>
                    )}
                    <Badge className="bg-olive-600 text-white text-[11px] px-2 py-0.5 font-black">ÜCRETSİZ</Badge>
                  </div>
                </div>
                <div className="flex flex-col items-end gap-1 shrink-0">
                  <button
                    onClick={() => pick(p)}
                    className="text-xs font-bold text-white bg-olive-600 hover:bg-olive-700 rounded-full px-3.5 py-1.5 transition-colors"
                  >
                    {p.has_variants ? "Seç ve ekle" : "Sepete ekle"}
                  </button>
                  <button
                    onClick={() => dismissGift(p.rule_id)}
                    className="text-[10px] text-slate-400 hover:text-slate-600"
                  >
                    Vazgeç
                  </button>
                </div>
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}

// ── Birleşik panel: Ücretsiz Ürünler + İndirim Kuponu ────────────────────────
function RewardsAndCouponPanel({
  cartTotal,
  onApplied,
  onCredit,
}: {
  cartTotal: number;
  onApplied: (discount: number, freeShipping: boolean) => void;
  onCredit: (amount: number) => void;
}) {
  return (
    // Hediyeler artık sepet listesinde ürünlerin altında (kullanıcı notu 6); burada indirimler (kupon + kredi)
    <Card className="border-none shadow-sm bg-white rounded-3xl px-6 py-4 empty:hidden">
      <CouponSection cartTotal={cartTotal} onApplied={onApplied} onCredit={onCredit} />
    </Card>
  );
}

// ── Ana Sayfa ────────────────────────────────────────────────────────────────
export default function CartPage() {
  const {
    items, removeItem, updateQuantity, getTotalPrice, clearCart,
    pendingGifts, confirmGift,
  } = useCartStore();
  // Kargo yöntemleri (admin → Ayarlar → Kargo Yöntemleri); seçim checkout'a taşınır
  const [shippingMethods, setShippingMethods] = useState<any[]>([]);
  useEffect(() => {
    (async () => {
      const { data } = await (supabase as any).from("shipping_methods").select("*").eq("is_active", true).order("sort_order").order("created_at"); // panelde ayarlanan sıra (varsayılan yalnız seçili gelir)
      setShippingMethods((data as any[]) || []);
    })();
  }, []);
  const [mounted, setMounted] = useState(false);
  const [activePending, setActivePending] = useState<string | null>(null);
  const [couponDiscount, setCouponDiscount] = useState(0);
  const [creditApplied, setCreditApplied] = useState(0); // YeriHisset Kredisi (İndirimlerin kutusundan)
  const [couponFreeShip, setCouponFreeShip] = useState(false);
  // F10: canlı stok doğrulama (sepette bekleyen ürün başkası tarafından tükenmiş olabilir)
  const [liveStock, setLiveStock] = useState<Record<string, number> | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  // Sepet açılınca / öğeler değişince gerçek stoğu çek + SAYFADAYKEN CANLI takip:
  // periyodik yenileme (30sn) + sekmeye/pencereye dönünce anında yenileme. Böylece
  // başkası ürünü tüketince müşteri refresh'e gerek kalmadan uyarıyı görür.
  const cartIdsKey = items.filter((i) => !i.is_gift).map((i) => i.id).join(",");
  useEffect(() => {
    let cancelled = false;

    async function refreshLiveStock() {
      const regs = items.filter((i) => !i.is_gift);
      if (regs.length === 0) { if (!cancelled) setLiveStock({}); return; }
      const variantIds = regs.filter((i) => i.variant_id).map((i) => i.variant_id!) as string[];
      const productIds = regs.filter((i) => !i.variant_id).map((i) => i.product_id);
      const [vRes, pRes] = await Promise.all([
        variantIds.length ? supabase.from("product_variants").select("id, stock").in("id", variantIds) : Promise.resolve({ data: [] as any[] }),
        productIds.length ? supabase.from("products").select("id, stock").in("id", productIds) : Promise.resolve({ data: [] as any[] }),
      ]);
      const vMap = new Map(((vRes.data as any[]) || []).map((v) => [v.id, Number(v.stock ?? 0)]));
      const pMap = new Map(((pRes.data as any[]) || []).map((p) => [p.id, Number(p.stock ?? 0)]));
      const map: Record<string, number> = {};
      for (const it of regs) {
        map[it.id] = it.variant_id ? (vMap.get(it.variant_id) ?? 0) : (pMap.get(it.product_id) ?? 0);
      }
      if (!cancelled) {
        setLiveStock(map);
        // Kalemlerdeki stok bilgisini de tazele → +/- sınırı ve "son X ürün" canlı stoğa göre
        useCartStore.getState().syncStock(map);
      }
    }

    refreshLiveStock();

    // Sekme görünürken 30sn'de bir yenile (arka plandayken boşa sorgu atma)
    const interval = setInterval(() => {
      if (!document.hidden) refreshLiveStock();
    }, 30000);

    // Sekmeye/pencereye dönünce anında yenile
    const onFocus = () => { if (!document.hidden) refreshLiveStock(); };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);

    return () => {
      cancelled = true;
      clearInterval(interval);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cartIdsKey]);

  // Uygun hediye kalmadıysa açık modalı kapat
  useEffect(() => {
    const gifts = pendingGifts ?? [];
    if (activePending && !gifts.some((p) => p.rule_id === activePending)) {
      setActivePending(null);
    }
  }, [pendingGifts, activePending]);

  if (!mounted) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="animate-pulse flex flex-col items-center gap-4">
          <ShoppingBag className="text-slate-200" size={48} />
          <div className="h-4 w-32 bg-slate-200 rounded" />
        </div>
      </div>
    );
  }

  const totalPrice = getTotalPrice();
  // Kargo yöntemi ve ücreti ödeme adımında (adres girildikten sonra) seçilir.
  // Sepette yalnız standart yönteme (ilk sıradaki) göre "ücretsiz kargoya kalan" ipucu.
  const baseMethod = shippingMethods[0] || null;
  const toFreeShip = couponFreeShip ? null : amountToFreeShipping(baseMethod, totalPrice);
  const baseFree = !couponFreeShip && !!baseMethod && Number(baseMethod.fee || 0) > 0 && toFreeShip === null
    && baseMethod.free_over != null;
  const finalTotal = Math.max(0, totalPrice - couponDiscount - creditApplied); // kargo hariç

  const regularItems = items.filter((i) => !i.is_gift);
  const safePending = pendingGifts ?? [];
  const confirmedGiftCount = items.filter((i) => i.is_gift).length;
  const totalGifts = confirmedGiftCount + safePending.length;
  const hasRewards = confirmedGiftCount > 0 || safePending.length > 0;

  // F10: canlı stoğa göre sorunlu öğeler (adet stoğu aşıyor / tükendi)
  const stockIssues = liveStock
    ? regularItems
        .map((i) => ({ item: i, live: liveStock[i.id] ?? 0 }))
        .filter(({ item, live }) => live < item.quantity)
    : [];
  const checkoutBlocked = stockIssues.length > 0;

  if (items.length === 0 && safePending.length === 0) {
    return (
      <div className="min-h-screen bg-white">
        <header className="border-b">
          <div className="container mx-auto px-4 h-16 flex items-center">
            <Link href="/" className="text-xl font-black tracking-tighter text-olive-600">
              Yeri<span className="text-slate-900">Hisset</span>
            </Link>
          </div>
        </header>
        <main className="container mx-auto px-4 py-20 text-center space-y-8 animate-in fade-in zoom-in duration-500">
          <div className="w-24 h-24 bg-slate-50 rounded-full flex items-center justify-center mx-auto ring-8 ring-slate-50/50">
            <ShoppingBag className="text-slate-300" size={40} />
          </div>
          <div className="space-y-2">
            <h1 className="text-3xl font-black text-slate-900">Sepetiniz Boş</h1>
            <p className="text-slate-500 max-w-sm mx-auto">
              Görünüşe göre henüz sepetinize bir ürün eklememişsiniz.
            </p>
          </div>
          <Link href="/magaza" className={cn(buttonVariants({ size: "lg" }), "h-14 px-10 rounded-2xl bg-olive-600 hover:bg-olive-700 shadow-xl shadow-olive-100 font-bold")}>
            Alışverişe Başla
          </Link>
        </main>
      </div>
    );
  }

  const activePendingGift = safePending.find((p) => p.rule_id === activePending);

  return (
    <div className="min-h-screen bg-[#fafbfc]">
      {/* Varyant seçici modal */}
      {activePendingGift && (
        <GiftVariantModal
          title={activePendingGift.title}
          image={activePendingGift.image}
          originalPrice={activePendingGift.original_price}
          variants={activePendingGift.variants}
          hasVariants={activePendingGift.has_variants}
          onConfirm={(variant) => {
            confirmGift(activePendingGift.rule_id, variant);
            setActivePending(null);
          }}
          onDismiss={() => setActivePending(null)}
        />
      )}

      <header className="sticky top-0 z-40 bg-white/80 backdrop-blur-md border-b">
        <div className="container mx-auto px-4 h-16 flex items-center justify-between">
          <Link href="/" className="text-xl font-black tracking-tighter text-olive-600 group flex items-center gap-2">
            <ArrowLeft size={18} className="text-slate-400 group-hover:-translate-x-1 transition-transform" />
            Yeri<span className="text-slate-900">Hisset</span>
          </Link>
          <div className="flex items-center gap-4">
            <div className="hidden sm:block text-sm font-bold text-slate-500">
              SEPETİM ({regularItems.length})
              {totalGifts > 0 && (
                <span className="ml-1 text-olive-600">+{totalGifts} hediye</span>
              )}
            </div>
            <Link href="/account" className="flex items-center gap-2 p-2 hover:bg-slate-100 rounded-full transition-colors group">
              <User size={20} className="text-slate-700 group-hover:text-olive-600 transition-colors" />
            </Link>
          </div>
        </div>
      </header>

      <main className="container mx-auto px-4 py-8 md:py-12">
        <div className="sticky top-16 z-30 -mx-4 px-4 py-3 mb-6 bg-[#fafbfc]/90 backdrop-blur-md">
          <CheckoutStepper current="sepet" />
        </div>
        <div className="grid lg:grid-cols-3 gap-8">

          {/* Sepet listesi */}
          <div className="lg:col-span-2 space-y-6">
            <div className="flex items-center justify-between">
              <h1 className="text-2xl font-black text-slate-900">Alışveriş Sepeti</h1>
              <Button
                variant="ghost" size="sm"
                onClick={clearCart}
                className="text-red-500 hover:text-red-700 hover:bg-red-50 font-bold"
              >
                TÜMÜNÜ SİL
              </Button>
            </div>

            {/* F10: canlı stok uyarısı — adedi aşan/tükenen öğeler */}
            {stockIssues.length > 0 && (
              <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 space-y-2">
                <p className="text-sm font-bold text-amber-800 flex items-center gap-2">
                  <ShieldCheck size={16} /> Sepetinde stok değişikliği var
                </p>
                {stockIssues.map(({ item, live }) => (
                  <div key={item.id} className="flex items-center justify-between gap-3 text-sm">
                    <span className="text-amber-900 min-w-0 truncate">
                      <b>{item.title}</b>{item.variant_name ? ` · ${item.variant_name}` : ""} —{" "}
                      {live <= 0 ? "tükendi" : `sadece ${live} adet kaldı (sepette ${item.quantity})`}
                    </span>
                    {live <= 0 ? (
                      <button onClick={() => removeItem(item.id)} className="shrink-0 text-xs font-bold text-white bg-red-500 hover:bg-red-600 rounded-lg px-3 py-1.5">Kaldır</button>
                    ) : (
                      <button onClick={() => updateQuantity(item.id, live)} className="shrink-0 text-xs font-bold text-white bg-amber-600 hover:bg-amber-700 rounded-lg px-3 py-1.5">{live} adete düşür</button>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* Satın alınan ürünler + hemen altında hediyeler (aynı listede, aynı kart görünümü) */}
            <div className="space-y-3">
              {regularItems.map((item) => (
                <CartCard
                  key={item.id}
                  item={item}
                  onRemove={() => removeItem(item.id)}
                  onUpdateQty={(qty) => updateQuantity(item.id, qty)}
                />
              ))}
              {hasRewards && <RewardRows onPickVariant={(p) => setActivePending(p.rule_id)} />}
            </div>

            <Link href="/magaza" className="inline-flex items-center gap-2 text-sm font-bold text-olive-600 hover:gap-3 transition-all pt-4">
              <ArrowLeft size={16} /> Alışverişe Devam Et
            </Link>
          </div>

          {/* Ödeme Özeti */}
          <div className="space-y-6">
            {/* Birleşik panel: ücretsiz ürünler + indirim kuponu */}
            <RewardsAndCouponPanel
              cartTotal={totalPrice}
              onApplied={(d, fs) => { setCouponDiscount(d); setCouponFreeShip(fs); }}
              onCredit={setCreditApplied}
            />

            <Card className="border-none shadow-lg shadow-olive-900/5 bg-white rounded-3xl overflow-hidden">
              <div className="bg-olive-600 p-6 text-white">
                <h2 className="text-xl font-black">Ödeme Özeti</h2>
                <p className="text-olive-200 text-xs font-bold uppercase tracking-widest">Sipariş Onayı Öncesi</p>
              </div>
              <CardContent className="p-8 space-y-6">
                <div className="space-y-4 text-sm font-bold">
                  <div className="flex justify-between text-slate-500">
                    <span>Ara Toplam</span>
                    <span className="text-slate-900">₺{totalPrice.toLocaleString("tr-TR", { minimumFractionDigits: 2 })}</span>
                  </div>
                  {totalGifts > 0 && (
                    <div className="flex justify-between text-olive-600">
                      <span className="flex items-center gap-1">
                        <Gift size={12} /> {totalGifts} Hediye
                      </span>
                      <span>Ücretsiz</span>
                    </div>
                  )}
                  <div className="flex justify-between text-slate-500">
                    <span>Kargo</span>
                    {couponFreeShip
                      ? <span className="text-green-600">ÜCRETSİZ</span>
                      : <span className="text-xs font-medium text-slate-400">Ödeme adımında seçilir</span>}
                  </div>
                  {toFreeShip !== null && (
                    <p className="text-[11px] font-bold text-olive-700 bg-olive-50 rounded-xl px-3 py-2">
                      ₺{toFreeShip.toLocaleString("tr-TR", { minimumFractionDigits: 2 })} daha ekle, {baseMethod?.name ? baseMethod.name.toLocaleLowerCase("tr-TR") : "kargo"} ücretsiz olsun.
                    </p>
                  )}
                  {baseFree && (
                    <p className="text-[11px] font-bold text-green-700 bg-green-50 rounded-xl px-3 py-2">
                      ✓ {baseMethod?.name || "Kargo"} ücretsiz
                    </p>
                  )}
                  {couponDiscount > 0 && (
                    <div className="flex justify-between text-green-600">
                      <span className="flex items-center gap-1"><Ticket size={12} /> İndirim</span>
                      <span>-₺{couponDiscount.toLocaleString("tr-TR", { minimumFractionDigits: 2 })}</span>
                    </div>
                  )}
                  {creditApplied > 0 && (
                    <div className="flex justify-between text-emerald-600">
                      <span className="flex items-center gap-1"><Banknote size={12} /> YeriHisset Kredisi</span>
                      <span>-₺{creditApplied.toLocaleString("tr-TR", { minimumFractionDigits: 2 })}</span>
                    </div>
                  )}
                </div>

                <Separator className="bg-slate-100" />

                <div className="flex justify-between items-center bg-slate-50 p-4 rounded-2xl border border-slate-100/50">
                  <div className="flex flex-col">
                    <span className="font-bold text-slate-900 uppercase tracking-tighter">Toplam</span>
                    <span className="text-[11px] font-medium text-slate-400">KDV dahil · kargo hariç</span>
                  </div>
                  <span className="text-2xl font-black text-olive-600">
                    ₺{finalTotal.toLocaleString("tr-TR", { minimumFractionDigits: 2 })}
                  </span>
                </div>

                {checkoutBlocked ? (
                  <div className="space-y-2">
                    <Button disabled className="w-full h-16 rounded-2xl bg-slate-300 text-lg font-bold uppercase tracking-wide cursor-not-allowed">
                      Ödemeye Geç
                    </Button>
                    <p className="text-xs text-center text-amber-600 font-medium">
                      Devam etmek için yukarıdaki stok uyarısını çözün.
                    </p>
                  </div>
                ) : (<>
                  {/* Çerez + kampanya sorusu (2026-12-19) — "Teslimat bilgilerine geç"in üstünde; izin verilmişse görünmez */}
                  <StepConsentAsk stage="cart" campaign="auto" />
                  <Link href="/checkout" className="block w-full">
                    <Button className="w-full h-16 rounded-2xl bg-olive-600 hover:bg-olive-700 text-lg font-bold shadow-xl shadow-olive-100 uppercase tracking-wide group">
                      Teslimat bilgilerine geç <ChevronRight size={20} className="ml-2 group-hover:translate-x-1 transition-transform" />
                    </Button>
                  </Link>
                </>)}

                <div className="space-y-4 pt-4">
                  <div className="flex items-center gap-3 text-[11px] font-bold text-slate-500">
                    <ShieldCheck size={18} className="text-green-500" />
                    <span>GÜVENLİ ÖDEME (SSL 256-BIT)</span>
                  </div>
                  {/* "TÜM KARTLARA TAKSİT İMKANI" yanıltıcıydı (2026-12-19 kaldırıldı); 2026-12-20: yalnız Bonus kartlara 3 taksit */}
                  <div className="flex items-center gap-3 text-[11px] font-bold text-slate-500" data-bonus-installment>
                    <CreditCard size={18} className="text-olive-600" />
                    <span>BONUS KARTLARA VADE FARKSIZ 3 TAKSİT</span>
                  </div>
                </div>
              </CardContent>
            </Card>

          </div>
        </div>

        <CartSuggestions excludeIds={items.map((i) => i.product_id)} />
      </main>
    </div>
  );
}

// Sepette ürün önerisi (upsell/cross-sell) — sepetteki ürünler hariç, en yeni 4 aktif ürün; sepetteki ürünlerin
// MAĞAZASINDAN (Yetişkin / 0–4 Yaş İlkadım — kategori segmenti). Yetişkin botunun yanında bebek ayakkabısı
// öneriliyordu (ziyaretçi videosu 2026-11-29). Kural: src/lib/cart-suggest.ts.
function CartSuggestions({ excludeIds }: { excludeIds: string[] }) {
  const [list, setList] = useState<any[]>([]);
  const key = excludeIds.join(",");
  useEffect(() => {
    let active = true;
    (async () => {
      const ids = key ? key.split(",") : [];
      const [{ data }, { data: inCart }] = await Promise.all([
        (supabase as any)
          .from("products")
          .select("id, title, slug, price, images, image_url, categories(segment)")
          .eq("is_active", true)
          .order("created_at", { ascending: false })
          .limit(24),
        ids.length
          ? (supabase as any).from("products").select("id, categories(segment)").in("id", ids)
          : Promise.resolve({ data: [] }),
      ]);
      if (!active) return;
      setList(pickSuggestions((data as any[]) || [], (inCart as any[]) || [], ids, 4));
    })();
    return () => { active = false; };
  }, [key]);

  if (list.length === 0) return null;
  return (
    <section className="mt-12">
      <h3 className="text-sm font-black uppercase tracking-wider text-slate-500 mb-4">Bunlar da ilgini çekebilir</h3>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {list.map((p) => {
          const img = (p.images && p.images.length > 0) ? p.images[0] : (p.image_url || "/placeholder.png");
          return (
            <Link key={p.id} href={`/products/${p.slug}`} className="group block">
              <div className="relative aspect-[3/4] rounded-2xl overflow-hidden bg-slate-50 border border-slate-100">
                <Image src={img} alt={p.title} fill sizes="(max-width:768px) 50vw, 25vw" className="object-cover group-hover:scale-105 transition-transform duration-500" />
              </div>
              <p className="text-sm font-bold text-slate-800 mt-2 line-clamp-1">{p.title}</p>
              <p className="text-sm font-black text-olive-600">₺{Number(p.price).toLocaleString("tr-TR", { minimumFractionDigits: 2 })}</p>
            </Link>
          );
        })}
      </div>
    </section>
  );
}

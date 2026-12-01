import { NextRequest, NextResponse } from "next/server";
import { sendCreditLoadedEmail } from "@/lib/affiliate-mail";
import { createAdminClient } from "@/lib/supabase-admin";
import { getAuthUserFromRequest } from "@/lib/auth-from-request";
import { commissionOwner, commissionStage, selfOrderSuspect, parseShip, type CommissionAffiliate, type AffIdentity } from "@/lib/affiliate-commission";
import { applyCashPayout, parseCashPayment } from "@/lib/affiliate-cash";

/* eslint-disable @typescript-eslint/no-explicit-any */

// Aylık hakediş (YeriHisset Kredisi) hesaplama + hesaba işleme.
// Kural: verilen dönemde (YYYY-MM) completed_at düşen, henüz ödenmemiş
// (commission_run_id NULL), tam iade edilmemiş, atıflı (link=affiliate_id VEYA
// affiliate'e ait kupon) siparişler. Matrah = ürün tutarı − kupon indirimi −
// iade (kargo hariç). Komisyon = matrah × affiliate oranı.
//
// mode:"preview" → sadece hesaplar, yazmaz.
// mode:"commit"  → affiliate_conversions + ledger yazar, cüzdan bakiyesini artırır,
//                  siparişleri run'a bağlar (idempotent: run_id NULL filtresi +
//                  affiliate_conversions.order_id UNIQUE guard).
// TEK HESAP (kullanıcı 2026-12-01 — eskiden işlerken site kredisi / nakit seçiliyordu): hakediş HER ZAMAN ortağın
// YeriHisset Kredisi bakiyesine (credit_balance) yazılır. Ortağa e-posta yalnız tercihi "credit" ise gider (nakit
// tercihli ortağa gitmez — kural aynı). mode:"cash_payment" → "Nakit / havale gönderdim": aynı bakiyeden düşer,
// bakiyeden fazlası işlenmez (store_credit_ledger type "cash_payout") — src/lib/affiliate-cash.ts
// ÖNİZLEME DETAYI (kullanıcı 2026-12-01: "bu hakedişleri sipariş no, alışveriş tutarı gibi detayları ile gösterir
// misin"): ortak başına sipariş sipariş ürün tutarı − indirim − iade = matrah × oran; ayrıca hakedişi henüz doğmamış
// atıflı siparişler ve bekledikleri adım (pending).

function round2(n: number) { return Math.round(n * 100) / 100; }

function periodBounds(period: string): { start: string; end: string } | null {
  const m = /^(\d{4})-(\d{2})$/.exec(period);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  if (mo < 1 || mo > 12) return null;
  const start = new Date(Date.UTC(y, mo - 1, 1, 0, 0, 0));
  const end = new Date(Date.UTC(y, mo, 1, 0, 0, 0));
  return { start: start.toISOString(), end: end.toISOString() };
}

type Row = {
  affiliateId: string;
  orderId: string;
  matrah: number;
  rate: number;
  commission: number;
  suspect?: string | null; // "kendi siparişi olabilir" nedeni (src/lib/affiliate-commission.ts › selfOrderSuspect)
  label?: string;
  // Önizleme detayı
  createdAt?: string; completedAt?: string; customer?: string | null; via?: string;
  itemsTotal?: number; discount?: number; refunded?: number; orderTotal?: number;
};

/** Ortağa bağlı kuponlar: id → { affiliate, code } */
async function affiliateCoupons(supabase: any, ids?: string[]) {
  let q = supabase.from("coupons").select("id, code, affiliate_id");
  q = ids ? q.in("id", ids) : q.not("affiliate_id", "is", null);
  const { data } = await q;
  const aff: Record<string, string | null> = {}, code: Record<string, string> = {};
  for (const c of (data as any[]) || []) { aff[c.id] = c.affiliate_id ?? null; code[c.id] = c.code; }
  return { aff, code };
}

/** Hakedişi henüz doğmamış atıflı siparişler (son 120 gün, iptal / tam iade hariç) ve bekledikleri adım */
async function pendingOrders(supabase: any) {
  const since = new Date(Date.now() - 120 * 86400_000).toISOString();
  const cols = "id, order_number, created_at, user_id, total_amount, coupon_discount, coupon_id, affiliate_id, refund_status, status, payment_status, shipment_status, invoice_status, completed_at, shipping_address";
  const { aff: couponAff, code: couponCode } = await affiliateCoupons(supabase);
  const affCouponIds = Object.keys(couponAff).filter((k) => couponAff[k]);
  const [{ data: a }, { data: b }] = await Promise.all([
    supabase.from("orders").select(cols).not("affiliate_id", "is", null).is("completed_at", null).is("commission_run_id", null).gte("created_at", since).limit(300),
    affCouponIds.length
      ? supabase.from("orders").select(cols).in("coupon_id", affCouponIds).is("completed_at", null).is("commission_run_id", null).gte("created_at", since).limit(300)
      : Promise.resolve({ data: [] }),
  ]);
  const map = new Map<string, any>();
  for (const o of [...((a as any[]) || []), ...((b as any[]) || [])]) map.set(o.id, o);
  const list = [...map.values()].filter((o) => o.status !== "cancelled" && o.refund_status !== "full");
  if (!list.length) return [];
  const affIds = [...new Set(list.map((o) => o.affiliate_id || couponAff[o.coupon_id]).filter(Boolean))] as string[];
  const { data: affs } = await supabase.from("affiliate_profiles").select("id, user_id, code, commission_rate, status, profiles(first_name, last_name)").in("id", affIds);
  const affById: Record<string, any> = {};
  for (const x of (affs as any[]) || []) affById[x.id] = { ...x, commission_rate: Number(x.commission_rate) };
  const out: any[] = [];
  for (const o of list) {
    const owner = commissionOwner(o, couponAff, affById);
    if (!owner) continue;
    const x = affById[owner];
    const base = Math.max(0, Number(o.total_amount || 0)); // tahmini (kargo dahil); kesin matrah hakedişte ürün tutarından
    out.push({
      order_id: o.id, label: o.order_number ? `YH${o.order_number}` : String(o.id).slice(0, 8).toUpperCase(),
      created_at: o.created_at, total: base, stage: commissionStage(o),
      via: o.affiliate_id === owner ? "link" : `kupon ${couponCode[o.coupon_id] ?? ""}`.trim(),
      code: x.code, name: `${x.profiles?.first_name ?? ""} ${x.profiles?.last_name ?? ""}`.trim(), customer: parseShip(o.shipping_address)?.name ?? null,
      estimate: round2((base * x.commission_rate) / 100),
    });
  }
  return out.sort((p, q) => String(q.created_at).localeCompare(String(p.created_at)));
}

async function computeRows(supabase: any, period: string, include: Set<string> = new Set()) {
  const bounds = periodBounds(period);
  if (!bounds) return { error: "Geçersiz dönem (YYYY-MM)" as string };

  // Aday siparişler: dönemde tamamlanmış, ödenmemiş, tam iade değil
  const { data: orders } = await supabase
    .from("orders")
    .select("id, order_number, created_at, user_id, total_amount, coupon_discount, coupon_id, affiliate_id, refund_status, refunded_amount, completed_at, shipping_address")
    .gte("completed_at", bounds.start)
    .lt("completed_at", bounds.end)
    .is("commission_run_id", null);

  const list = ((orders as any[]) || []).filter(
    (o) => o.refund_status !== "full"
  );
  if (!list.length) return { rows: [] as Row[] };

  // Kupon → affiliate eşlemesi (kod ile atıf)
  const couponIds = [...new Set(list.map((o) => o.coupon_id).filter(Boolean))];
  const { aff: couponAff, code: couponCode } = couponIds.length ? await affiliateCoupons(supabase, couponIds as string[]) : { aff: {}, code: {} as Record<string, string> };

  // Ürün tutarları (order_items) — kargo hariç matrah için
  const orderIds = list.map((o) => o.id);
  const itemsByOrder: Record<string, number> = {};
  const { data: items } = await supabase
    .from("order_items").select("order_id, unit_price, quantity, exchange_of").in("order_id", orderIds);
  for (const it of (items as any[]) || []) {
    // Değişimde gönderilen alternatif numara (exchange_of) aynı fiyatla eklenir ama müşteri ödemez → matraha girmez
    // (eskiden değişim siparişinin komisyonu iki çift üzerinden hesaplanıyordu — 2026-11-14)
    if (it.exchange_of) continue;
    itemsByOrder[it.order_id] = (itemsByOrder[it.order_id] || 0) + Number(it.unit_price) * Number(it.quantity);
  }

  // Affiliate oranları
  const affIds = [...new Set(
    list.map((o) => o.affiliate_id || (o.coupon_id ? couponAff[o.coupon_id] : null)).filter(Boolean)
  )] as string[];
  const affById: Record<string, CommissionAffiliate> = {};
  if (affIds.length) {
    const { data: affs } = await supabase
      .from("affiliate_profiles").select("id, user_id, commission_rate, status").in("id", affIds);
    for (const a of (affs as any[]) || []) affById[a.id] = { user_id: a.user_id ?? null, status: a.status, commission_rate: Number(a.commission_rate) };
  }

  // Ortakların kimliği (telefon / kayıtlı adresler / ad) — "kendi siparişi olabilir" kontrolü için
  const affUsers = [...new Set(Object.values(affById).map((a) => a.user_id).filter(Boolean))] as string[];
  const identity: Record<string, AffIdentity> = {};
  if (affUsers.length) {
    const [{ data: profs }, { data: addrs }] = await Promise.all([
      supabase.from("profiles").select("id, first_name, last_name, phone").in("id", affUsers),
      supabase.from("user_addresses").select("user_id, first_name, last_name, phone, address_detail, district, city").in("user_id", affUsers),
    ]);
    for (const p of (profs as any[]) || []) {
      identity[p.id] = { phones: [p.phone].filter(Boolean), addresses: [], names: [`${p.first_name ?? ""} ${p.last_name ?? ""}`.trim()].filter(Boolean) };
    }
    for (const a of (addrs as any[]) || []) {
      const id = (identity[a.user_id] ??= { phones: [], addresses: [], names: [] });
      if (a.phone) id.phones.push(a.phone);
      id.addresses.push({ address: a.address_detail, district: a.district, city: a.city });
      const n = `${a.first_name ?? ""} ${a.last_name ?? ""}`.trim();
      if (n) id.names.push(n);
    }
  }

  const rows: Row[] = [];
  const suspects: Row[] = [];
  for (const o of list) {
    // Kimin komisyonu? (src/lib/affiliate-commission.ts — pano "Hakediş işlenecek" de aynı kural): atıfsız, pasif ortak,
    // ortağın KENDİ siparişi (kendi kuponuyla da — uçtan uca test 2026-11-11) → komisyon yok
    const affiliateId = commissionOwner(o, couponAff, affById);
    if (!affiliateId) continue;
    const rate = affById[affiliateId].commission_rate;
    const itemsTotal = itemsByOrder[o.id] || 0;
    const discount = Number(o.coupon_discount || 0);
    const refunded = Number(o.refunded_amount || 0);
    const matrah = Math.max(0, round2(itemsTotal - discount - refunded));
    if (matrah <= 0) continue;
    const commission = round2((matrah * rate) / 100);
    if (commission <= 0) continue;
    const label = o.order_number ? `YH${o.order_number}` : String(o.id).slice(0, 8).toUpperCase();
    const affUser = affById[affiliateId].user_id;
    const ship = parseShip(o.shipping_address);
    const suspect = affUser ? selfOrderSuspect(ship, identity[affUser]) : null;
    const r: Row = { affiliateId, orderId: o.id, matrah, rate, commission, suspect, label,
      createdAt: o.created_at, completedAt: o.completed_at, customer: ship?.name ?? null,
      via: o.affiliate_id === affiliateId ? "link" : `kupon ${couponCode[o.coupon_id] ?? ""}`.trim(),
      itemsTotal: round2(itemsTotal), discount: round2(discount), refunded: round2(refunded), orderTotal: round2(Number(o.total_amount || 0)) };
    // Şüpheli sipariş: yönetici önizlemede "dahil et" demedikçe komisyon yazılmaz
    if (suspect && !include.has(o.id)) suspects.push(r);
    else rows.push(r);
  }
  return { rows, suspects };
}

export async function POST(req: NextRequest) {
  const user = await getAuthUserFromRequest(req);
  if (!user) return NextResponse.json({ error: "Yetkisiz" }, { status: 401 });

  const supabase = createAdminClient();
  const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).single();
  if ((profile as any)?.role !== "admin") return NextResponse.json({ error: "Yetkisiz" }, { status: 403 });

  const body = await req.json() as { period?: string; mode?: "preview" | "commit" | "cash_payment"; include?: string[]; payment?: unknown };
  const period = body.period || "";
  const mode = body.mode || "preview";

  // ── "Ödeme yaptım" (nakit / havale) → alacaktan düş ─────────────────────────
  if (mode === "cash_payment") {
    const p = parseCashPayment(body.payment);
    if ("error" in p) return NextResponse.json({ error: p.error }, { status: 400 });
    const { data: aff } = await supabase.from("affiliate_profiles").select("id, credit_balance, total_paid").eq("id", p.affiliateId).maybeSingle();
    if (!aff) return NextResponse.json({ error: "Satış ortağı bulunamadı." }, { status: 404 });
    // Hakediş bakiyesinden düşer; ortak krediyi sitede harcadıysa kalan kadar ödenebilir
    const res = applyCashPayout(Number((aff as any).credit_balance || 0), p.amount);
    if ("error" in res) return NextResponse.json({ error: res.error }, { status: 400 });
    const bal = res.balance;
    // Eşzamanlı harcamaya karşı: bakiye okunduğu değerde değilse yazma (sepette kullanım araya girdiyse tekrar dene)
    const { data: upd } = await supabase.from("affiliate_profiles")
      .update({ credit_balance: bal, total_paid: round2(Number((aff as any).total_paid || 0) + p.amount) } as any)
      .eq("id", p.affiliateId).eq("credit_balance", (aff as any).credit_balance).select("id");
    if (!(upd as any[])?.length) return NextResponse.json({ error: "Bakiye bu sırada değişti; sayfayı yenileyip tekrar dene." }, { status: 409 });
    await supabase.from("store_credit_ledger").insert({ affiliate_id: p.affiliateId, user_id: null, type: "cash_payout", amount: -p.amount, balance_after: bal,
      note: `${p.method === "nakit" ? "Nakit" : "Havale"} · ${p.paidOn.split("-").reverse().join(".")}${p.note ? ` · ${p.note}` : ""}` } as any);
    return NextResponse.json({ ok: true, mode, balance: bal });
  }
  // Önizlemede "kendi siparişi olabilir" işaretlenip yönetici "yine de dahil et" dediği siparişler
  const include = new Set((Array.isArray(body.include) ? body.include : []).map(String));

  const res = await computeRows(supabase, period, include);
  if ("error" in res) return NextResponse.json({ error: res.error }, { status: 400 });
  const rows = res.rows;
  const suspects = res.suspects ?? [];

  // Affiliate başına grupla (özet)
  const byAff: Record<string, { affiliate_id: string; order_count: number; total_commission: number; orders: Row[] }> = {};
  for (const r of rows) {
    const g = (byAff[r.affiliateId] ??= { affiliate_id: r.affiliateId, order_count: 0, total_commission: 0, orders: [] });
    g.order_count += 1;
    g.total_commission = round2(g.total_commission + r.commission);
    g.orders.push(r);
  }
  // Affiliate isim/kod
  const affIds = [...new Set([...Object.keys(byAff), ...suspects.map((x) => x.affiliateId)])];
  const affInfo: Record<string, any> = {};
  if (affIds.length) {
    const { data: affs } = await supabase
      .from("affiliate_profiles")
      .select("id, code, credit_balance, cash_balance, payout_method, total_earnings, profiles(first_name, last_name, email)")
      .in("id", affIds);
    for (const a of (affs as any[]) || []) affInfo[a.id] = a;
  }
  const affName = (a: any) => `${a?.profiles?.first_name ?? ""} ${a?.profiles?.last_name ?? ""}`.trim();
  const summary = Object.values(byAff).map((g) => ({
    affiliate_id: g.affiliate_id,
    code: affInfo[g.affiliate_id]?.code ?? null,
    name: affName(affInfo[g.affiliate_id]),
    email: affInfo[g.affiliate_id]?.profiles?.email ?? null,
    order_count: g.order_count,
    total_commission: g.total_commission,
    credit_balance: Number(affInfo[g.affiliate_id]?.credit_balance || 0),
    // Sipariş sipariş döküm (kullanıcı 2026-12-01): ürün tutarı − indirim − iade = matrah × oran = komisyon
    orders: g.orders.map((r) => ({
      order_id: r.orderId, label: r.label, created_at: r.createdAt, completed_at: r.completedAt, customer: r.customer, via: r.via,
      order_total: r.orderTotal, items_total: r.itemsTotal, discount: r.discount, refunded: r.refunded, matrah: r.matrah, rate: r.rate, commission: r.commission,
    })),
  }));
  const grandTotal = round2(summary.reduce((s, g) => s + g.total_commission, 0));

  const suspectList = suspects.map((x) => ({
    order_id: x.orderId, label: x.label, reason: x.suspect, commission: x.commission,
    code: affInfo[x.affiliateId]?.code ?? null,
    name: affName(affInfo[x.affiliateId]),
  }));
  const includedSuspects = rows.filter((r) => r.suspect).map((r) => r.orderId);

  if (mode === "preview") {
    const pending = await pendingOrders(supabase).catch(() => []);
    return NextResponse.json({ ok: true, period, mode, summary, grandTotal, orderCount: rows.length, suspects: suspectList, includedSuspects, pending });
  }

  // ── COMMIT ────────────────────────────────────────────────────────────────
  if (!rows.length && !suspects.length) {
    return NextResponse.json({ ok: true, period, mode, committed: 0, grandTotal: 0, message: "İşlenecek hakediş yok." });
  }

  // Dönem çalıştırması
  const { data: run, error: runErr } = await supabase
    .from("affiliate_payout_runs")
    .insert({ period, status: "posted", order_count: rows.length, total_commission: grandTotal, created_by: user.id })
    .select("id").single();
  if (runErr || !run) {
    return NextResponse.json({ error: "Dönem kaydı oluşturulamadı", detail: runErr?.message }, { status: 500 });
  }
  const runId = (run as any).id;

  // "Kendi siparişi olabilir" ve dahil edilmeyen siparişler: komisyonsuz işlendi (bir daha listelenmez) + siparişe not
  for (const x of suspects) {
    const { data: upd } = await supabase.from("orders").update({ commission_run_id: runId }).eq("id", x.orderId).is("commission_run_id", null).select("id");
    if ((upd as any[])?.length) {
      await supabase.from("order_events").insert({ order_id: x.orderId, type: "note",
        note: `Satış ortaklığı: kendi siparişi olabilir (${x.suspect}) — ${period} hakedişinde komisyon yazılmadı (₺${x.commission.toFixed(2)})` });
    }
  }

  // Sipariş başına konversiyon + siparişi run'a bağla (idempotent guard). Bakiyeye YALNIZ gerçekten yazılan
  // konversiyonlar eklenir: aynı dönem iki kez (ör. çift tıklama) işlenirse ikinci tur kredi yazmaz.
  const done: Record<string, { n: number; sum: number }> = {};
  for (const r of rows) {
    const { error: cErr } = await supabase.from("affiliate_conversions").insert({
      affiliate_id: r.affiliateId,
      order_id: r.orderId,
      order_amount: r.matrah,
      commission_rate: r.rate,
      commission_amount: r.commission,
      status: "paid",
      run_id: runId,
    });
    // order_id UNIQUE → daha önce sayıldıysa atla (çift işlemeye karşı)
    if (cErr) continue;
    await supabase.from("orders").update({ commission_run_id: runId }).eq("id", r.orderId).is("commission_run_id", null);
    const d = (done[r.affiliateId] ??= { n: 0, sum: 0 });
    d.n += 1; d.sum = round2(d.sum + r.commission);
  }
  for (const g of Object.values(byAff)) { g.order_count = done[g.affiliate_id]?.n ?? 0; g.total_commission = done[g.affiliate_id]?.sum ?? 0; }
  const committed = Object.values(done).reduce((a, d) => a + d.n, 0);
  const committedTotal = round2(Object.values(done).reduce((a, d) => a + d.sum, 0));
  await supabase.from("affiliate_payout_runs").update({ order_count: committed, total_commission: committedTotal }).eq("id", runId);

  // Affiliate başına: hakediş YeriHisset Kredisi bakiyesine (tek hesap, kullanıcı 2026-12-01). Nakit / havale ödenince
  // Satış Ortakları'nda "Nakit / havale gönderdim" aynı bakiyeden düşer. E-posta yalnız tercihi "credit" olana.
  let emailed = 0;
  for (const g of Object.values(byAff)) {
    if (g.total_commission <= 0) continue;
    // Bakiye bu anda okunur (sepette harcama / nakit ödeme önizlemeden sonra olmuş olabilir)
    const { data: cur } = await supabase.from("affiliate_profiles").select("credit_balance, total_earnings").eq("id", g.affiliate_id).maybeSingle();
    const prevBal = Number((cur as any)?.credit_balance ?? affInfo[g.affiliate_id]?.credit_balance ?? 0);
    const newBal = round2(prevBal + g.total_commission);
    const prevEarn = Number((cur as any)?.total_earnings ?? affInfo[g.affiliate_id]?.total_earnings ?? 0);
    await supabase.from("affiliate_profiles").update({
      credit_balance: newBal,
      total_earnings: round2(prevEarn + g.total_commission),
    }).eq("id", g.affiliate_id);
    await supabase.from("store_credit_ledger").insert({
      affiliate_id: g.affiliate_id,
      user_id: null,
      type: "earning",
      amount: g.total_commission,
      balance_after: newBal,
      period,
      run_id: runId,
      note: `${period} dönemi hakedişi (${g.order_count} sipariş)`,
    });
    // Ortağa "hakedişin hesabına yüklendi" e-postası (kullanıcı notu 8) — nakit tercihli ortağa gitmez
    const email = affInfo[g.affiliate_id]?.profiles?.email;
    if (email && g.total_commission > 0 && affInfo[g.affiliate_id]?.payout_method === "credit") {
      const r = await sendCreditLoadedEmail({ to: email, name: affInfo[g.affiliate_id]?.profiles?.first_name ?? null, amount: g.total_commission, balance: newBal, period, orderCount: g.order_count }).catch(() => ({ status: "failed" }));
      if (r.status === "sent") emailed++;
    }
  }

  return NextResponse.json({ ok: true, period, mode, committed, grandTotal: committedTotal, runId, summary, emailed });
}

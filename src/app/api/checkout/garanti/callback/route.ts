/* eslint-disable @typescript-eslint/no-explicit-any */
// GARANTİ ORTAK ÖDEME SAYFASI DÖNÜŞÜ (successurl = errorurl = bu adres; tarayıcı POST eder). src/lib/garanti.ts
// Karar (para çekilmişken siparişi asla kaybetme, sahte dönüşle sipariş onaylatma):
//   1) İmza (mağaza anahtarıyla) doğru + alanlar "onaylandı" → ödendi (sipariş sorgusu ayrıca tutarı karşılaştırır)
//   2) İmza tutmuyor → karar bankanın sipariş sorgusuyla: onaylı → ödendi (not düşülür) · onaysız → başarısız
//      · sorgu yapılamadı → sipariş "bekliyor" kalır, yöneticiye uyarı ("Hata alan müşteriler"), müşteriye "kontrol ediyoruz"
//   3) İmza doğru + onaysız → başarısız (stok / kredi geri)
// Ortak yan etkiler src/lib/card-order-result.ts (tek seferlik; ikinci dönüş yan etkisiz).
import { NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase-admin";
import { garantiConfig, verifyReturnHash, returnApproved, returnOrderId, garantiInquiry, toKurus } from "@/lib/garanti";
import { confirmCardOrderPaid, failCardOrder } from "@/lib/card-order-result";
import { go, failUrl, successUrl } from "@/lib/card-return-page";
import { clientIp } from "@/lib/rate-limit";

// Banka red kodu (procreturncode) → ödeme sayfasındaki sabit açıklama anahtarı (G + iki rakam)
const declineKey = (code: string) => (/^\d{2}$/.test(code) ? `G${code}` : null);

export async function POST(req: NextRequest) {
  try {
    return await handle(req);
  } catch (e: any) {
    console.error("[garanti/callback] HATA:", e?.stack || e?.message || e);
    return go(failUrl("teknik"));
  }
}

export async function GET() {
  return go(failUrl("iptal"));
}

async function handle(req: NextRequest) {
  const text = await req.text().catch(() => "");
  const p = Object.fromEntries(new URLSearchParams(text)) as Record<string, string>;
  const oid = returnOrderId(p);
  const c = garantiConfig();
  const supabase = createAdminClient() as any;
  if (!oid) return go(failUrl("iptal"));

  // Teşhis özeti (kart bilgisi yok; maskeli numara da yazılmaz)
  console.log("[garanti/callback] sonuç:", JSON.stringify({ oid, mdstatus: p.mdstatus, procreturncode: p.procreturncode, response: p.response, errmsg: p.errmsg, mderrormessage: p.mderrormessage, hostmsg: p.hostmsg, amount: p.txnamount, fields: Object.keys(p).filter((k) => !/pan|card|cvv|expire|md$|cavv|xid/i.test(k)).join(",") }));

  const cols = "id, user_id, total_amount, order_number, payment_status, status, payment_method, garanti_order_id";
  const { data: order } = await supabase.from("orders").select(cols).eq("garanti_order_id", oid).maybeSingle();
  if (!order) {
    console.error("[garanti/callback] sipariş bulunamadı:", oid);
    await supabase.from("client_errors").insert({ kind: "payment_unmatched", message: `Garanti ${p.response || "?"} ${p.procreturncode || ""} — sipariş bulunamadı (Garanti sipariş no ${oid})`.slice(0, 300), path: "/checkout" });
    return go(failUrl("teknik"));
  }
  if (!c) {
    await supabase.from("client_errors").insert({ kind: "payment_unmatched", message: `Garanti dönüşü geldi ama sunucuda Garanti ayarları yok (sipariş ${order.order_number ? `YH${order.order_number}` : order.id})`, path: "/checkout", order_id: order.id });
    return go(failUrl("teknik"));
  }

  // Tekrar gelen dönüş → dokunma
  if (order.payment_status === "paid") return go(successUrl(order.id));

  const hashOk = verifyReturnHash(p, c.storeKey);
  const fieldsOk = returnApproved(p);
  const total = Number(order.total_amount);
  // Bankaya sor: gerçekten onaylandı mı, hangi tutarla (ikinci doğrulama; imza tutmazsa tek karar yeri)
  const inq = await garantiInquiry(c, oid, total, clientIp(req));
  const inqApproved = inq.reachable && inq.approved;
  const label = order.order_number ? `YH${order.order_number}` : order.id;

  let paid = false;
  const notes: string[] = [];
  if (hashOk && fieldsOk) {
    paid = true;
    if (inq.reachable && !inq.approved) notes.push(`⚠ Garanti dönüşü “onaylandı” dedi ama sipariş sorgusu “${inq.status || inq.code}” döndü — Garanti panelinden kontrol et`);
    if (!inq.reachable) notes.push(`Garanti sipariş sorgusu yapılamadı (${inq.error}) — ödeme dönüş imzasıyla onaylandı`);
  } else if (!hashOk && inqApproved) {
    paid = true;
    notes.push("Garanti dönüş imzası doğrulanamadı; ödeme bankanın sipariş sorgusuyla onaylandı");
  }
  if (paid && inq.reachable && inq.authAmountKurus > 0 && String(inq.authAmountKurus) !== toKurus(total)) {
    notes.push(`⚠ Garanti'de onaylanan tutar (₺${(inq.authAmountKurus / 100).toFixed(2)}) sipariş tutarından (₺${total.toFixed(2)}) farklı — kontrol et`);
  }

  if (paid) {
    const retref = (inq.reachable && inq.retref) || p.hostrefnum || null;
    const authCode = (inq.reachable && inq.authCode) || p.authcode || null;
    await confirmCardOrderPaid(supabase, order, {
      provider: "Garanti",
      paidUpdate: { garanti_retref: retref, garanti_auth_code: authCode },
      providerAmount: p.txnamount && /^\d+$/.test(p.txnamount) ? Number(p.txnamount) / 100 : null,
      extraNotes: notes,
    });
    return go(successUrl(order.id));
  }

  // İmza tutmuyor ve banka sorgusu da yapılamadı → karar verilemez: sipariş bekliyor kalır, yönetici bakar
  if (!hashOk && !inq.reachable) {
    console.error("[garanti/callback] imza tutmadı + sorgu yapılamadı:", oid, inq.error);
    await supabase.from("client_errors").insert({ kind: "payment_unmatched", message: `Garanti dönüşü doğrulanamadı (${label}): imza tutmadı, sipariş sorgusu yapılamadı (${inq.error}). Garanti panelinden ödemeye bak`.slice(0, 300), path: "/checkout", order_id: order.id });
    await supabase.from("order_events").insert({ order_id: order.id, type: "note", note: `⚠ Garanti dönüşü doğrulanamadı (imza tutmadı, sorgu yapılamadı: ${inq.error}) — Garanti panelinden ödemeye bak; ödendiyse “Ödendi” işaretle` });
    return go(failUrl("teknik"));
  }

  // Ödeme olmadı
  if (order.payment_status !== "pending") return go(failUrl("iptal"));
  const md = String(p.mdstatus ?? "");
  const threeDFail = md !== "" && !["1", "2", "3", "4"].includes(md);
  const reason = [
    threeDFail ? `3D doğrulama olmadı (mdstatus ${md}${p.mderrormessage ? ` — ${p.mderrormessage}` : ""})` : "",
    p.procreturncode ? `kod ${p.procreturncode}` : "",
    p.errmsg || p.hostmsg || "",
    !hashOk ? (inq.reachable && inq.status === "NOT_FOUND" ? "(bankada işlem yok — Garanti isteği ödeme sayfasından önce reddetti)" : "(dönüş imzası tutmadı; banka sorgusu: onaysız)") : "",
  ].filter(Boolean).join(" — ") || p.response || "bilinmiyor";
  const failedNow = await failCardOrder(supabase, order, `Garanti: ${reason}`);
  if (!failedNow) return go(failUrl("iptal"));
  const cancelled = !p.procreturncode && (threeDFail || /cancel|iptal/i.test(String(p.mderrormessage || p.errmsg || "")));
  return go(cancelled ? failUrl("iptal") : failUrl("banka", declineKey(String(p.procreturncode || ""))));
}

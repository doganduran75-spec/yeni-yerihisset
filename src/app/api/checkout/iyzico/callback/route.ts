/* eslint-disable @typescript-eslint/no-explicit-any */
import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase-admin";
import { createIyzicoClient } from "@/lib/iyzico";
import { confirmCardOrderPaid, failCardOrder } from "@/lib/card-order-result";
import { go, failUrl, successUrl as successPage } from "@/lib/card-return-page";

// Dönüş sayfası + başarısız adresi: src/lib/card-return-page.ts (Garanti ile ortak)

// Dış sarmal: beklenmeyen bir hata 500 sayfası göstermesin — hata kaydedilir, müşteri ödeme sayfasına döner
// (para çekildiyse sipariş iyzico token'ı ile yeniden sorgulanabilir; ayrıntı pm2 loglarında "[iyzico/callback] HATA")
export async function POST(req: NextRequest) {
  try {
    return await handle(req);
  } catch (e: any) {
    console.error("[iyzico/callback] HATA:", e?.stack || e?.message || e);
    return go(failUrl("teknik"));
  }
}

async function handle(req: NextRequest) {
  // iyzico form POST olarak gönderir — token form field'ında gelir
  let token: string | null = null;

  const contentType = req.headers.get("content-type") ?? "";
  if (contentType.includes("application/x-www-form-urlencoded")) {
    const text = await req.text();
    const params = new URLSearchParams(text);
    token = params.get("token");
  } else {
    try {
      const json = await req.json();
      token = json.token;
    } catch {
      token = null;
    }
  }

  if (!token) {
    return go(failUrl("iptal"));
  }

  const supabase = createAdminClient();
  const iyzipay = createIyzicoClient();

  return new Promise<NextResponse>((resolve) => {
    iyzipay.checkoutForm.retrieve({ locale: "tr", token }, async (err: any, result: any) => {
     try {
      if (err) {
        console.error("[iyzico/callback] retrieve error:", err);
        resolve(go(failUrl("teknik")));
        return;
      }

      // Teşhis: her dönüşte iyzico'nun cevabının özeti (kart bilgisi yok)
      console.log("[iyzico/callback] sonuç:", JSON.stringify({ status: result?.status, paymentStatus: result?.paymentStatus, errorCode: result?.errorCode, errorMessage: result?.errorMessage, conversationId: result?.conversationId, price: result?.paidPrice ?? result?.price }));
      const conversationId: string = result?.conversationId ?? "";
      const paymentStatus: string = result?.paymentStatus ?? "";
      const paymentId: string = result?.paymentId ?? "";

      // Siparişi bul: ödeme anahtarı (token — başlatmada siparişe yazılır) → sepet no (basketId = sipariş id) →
      // conversationId. (iyzico sonuç sorgusunda conversationId'yi yalnız istekte gönderilirse geri yollar → boş geliyordu)
      const cols = "id, user_id, total_amount, order_number, payment_status, status";
      let order: any = (await (supabase as any).from("orders").select(cols).eq("iyzico_token", token).maybeSingle()).data;
      if (!order && result?.basketId) order = (await (supabase as any).from("orders").select(cols).eq("id", String(result.basketId)).maybeSingle()).data;
      if (!order && conversationId) order = (await (supabase as any).from("orders").select(cols).eq("iyzico_conversation_id", conversationId).maybeSingle()).data;

      if (!order) {
        console.error("[iyzico/callback] sipariş bulunamadı:", JSON.stringify({ basketId: result?.basketId, conversationId, paymentStatus }));
        // Ödeme alınmış ama sipariş eşleşmemişse yöneticinin görmesi şart (Pano › Sistem › Hata alan müşteriler)
        await (supabase as any).from("client_errors").insert({ kind: "payment_unmatched", message: `iyzico ${paymentStatus || "?"} — sipariş bulunamadı (sepet ${result?.basketId || "?"}, ödeme no ${paymentId || "?"})`.slice(0, 300), path: "/checkout" });
        resolve(go(failUrl("teknik")));
        return;
      }

      const successUrl = successPage(order.id);

      if (paymentStatus === "SUCCESS") {
        // Onay: ortak kural (src/lib/card-order-result.ts) — tek seferlik; ikinci dönüş yan etkisiz başarı sayfasına gider
        await confirmCardOrderPaid(supabase, order, {
          provider: "iyzico",
          paidUpdate: { iyzico_payment_id: String(paymentId) },
          providerAmount: Number(result?.price ?? NaN),
          extraNotes: result?.fraudStatus === 0 ? ["iyzico bu ödemeyi incelemeye aldı (fraudStatus=0) — iyzico panelinden onayı bekle"] : [],
        });
        resolve(go(successUrl));
      } else {
        // Sipariş zaten ödendi / iptal edildi (tekrar gelen dönüş) → dokunma
        if (order.payment_status !== "pending") {
          resolve(go(order.payment_status === "paid" ? successUrl : failUrl("iptal")));
          return;
        }
        // Ödeme başarısız / iptal → sipariş iptal + stok + kredi geri (ortak kural, tek seferlik)
        const reason = [result?.errorCode, result?.errorMessage].filter(Boolean).join(" — ") || paymentStatus || "bilinmiyor";
        const failedNow = await failCardOrder(supabase, order, reason);
        if (!failedNow) {
          resolve(go(failUrl("iptal")));
          return;
        }
        resolve(go(failUrl(result?.errorCode || result?.errorMessage ? "banka" : "iptal", result?.errorCode)));
      }
     } catch (e: any) {
      console.error("[iyzico/callback] HATA (sonuç işlenirken):", e?.stack || e?.message || e);
      resolve(go(failUrl("teknik")));
     }
    });
  });
}

// iyzico bazen GET ile de callback gönderebilir
export async function GET(req: NextRequest) {
  const token = new URL(req.url).searchParams.get("token");
  if (!token) return go(failUrl("iptal"));

  const fakeReq = new NextRequest(req.url, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: `token=${encodeURIComponent(token)}`,
  });
  return POST(fakeReq);
}

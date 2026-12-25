// GARANTIPAY (kullanıcı 2026-12-25, YH41807: "bizim sistemde başarısız fakat hem sanal pos yönetim ekranında hem de müşteri
// tarafında başarılı … iadede vs sorun yaşamayalım sonra"). Müşteri bankanın sayfasında kart yazmak yerine Garanti
// uygulamasından onayladı; dönüşte 3D sonucu (mdstatus) olmadığı için "00 / onay" gelen ödeme başarısız sayılıp sipariş iptal edildi.
import { readFileSync } from "node:fs";
import crypto from "node:crypto";

const rd = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const KEY = "ornek-anahtar";
const HP = "clientid:oid:authcode:procreturncode:response:rnd:";
const sign = (o) => {
  const p = { clientid: "1", oid: "YH1TA", authcode: "123456", procreturncode: "00", response: "Approved", rnd: "x", hashparams: HP, ...o };
  const val = p.hashparams.split(":").filter(Boolean).map((k) => p[k] ?? "").join("");
  return { ...p, hash: crypto.createHash("sha1").update(Buffer.from(val + KEY, "latin1")).digest("base64") };
};

export default {
  name: "GarantiPay: bankada başarılı ödeme bizde de başarılı",
  async run(t) {
    await t.part("Karar kuralı", async () => {
      const g = await import(new URL("../../src/lib/garanti.ts", import.meta.url).href);
      const gp = sign({});
      t.add(g.verifyReturnHash(gp, KEY) && g.returnApprovedNo3d(gp) && !g.returnApproved(gp) ? "ok" : "fail", "3D sonucu olmayan imzalı onay (GarantiPay) ödendi sayılır");
      const no = [sign({ mdstatus: "0" }), sign({ mdstatus: "7" }), sign({ procreturncode: "05", response: "Declined" }), sign({ authcode: "" }), sign({ response: "" }), sign({ hashparams: "clientid:oid:rnd:" })];
      t.add(no.every((p) => !g.returnApprovedNo3d(p)) ? "ok" : "fail", "3D başarısız · red · provizyonsuz · sonucu imzasız dönüş bu yoldan geçmez", no.map((p) => g.returnApprovedNo3d(p)).join(","));
      t.add(!g.verifyReturnHash({ ...sign({ procreturncode: "05", response: "Declined" }), procreturncode: "00", response: "Approved" }, KEY) ? "ok" : "fail", "Reddi onaya çevrilmiş dönüş imzada takılır");
      const inq = (o) => g.inquiryCaptured({ reachable: true, approved: true, status: "APPROVED", code: "00", authAmountKurus: 335000, retref: "1", authCode: "123456", ...o }, 3350);
      t.add(inq({}) && !inq({ approved: false }) && !inq({ authCode: "" }) && !inq({ authAmountKurus: 0 }) && !inq({ authAmountKurus: 100 }) && !g.inquiryCaptured({ reachable: false, error: "x" }, 3350) ? "ok" : "fail",
        "Banka sorgusu: yalnız onay + provizyon no + aynı tutar “çekildi” sayılır (onay bekleyen GarantiPay isteği sayılmaz)");
    });

    await t.part("Akış", async () => {
      const cb = rd("src/app/api/checkout/garanti/callback/route.ts");
      const undecided = cb.indexOf('if (p.procreturncode === "00" ||');
      t.add(/returnApproved\(p\) \|\| no3d/.test(cb) && undecided > 0 && undecided < cb.indexOf("failCardOrder(supabase, order") ? "ok" : "fail", "Banka “00” dediyse sipariş iptal edilmez; kesinleşmezse yöneticiye uyarı düşer");
      const ce = rd("src/app/api/cron/expire-orders/route.ts"), rc = rd("src/lib/garanti-reconcile.ts");
      t.add(ce.indexOf("reconcileGarantiOrders(supabase)") > 0 && ce.indexOf("reconcileGarantiOrders(supabase)") < ce.indexOf('rpc("expire_unpaid_orders")') ? "ok" : "fail", "Süresi dolan Garanti siparişi iptalden önce bankaya sorulur");
      t.add(/if \(!captured\) \{[\s\S]{0,260}continue;/.test(rc) && /\["pending", "failed"\]\.includes\(o\.payment_status\) && !\(Number\(o\.refunded_amount/.test(rc) ? "ok" : "fail", "Kendiliğinden yalnız kesin çekilmiş ödeme açılır; iade kaydı olan siparişe dokunulmaz");
      const res = rd("src/lib/card-order-result.ts");
      const reset = res.indexOf("restocked_qty: 0"), reduce = res.indexOf('rpc("reduce_order_stock"');
      t.add(reset > 0 && reset < reduce && /auto_expired: false, recovery_due_at: null/.test(res) ? "ok" : "fail", "Yeniden açılan siparişte stok sayacı sıfırlanır (sonraki iade stoğa döner), “ödemen yarıda kaldı” e-postası gitmez");
      const ep = rd("src/app/api/admin/orders/garanti-check/route.ts");
      t.add(/me\?\.role !== "admin"/.test(ep) && /if \(!captured && body\.force !== true\) return/.test(ep) ? "ok" : "fail", "Panel ucu yalnız yöneticiye; banka doğrulamadıysa ayrıca onay ister");
    });

    await t.part("Sıradaki adım düğmesi", async () => {
      const { orderNextStep: nextStep } = await import(new URL("../../src/lib/order-next-step.ts", import.meta.url).href);
      const base = { channel: "site", status: "cancelled", payment_status: "failed", shipment_status: "waiting", invoice_status: "not_required", total_amount: 100, order_items: [] };
      const has = (o) => nextStep({ ...base, ...o }).actions.some((a) => a.key === "card_recheck");
      t.add(has({ payment_method: "garanti", garanti_order_id: "YH1T" }) && !has({ payment_method: "bank_transfer" }) && !has({ payment_method: "garanti", garanti_order_id: "YH1T", payment_status: "refunded" }) ? "ok" : "fail",
        "“Garanti'ye sor: ödendi mi?” yalnız ödemesi başarısız Garanti siparişinde");
      t.add(nextStep({ ...base, payment_method: "garanti", garanti_order_id: "YH1T" }).needsAction === false ? "ok" : "fail", "Yarım kalan denemeler “Bekleyen işlerim”i doldurmaz");
    });

    await t.part("Yetki", async () => {
      if (typeof t.api !== "function") return;
      let r;
      try { r = await t.api("/api/admin/orders/garanti-check", { body: { orderId: "00000000-0000-0000-0000-000000000000" } }); } catch { return; } // yerel çalıştırma
      if (r?.status) t.add(r.status === 401 ? "ok" : "fail", "Girişsiz istek reddedilir", String(r.status));
    });
  },
};

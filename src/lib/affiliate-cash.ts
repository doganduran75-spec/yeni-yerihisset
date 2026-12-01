// SATIŞ ORTAKLIĞI — NAKİT / HAVALE ÖDEME (kullanıcı 2026-11-29). Hakediş işlenirken ortak başına ödeme şekli seçilir:
// "credit" = YeriHisset Kredisi (site içi), "cash" = nakit / havale → ortağın alacağına (affiliate_profiles.cash_balance)
// yazılır; yönetici "Ödeme yaptım" deyince alacaktan düşer (affiliate_cash_ledger). Saf kurallar — regresyon dener.

export type PayoutMethod = "credit" | "cash";
export const PAYOUT_METHOD_LABEL: Record<PayoutMethod, string> = { credit: "Site kredisi", cash: "Nakit / havale" };

export function payoutMethodOf(v: unknown): PayoutMethod {
  return v === "cash" ? "cash" : "credit";
}

// ── TEK HESAP (kullanıcı 2026-12-01): "hakedişi hesaba işle derim. oradaki rakam hesabına işlenir. sonra ben o rakamı
// nakit gönderirsem nakit gönderdim derim." Hakediş işlenirken ödeme şekli SORULMAZ — tutar ortağın YeriHisset Kredisi
// bakiyesine (affiliate_profiles.credit_balance) yazılır. Yönetici nakit / havale gönderince "Nakit / havale gönderdim"
// → aynı bakiyeden düşer (store_credit_ledger type "cash_payout"). Bakiyeden fazlası ödenmiş sayılamaz. payout_method
// artık yalnız ortağın tercihi: "credit" olana hakediş e-postası gider, "cash" olana gitmez (e-posta kuralı değişmedi).

/** Bakiyeden nakit / havale ödemesini düş: bakiyeden fazlası olamaz (ortak krediyi sitede harcamış olabilir) */
export function applyCashPayout(balance: number, amount: number): { balance: number } | { error: string } {
  const b = Math.round(Number(balance || 0) * 100) / 100;
  if (amount > b + 0.004) return { error: `Hesapta ₺${b.toLocaleString("tr-TR", { minimumFractionDigits: 2 })} var; en fazla bu kadar ödeme işlenebilir.` };
  return { balance: Math.round((b - amount) * 100) / 100 };
}

/** Hesap hareketi adı (yönetici paneli + Hesabım aynı dil) */
export function ledgerLabel(l: { type?: string | null; period?: string | null; method?: string | null; note?: string | null }): string {
  switch (l.type) {
    case "earning": return `Hakediş${l.period ? ` (${l.period})` : ""}`;
    // store_credit_ledger'da yöntem kolonu yok → not "Nakit · 01.12.2026 · …" / "Havale · …" ile başlar
    case "cash_payout": return `${(l.method ?? (/^nakit/i.test(String(l.note || "")) ? "nakit" : "havale")) === "nakit" ? "Nakit" : "Havale"} ile ödendi`;
    case "payment": return `Ödeme — ${l.method === "nakit" ? "nakit" : "havale"}`; // eski alacak defteri (2026-11-29 – 12-01)
    case "refund": case "restore": return "İade (sepette kullanılan kredi geri geldi)";
    default: return "Sepette kullanım";
  }
}

export type CashPayment = { affiliateId: string; amount: number; method: "havale" | "nakit"; paidOn: string; note: string | null };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** "Ödeme yaptım" isteğini denetler: tutar > 0 (virgüllü de olur), yöntem havale / nakit, gün YYYY-MM-DD (boşsa bugün). */
export function parseCashPayment(v: unknown, today = new Date()): CashPayment | { error: string } {
  const b = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const affiliateId = String(b.affiliate_id ?? "");
  if (!UUID.test(affiliateId)) return { error: "Satış ortağı seçilmedi." };
  const raw = String(b.amount ?? "").trim();
  // "1.234,56" (Türkçe) ve "314.91" / 314.91 (sayı kutusu) ikisi de doğru okunur
  const amount = Math.round(Number(raw.includes(",") ? raw.replace(/\./g, "").replace(",", ".") : raw) * 100) / 100;
  if (!Number.isFinite(amount) || amount <= 0) return { error: "Ödenen tutarı yaz (0'dan büyük)." };
  if (amount > 1_000_000) return { error: "Tutar çok büyük — kontrol et." };
  const method = b.method === "nakit" ? "nakit" : b.method === "havale" ? "havale" : null;
  if (!method) return { error: "Ödeme yöntemini seç (havale / nakit)." };
  const d = String(b.paid_on ?? "").trim() || today.toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || Number.isNaN(new Date(`${d}T00:00:00Z`).getTime())) return { error: "Ödeme günü geçersiz." };
  const note = String(b.note ?? "").trim().slice(0, 300) || null;
  return { affiliateId, amount, method, paidOn: d, note };
}

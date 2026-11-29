// SATIŞ ORTAKLIĞI — NAKİT / HAVALE ÖDEME (kullanıcı 2026-11-29). Hakediş işlenirken ortak başına ödeme şekli seçilir:
// "credit" = YeriHisset Kredisi (site içi), "cash" = nakit / havale → ortağın alacağına (affiliate_profiles.cash_balance)
// yazılır; yönetici "Ödeme yaptım" deyince alacaktan düşer (affiliate_cash_ledger). Saf kurallar — regresyon dener.

export type PayoutMethod = "credit" | "cash";
export const PAYOUT_METHOD_LABEL: Record<PayoutMethod, string> = { credit: "Site kredisi", cash: "Nakit / havale" };

export function payoutMethodOf(v: unknown): PayoutMethod {
  return v === "cash" ? "cash" : "credit";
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

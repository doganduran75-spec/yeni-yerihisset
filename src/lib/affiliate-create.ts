// SATIŞ ORTAĞI EKLE (kullanıcı 2026-11-29: Elena — eski sitede "elena10" kodunu takipçilerine veriyor; "Mert ile aynı
// kategoride olsun"): yönetici panelden ortak ekler. Hesap yoksa ŞİFRESİZ üye açılır (misafir siparişiyle aynı yol),
// Kişiler'deki aynı e-postalı kayıt hesaba bağlanır, ortak + (isteğe bağlı) ortağa bağlı kupon açılır, eski siteden
// aktarılan ve kuponunda bu kod olan siparişler ortağa bağlanır (hakediş). Saf denetim — regresyon dener.

export type AffiliateCreateInput = {
  email: string; firstName: string; lastName: string; phone: string | null;
  code: string; couponCode: string | null; couponPercent: number; rate: number; payoutMethod: "credit" | "cash";
};

const num = (v: unknown) => {
  const s = String(v ?? "").trim().replace(",", ".");
  return s === "" ? NaN : Number(s);
};

export function parseAffiliateCreate(v: unknown): AffiliateCreateInput | { error: string } {
  const b = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const email = String(b.email ?? "").trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { error: "Geçerli bir e-posta yaz." };
  const firstName = String(b.first_name ?? "").trim().slice(0, 60);
  const lastName = String(b.last_name ?? "").trim().slice(0, 60);
  if (!firstName || !lastName) return { error: "Ad ve soyad yaz." };
  const digits = String(b.phone ?? "").replace(/\D/g, "").replace(/^90(?=\d{10}$)/, "").replace(/^0(?=\d{10}$)/, "");
  const phone = digits ? (digits.length === 10 ? digits : "") : null;
  if (phone === "") return { error: "Telefon 10 haneli olmalı (boş da bırakılabilir)." };
  const code = String(b.code ?? "").trim().toLowerCase();
  if (!/^[a-z0-9]{3,20}$/.test(code)) return { error: "Ortak kodu 3–20 harf / rakam olmalı (Türkçe harf ve boşluk yok), ör. elena." };
  const cc = String(b.coupon_code ?? "").trim().toUpperCase();
  if (cc && !/^[A-Z0-9-]{3,30}$/.test(cc)) return { error: "Kupon kodu 3–30 harf / rakam olmalı, ör. ELENA10." };
  const couponPercent = cc ? num(b.coupon_percent) : 0;
  if (cc && !(couponPercent > 0 && couponPercent <= 50)) return { error: "Kupon indirimi %1–50 arası olmalı." };
  const rate = num(b.rate);
  if (!(rate > 0 && rate <= 50)) return { error: "Komisyon oranı %1–50 arası olmalı." };
  const payoutMethod = b.payout_method === "credit" ? "credit" : "cash";
  return { email, firstName, lastName, phone, code, couponCode: cc || null, couponPercent, rate, payoutMethod };
}

/** Eski siparişin kupon kodları (external_raw.coupons) arasında bu kod var mı — harf farksız */
export function orderHasCode(coupons: unknown, code: string): boolean {
  const c = code.toUpperCase();
  return Array.isArray(coupons) && coupons.some((k) => String(k).toUpperCase() === c);
}

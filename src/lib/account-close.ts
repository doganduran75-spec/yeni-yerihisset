/* eslint-disable @typescript-eslint/no-explicit-any */
// HESAP KAPATMA (yumuşak) — müşterinin "hesabımı sil"i (KVKK, /api/account/delete) ve yöneticinin siparişi olan hesabı
// kapatması (kullanıcı 2026-12-12: hoş geldin gönderimi başladı, "bazı mail adreslerini silmek istiyorum ama üye
// sayfasından silemiyorum" — siparişi olan hesap sert silinmez, sipariş / fatura kaydı yasal olarak saklanır).
//  - profil kişisel verisi anonimleşir + e-posta serbest kalır (kişi aynı adresle sıfırdan üye olabilir),
//  - kayıtlı adresler silinir, bekleyen kuyruk e-postaları iptal edilir, bağlı kişi (CRM) kaydı silinir,
//  - giriş kapanır (auth kullanıcı banlanır — satır ve sipariş bağları durur),
//  - siparişler KORUNUR. deleted_at → hoş geldin / kampanya kitlelerine girmez.
export async function closeAccount(sb: any, userId: string): Promise<void> {
  const anonEmail = `silindi-${userId}@anonim.yerihisset.invalid`;
  const { data: prof } = await sb.from("profiles").select("email").eq("id", userId).maybeSingle();
  const oldEmail = String(prof?.email || "").trim();

  const { error } = await sb.from("profiles").update({
    first_name: "Silinmiş",
    last_name: "Kullanıcı",
    phone: null,
    identity_number: null,
    email: anonEmail,
    deleted_at: new Date().toISOString(),
  }).eq("id", userId);
  if (error) throw new Error(error.message);

  await sb.from("user_addresses").delete().eq("user_id", userId);
  await sb.from("contacts").delete().eq("linked_user_id", userId);
  if (oldEmail) await sb.from("email_queue").delete().ilike("recipient_email", oldEmail).eq("status", "pending");

  // İki ayrı çağrı: e-posta değişikliği reddedilse bile ban mutlaka uygulansın.
  try {
    const { error: banErr } = await sb.auth.admin.updateUserById(userId, { ban_duration: "876000h" });
    if (banErr) console.error("[account-close] ban hatası:", banErr.message);
    const { error: mailErr } = await sb.auth.admin.updateUserById(userId, { email: anonEmail, email_confirm: true, user_metadata: {} });
    if (mailErr) console.error("[account-close] e-posta anonimleştirme hatası:", mailErr.message);
  } catch (e: any) {
    console.error("[account-close] auth hatası:", e?.message || e);
  }
}

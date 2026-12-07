/* eslint-disable @typescript-eslint/no-explicit-any */
// E-POSTA TEKRAR GÖNDER BEKLEMESİ (kullanıcı 2026-12-07, MIG 20261224): aynı adrese aynı türden e-posta 60 sn içinde
// ikinci kez gitmez. Sebep: "Şifremi unuttum"a peş peşe basan müşteri — her yeni istek önceki e-postadaki bağlantıyı
// geçersiz kılıyor. Düğmelerde de 60 sn sayaç var (useCooldown); bu sunucu tarafı (sayfa yenilense de geçerli).
// Türler: forgot (şifre sıfırlama), verify (e-posta onayı), guest (misafir "şifreni belirle").

export const MAIL_COOLDOWN_SEC = 60;

/** true → gönder (an kaydedildi); false → bu adrese bu türden az önce gönderildi, gönderme. */
export async function mailCooldownOk(sb: any, kind: "forgot" | "verify" | "guest", email: string): Promise<boolean> {
  const { data, error } = await sb.rpc("mail_cooldown_ok", { p_key: `${kind}:${String(email || "").trim().toLowerCase()}`, p_seconds: MAIL_COOLDOWN_SEC });
  if (error) {
    // Fonksiyon yoksa (migration henüz çalışmadı) e-posta yine gitsin — IP sınırı geçerli
    console.error("[mail-cooldown]", kind, error.message);
    return true;
  }
  return data === true;
}

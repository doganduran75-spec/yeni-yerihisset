# Erişim listesi — hangi hesaplar gerekiyor

**Buraya şifre yazma.** Şifreler bir şifre yöneticisinde ya da kapalı zarfta dursun; bu liste yalnız neyin gerektiğini söyler.

## Önce bunlar: kaybolursa geri dönüş zor

| Erişim | Neden kritik | Kaybolursa |
|---|---|---|
| Yedek parolaları (PAROLA1, PAROLA2) | Google Drive'daki yedeği açan tek şey | Drive yedeği **bir daha açılamaz** |
| GitHub hesabı | Sitenin bütün kodu | Sunucudaki kopya kalır |
| Contabo hesabı (yeni sunucu) | Sunucunun kendisi; SSH bozulursa VNC konsolu | Sunucuya son giriş yolu gider |
| Sunucu SSH anahtarı + parolası | Sunucuya giriş yalnız bu anahtarla, şifreyle giriş kapalı | Contabo VNC konsolundan yeni anahtar eklenir (root şifresi gerekir) |
| gkg.net hesabı | Alan adları ve DNS | Site başka sunucuya taşınamaz |
| Bu hesapların e-postası ve telefonu | Şifre sıfırlama ve doğrulama kodları buraya gelir | Diğer hesaplar da kilitlenir |

## İşin yürümesi için

| Hesap | Ne için | Anahtarı nerede kayıtlı |
|---|---|---|
| Site yönetici hesabı | `/admin` paneli | – |
| Garanti sanal POS | Kart tahsilatı, iade | Sunucu `.env.local` |
| iyzico | Yedek kart sağlayıcı, eski iadeler | Sunucu `.env.local` |
| Trendyol, Hepsiburada satıcı panelleri | Stok, fiyat, sipariş | Panel › Ayarlar › Entegrasyonlar |
| Paraşüt | Fatura | Panelden "Paraşüt ile bağlan" |
| Basit Kargo, Kargonomi | Kargo | Panel › Ayarlar › Entegrasyonlar |
| E-posta (eski sunucu, ISPConfig) | info@ kutusu, sitenin e-posta göndermesi | Panel › Ayarlar › SMTP |
| Google (Analytics, Search Console, Ads, Merchant, Drive) | Ölçüm, reklam, yedek kopyası | Panel + sunucu rclone ayarı |
| Meta (Instagram, Facebook, Ads) | Reklam, satış ölçümü | Panel › Ayarlar › Entegrasyonlar |
| Telegram botu | Bildirimler | Panel › Ayarlar › Entegrasyonlar |

## Site sahibinin yapacakları

- [ ] İlk tablodaki her satırın şifresi, **bilgisayarın dışında** bir yerde de duruyor
- [ ] SSH anahtarının bir kopyası güvenli yerde (yalnız tek bilgisayardaysa o bilgisayar bozulunca giriş gider)
- [ ] Güvendiğin bir kişi bu bilgilerin nerede durduğunu biliyor

## Bir yazılımcıya erişim verirken

1. GitHub'da depoya kendi hesabıyla ekle (kendi şifreni verme).
2. Sunucuya onun SSH anahtarını ekle: `/root/.ssh/authorized_keys` dosyasına yeni satır.
3. Panelde ona ayrı yönetici hesabı aç.
4. İş bitince üçünü de kaldır; `SUPABASE_SERVICE_ROLE_KEY` ve entegrasyon anahtarlarını gördüyse yenile.

Root erişimi müşteri bilgilerinin tamamını açar. Önce gizlilik konusunda yazılı anlaş.

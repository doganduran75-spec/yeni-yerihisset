# Mimari — sistem nasıl çalışıyor

Bu doküman siteyi hiç bilmeyen bir yazılımcı içindir. Şifre ya da müşteri bilgisi içermez.
Arıza için [RUNBOOK.md](RUNBOOK.md), hesaplar için [ERISIM-LISTESI.md](ERISIM-LISTESI.md).

## 1. Büyük resim

```
Ziyaretçi ──HTTPS──▶ Caddy (443) ──▶ Next.js uygulaması (pm2, 127.0.0.1:3000, 2 kopya)
                       │                     │
                       │                     ├──▶ Garanti / iyzico        (kart ödemesi)
                       │                     ├──▶ Trendyol / Hepsiburada  (stok, fiyat, sipariş)
                       │                     ├──▶ Paraşüt                 (e-Arşiv / e-Fatura)
                       │                     ├──▶ Basit Kargo / Kargonomi (kargo kodu, takip)
                       │                     ├──▶ SMTP (eski sunucu)      (e-posta)
                       │                     └──▶ Telegram, Google, Meta  (bildirim, ölçüm)
                       ▼
                 supabase.yerihisset.com ──▶ Supabase (Docker, 127.0.0.1:8000) ──▶ PostgreSQL + görsel dosyaları
```

Tek sunucu (Ubuntu 24.04, 4 işlemci, 8 GB bellek) her şeyi çalıştırır. **E-posta kutuları ayrı, eski sunucudadır.**

| Alan adı | Ne açar |
|---|---|
| yerihisset.com | Mağaza + `/admin` paneli |
| supabase.yerihisset.com | Veritabanı API'si ve görseller (kapanırsa site ürün gösteremez) |
| attipas.com.tr, dodura.com | Aynı uygulama; `src/proxy.ts` alan adına bakıp `src/app/attipas-site`, `src/app/dodura-site` sayfalarını verir |
| dev.yerihisset.com | Şifreli test adresi (aynı uygulama, aynı veritabanı) |

DNS kayıtları gkg.net panelindedir. `mail` kaydı eski sunucuyu (84.247.132.22) gösterir, değiştirilmez.

## 2. Sunucudaki yerler

| Yol | İçerik |
|---|---|
| `/opt/yerihisset-app` | Bu deponun kopyası. Gizli ayarlar `.env.local` dosyasında |
| `/opt/yerihisset-supabase` | Supabase kurulumu (Docker Compose, kendi `.env` dosyası) |
| `/etc/caddy/Caddyfile` | Alan adları, HTTPS, bakım sayfası |
| `/opt/backups/daily` | Gece yedekleri (14 gün); şifreli kopya Google Drive'da (30 gün) |
| `/root/.yh-cron-header` | Zamanlanmış işlerin site ile konuşurken kullandığı şifre |
| `/var/log/yerihisset-*.log` | Yedek, sağlık, güncelleme, açılış kayıtları |

Supabase'in kullanılmayan servisleri (studio, realtime, pooler, functions) bilerek kapalıdır: `scripts/supabase-slim.sh`.
Compose komutlarına `-f` verme; dosya listesi Supabase `.env` içindeki `COMPOSE_FILE` ile gelir.

## 3. Kod haritası

| Klasör | İçerik |
|---|---|
| `src/app` | Sayfalar (mağaza, ürün, sepet, ödeme, hesap) |
| `src/app/admin` | Yönetim paneli |
| `src/app/api` | Sunucu uçları. `api/admin` panel, `api/cron` zamanlanmış işler, `api/checkout` ödeme |
| `src/lib` | İş kuralları ve dış servis istemcileri. **Kuralların çoğu burada** |
| `src/lib/marketplace` | Trendyol, Hepsiburada, Amazon (Amazon yazıldı, kullanılmıyor) |
| `src/config` | Varsayılan metinler ve sabitler |
| `src/store` | Sepet (tarayıcıda tutulur) |
| `supabase/migrations` | Veritabanı değişiklikleri, tarih sırasıyla |
| `scripts` | Deploy, yedek, sunucu betikleri. Her dosyanın başında ne yaptığı yazar |
| `scripts/regression` | Otomatik testler |
| `mobile` | Denenmiş mobil uygulama başlangıcı, **kullanılmıyor** |

Kod yorumları ve commit mesajları neyin **neden** yapıldığını anlatır. Garip görünen bir kuralı değiştirmeden önce
`git log -S "aranan metin"` ile nedenine bak.

## 4. Veritabanı

Gerçek kaynak canlı veritabanıdır. Ana tablolar:

| Konu | Tablolar |
|---|---|
| Ürün | `products`, `product_variants` (numara + stok), `product_models`, `brands`, `categories`, `size_charts` |
| Sipariş | `orders`, `order_items`, `order_events` (sipariş geçmişi), `order_cases` (iade / değişim) |
| Müşteri | `profiles`, `user_addresses`, `user_roles`, `contacts`, `messages`; giriş hesapları `auth.users` |
| Pazaryeri | `marketplace_stock_sync` (kuyruk), `marketplace_stock_log` (geçmiş), `marketplace_listings`, `marketplace_order_sync` |
| E-posta | `email_templates`, `email_queue`, `notification_log`, `email_approvals` |
| Ayar | `settings` (tek satır; dış servis anahtarlarının çoğu burada), `static_pages`, `site_content` |
| İzleme | `client_errors` (site hataları), `server_health_runs`, `backup_runs`, `cron_heartbeats` |

### Bilinmesi şart olanlar

- **Boş veritabanı yalnız migration dosyalarından kurulamaz.** `product_variants`, `brands`, `messages`, `roles`,
  `user_addresses`, `kb_articles` gibi 11 tablo ilk günlerde elle açıldı. Yeni ortam için yedeği geri yükle ya da canlıdan
  yalnız yapıyı al: `docker exec supabase-db pg_dump -U supabase_admin -d postgres -s -n public`.
  Bu çıktı `auth.users` üzerindeki tetikleyicileri içermez; onları migration dosyalarında `ON auth.users` arayıp ayrıca ekle.
- **Uygulanan migration'ların kaydı tutulmaz.** Her dosya elle bir kez çalıştırılır; eksik kalanı deploy sonundaki test söyler.
- **Yetki kuralları veritabanındadır (RLS).** Tarayıcı veritabanına doğrudan bağlanır, yani yeni bir tablo kural yazılmazsa
  dışarı açık kalır. Yeni tabloda RLS aç.
- `settings` tablosunda gizli kolonlar tarayıcıya kapalıdır. Tarayıcının okuyacağı yeni kolona ayrıca
  `GRANT SELECT (kolon) ... TO anon, authenticated` gerekir; `select("*")` çalışmaz.
- `SECURITY DEFINER` fonksiyonda yetki için `current_user` kullanma (hep `postgres` döner).
  `public.is_admin() OR public.trusted_db_caller()` kullan.
- `src/lib/database.types.ts` geriden gelebilir; yenileme komutu `next.config.ts` içinde yazılı.

## 5. Ana akışlar

### Giriş ve yetki
Oturum çerezde değil, tarayıcının `localStorage` alanındadır. Bu yüzden `src/proxy.ts` kimin girdiğini göremez. Tarayıcı
API'ye `Authorization: Bearer` başlığı yollar, sunucu `src/lib/auth-from-request.ts` ile doğrular. Panel uçlarının her biri
yönetici kontrolünü kendisi yapar. `src/lib/supabase-admin.ts` tüm yetki kurallarını atlar, yalnız sunucuda kullanılır.

### Sipariş ve ödeme
1. Fiyat tarayıcıdan alınmaz, sunucuda yeniden hesaplanır: `src/lib/order-pricing.ts`.
2. **Havale:** `api/orders/create` siparişi açar ve stoğu düşer. **Kart:** `api/checkout/iyzico/initialize` siparişi açar. Adı
   iyzico olsa da **Garanti de buradan geçer**; sağlayıcı panelde Ayarlar › Ödeme Yöntemleri'nden seçilir.
3. Banka dönüşü: `api/checkout/garanti/callback` ya da `api/checkout/iyzico/callback`. Ortak sonuç işlemi
   `src/lib/card-order-result.ts`. Kart bilgisi siteye hiç gelmez. Dönüşü gelmeyen ya da eksik gelen Garanti ödemesi
   (ör. GarantiPay) bankaya sorularak bulunur: `src/lib/garanti-reconcile.ts` (15 dakikada bir + siparişteki düğme).
4. Ödenmeyen sipariş `expire-orders` işiyle iptal olur, stok geri döner.
5. Hangi durumda hangi düğme çıkar: `src/lib/order-next-step.ts`. İptal ve iade: `api/admin/orders/action`.

### Stok
Stok yalnız veritabanı fonksiyonlarıyla düşer ve geri eklenir (`reduce_order_stock`, `restore_order_stock`); aynı sipariş iki
kez düşmez. Stok nereden değişirse değişsin veritabanı tetikleyicisi pazaryeri kuyruğuna yazar, `src/lib/marketplace/sync.ts`
gönderir. Pazaryeri siparişi de `src/lib/marketplace/orders.ts` ile gelip site stoğunu düşer.

### E-posta
Tüm e-postalar `src/lib/mail-guard.ts` üzerinden çıkar. İki fren vardır: Ayarlar'daki **e-posta kilidi** ve ilk kez gönderilen
türün onay beklemesi (`/admin/email-onay`). Toplu e-postalar kuyruktan, sipariş e-postaları anında gider.

### Fatura ve kargo
Fatura: `src/lib/parasut-invoice.ts` (Paraşüt). Kargo: `src/lib/kargonomi-flow.ts`; adı Kargonomi olsa da Basit Kargo'yu da yönetir.

## 6. Zamanlanmış işler

Root crontab (`crontab -l` ile görülür). Hepsi `x-cron-secret` başlığıyla `http://localhost:3000` adresini çağırır:

| Sıklık | Uç | İş |
|---|---|---|
| Her dakika | `/api/cron/marketplace-sync` | Pazaryeri siparişleri, stok, Telegram; daha seyrek: kargo, Paraşüt, Google |
| 5 dakika | `/api/cron/process-email-queue` | E-posta kuyruğu |
| 15 dakika | `/api/cron/expire-orders` | Ödenmeyen siparişler |
| Saat başı | `/api/cron/cart-abandonment` | Sepet hatırlatma |
| 04:00 | `/api/cron/analytics-maintenance` | Ziyaret özeti ve temizlik |

`/etc/cron.d` içindekiler: gece yedeği 03:30, pazar 04:30 yedek denemesi, 04:30 sistem güncellemesi, 15 dakikada bir sağlık
kontrolü (sonunda `/api/cron/server-health` ucunu çağırır).

Sunucu saati Avrupa saatidir (Türkiye'den kışın 2, yazın 1 saat geri), veritabanı saati UTC'dir.

## 7. Ayarlar ve gizli bilgiler

İki yerde durur: **panel** (Ayarlar › Entegrasyonlar → `settings` tablosu) ve **sunucudaki `.env.local`**. Panelde olanlar:
Trendyol, Hepsiburada, kargo, Telegram, Meta, Google, SMTP. Paraşüt bağlantısı `parasut_auth` tablosundadır.

`.env.local` değişkenleri (değerleri buraya yazma):

| Değişken | Ne işe yarar |
|---|---|
| `NEXT_PUBLIC_SITE_URL` | Sitenin adresi (e-posta bağlantıları, ödeme dönüşü) |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Veritabanı adresi ve herkese açık anahtar |
| `SUPABASE_SERVICE_ROLE_KEY` | **Tam yetkili** anahtar, asla tarayıcıya gitmez |
| `CRON_SECRET` | Zamanlanmış işlerin şifresi; değiştirmek için `scripts/cron-secret-rotate.sh` |
| `GARANTI_MODE`, `GARANTI_MERCHANT_ID`, `GARANTI_TERMINAL_ID`, `GARANTI_STORE_KEY`, `GARANTI_PROVAUT_PASSWORD`, `GARANTI_PROVOOS_PASSWORD`, `GARANTI_PROVRFN_PASSWORD` | Garanti sanal POS; `scripts/garanti-env.sh` ile yazılır |
| `IYZICO_API_KEY`, `IYZICO_SECRET_KEY`, `IYZICO_BASE_URL` | iyzico |
| `KARGONOMI_API_TOKEN`, `KARGONOMI_WAREHOUSE_ID` | Kargonomi (panelde de girilebilir) |
| `POW_SECRET` | Form bot koruması |
| `MAINTENANCE_MODE`, `MAINTENANCE_BYPASS_TOKEN` | Bakım modu |
| `NEXT_PUBLIC_NOINDEX`, `NEXT_PUBLIC_GSC_VERIFICATION`, `NEXT_PUBLIC_SOCIAL_LOGIN` | Arama motoru engeli, Search Console, Google ile giriş |
| `LEAD_MAGNET_COUPON`, `ATTIPAS_HOSTS`, `ATTIPAS_SITE_URL`, `DODURA_HOSTS`, `DODURA_SITE_URL`, `DODURA_TRENDYOL_URL` | İsteğe bağlı, varsayılanı kodda |

`NEXT_PUBLIC_` ile başlayanlar derlemeye gömülür: değişince deploy gerekir.

## 8. Yerelde çalıştırma

1. Node 22 kur, depoyu klonla, `npm ci`.
2. `.env.local` oluştur; en az `NEXT_PUBLIC_SITE_URL`, iki `NEXT_PUBLIC_SUPABASE_*` ve `SUPABASE_SERVICE_ROLE_KEY`.
3. **Canlı anahtarları yerelde kullanma:** gerçek müşteriye e-posta, gerçek pazaryerine stok gidebilir. Kendi Supabase'ini
   aç, yapıyı 4. bölümdeki gibi aktar, deneme verisi gir.
4. `npm run dev`. Tanıtım siteleri: `http://attipas.localhost:3000`, `http://dodura.localhost:3000`.

Veritabanı olmadan da açılır; ürünler boş, metinler varsayılan gelir (yerleşim denemek için yeter).

## 9. Değişiklik yapma ve yayına alma

1. Kodu değiştir, `npx tsc --noEmit` temiz olsun, aynı commit'te `scripts/regression` altına test ekle, `main`'e push et.
2. Veritabanı değişiyorsa yeni bir `supabase/migrations/<tarih>_<ad>.sql` yaz; ikinci kez çalışınca bozulmasın.
3. Sunucuda, önce migration sonra deploy:

```bash
cd /opt/yerihisset-app && git pull
docker exec -i supabase-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 < supabase/migrations/DOSYA.sql
docker restart supabase-rest      # yalnız tablo / kolon / fonksiyon değiştiyse
bash scripts/deploy.sh
```

4. Sonda `SONUÇ: ✓ PASS` ve `KOD: <commit>` satırlarına bak. Site derleme boyunca açık kalır; derleme hata verirse eski sürüm
   çalışmaya devam eder.

Sunucudaki git anahtarı salt okunurdur: kodu sunucuda değil kendi bilgisayarında değiştirip push et.

Yeni bir dış servis eklenince `next.config.ts` içindeki güvenlik listesine (CSP) adresini yaz, yoksa tarayıcı engeller.
Veriyi yalnız veritabanında ya da Supabase Storage'da tut; başka yerdeyse yedeğe elle eklenmelidir.

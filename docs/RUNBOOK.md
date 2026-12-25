# Runbook — bir şey bozulunca ne yapılır

Komutlar sunucuda, root olarak çalışır. Üstten alta sırayla ilerle; sorun çözülünce dur.
Sistemin genel anlatımı: [MIMARI.md](MIMARI.md).

## İlk 2 dakika

```bash
curl -s https://yerihisset.com/api/health          # {"ok":true} → site ve veritabanı çalışıyor
pm2 status                                         # yerihisset: online olmalı
docker ps --format '{{.Names}}: {{.Status}}'       # supabase-*: healthy olmalı
df -h / && free -m                                 # disk doldu mu, bellek bitti mi
```

Sunucu çalışıyorsa panelde `/admin` › Sunucu Sağlığı ve `/admin/system` çoğu sorunun nedenini yazar.
Tüm işlevleri birden denemek için (1–2 dakika, kendi test verisini siler): `node scripts/regression.mjs`.

**Kayıtlar nerede**

| Ne | Komut |
|---|---|
| Site hataları | `pm2 logs yerihisset --err --lines 100 --nostream` |
| Veritabanı | `docker logs --tail 100 supabase-db` |
| Veritabanı API'si | `docker logs --tail 100 supabase-rest` |
| HTTPS / alan adı | `journalctl -u caddy -n 100 --no-pager` |
| Yedek, sağlık | `tail -20 /var/log/yerihisset-backup.log`, `tail -20 /var/log/yerihisset-health.log` |

Müşterinin gördüğü hatalar `client_errors` tablosunda ve `/admin/system` › "Hata alan müşteriler" altında.

## 1. Site açılmıyor

| Belirti | Neden | Yapılacak |
|---|---|---|
| "Bakım" sayfası görünüyor | Uygulama kapalı ya da açılıyor | `pm2 status`; durmuşsa `pm2 start yerihisset`, sürekli yeniden başlıyorsa hata kayıtlarına bak |
| Site açık, ürün yok | Supabase kapalı | Bölüm 2 |
| Sertifika uyarısı | Caddy ya da DNS | `caddy validate --config /etc/caddy/Caddyfile`, sonra `systemctl reload caddy` |
| Hiç yanıt yok, SSH de yok | Sunucu kapalı | Contabo panelinden yeniden başlat ya da VNC ile bak |
| Yalnız bir tanıtım sitesi kapalı | DNS ya da Caddy bloğu | `scripts/attipas-caddy.sh`, `scripts/dodura-caddy.sh` başındaki açıklama |

Yeniden başlatma sonrası site 1–2 dakika bakım sayfası gösterir: `scripts/wait-for-backend.sh` veritabanını bekler (en fazla 10 dakika).

## 2. Veritabanı ya da Supabase kapalı

```bash
cd /opt/yerihisset-supabase && docker compose ps
docker compose up -d
bash /opt/yerihisset-app/scripts/wait-for-backend.sh --check
```

Disk doluysa veritabanı açılmaz, önce yer aç (Bölüm 8). `docker compose down -v` **asla** çalıştırma: `-v` veriyi siler.

## 3. Son deploy bir şeyi bozdu

**Derleme hatası:** acele yok, site eski sürümle çalışıyor. Hatayı düzelt, yeniden deploy et.

**Yayına çıktı ama bozuk — tercih edilen yol** (kendi bilgisayarında, sonra sunucuda):

```bash
git revert <bozuk-commit> && git push
cd /opt/yerihisset-app && git pull && bash scripts/deploy.sh
```

**Hemen dönmek gerekiyorsa** önceki sürüm bir sonraki deploy'a kadar `.next-old` klasöründe durur (bu yol henüz denenmedi):

```bash
cd /opt/yerihisset-app && ls .next-old/BUILD_ID
mv .next .next-bozuk && mv .next-old .next && pm2 reload yerihisset
```

Paketler (`package-lock.json`) o deploy'da değiştiyse bu kısa yolu kullanma. Kodu geri almak veritabanı değişikliğini geri almaz.

**"Düzelttim ama değişmedi":** gizli pencerede dene ya da Ctrl+Shift+R.

## 4. Kartla ödeme çalışmıyor

1. Kayıtlar: `/admin/system` › "Hata alan müşteriler", siparişin geçmişi ve `pm2 logs`.
2. Garanti bilgileri doğru mu (para çekmez): `bash scripts/garanti-env.sh --check`.
3. Uzun sürecekse Ayarlar › Ödeme Yöntemleri'nden sağlayıcıyı değiştir ya da kartı kapat; havale açık kalır.
4. **Garanti'de para çekilmiş, sipariş "bekliyor" ya da "iptal":** siparişte **Garanti'ye sor: ödendi mi?** düğmesine bas.
   Banka onaylarsa sipariş kendiliğinden açılır (stok, e-posta, iade için banka referansı). Sistem son 3 saatin
   siparişlerini 15 dakikada bir kendisi de sorar (`src/lib/garanti-reconcile.ts`).
5. **iyzico'da para çekilmiş, sipariş "bekliyor":** önce iyzico panelinde ödemeyi doğrula, sonra siparişte
   **Ödeme alındı** düğmesine bas. Doğrulamadan işlem yapma; ödenmemiş görünen sipariş kendiliğinden iptal olabilir.

## 5. Pazaryeri stoğu ya da siparişi gelmiyor

1. Panel › Stok senkronu ve `/admin/system` › Entegrasyonlar: hatanın metni orada.
2. Dakikalık iş çalışıyor mu:

```bash
crontab -l
curl -s -X POST -H @/root/.yh-cron-header http://localhost:3000/api/cron/marketplace-sync
```

3. `Yetkisiz` dönerse `.env.local` içindeki `CRON_SECRET` ile `/root/.yh-cron-header` farklıdır: `bash scripts/cron-secret-rotate.sh`.
4. `crontab -l` boşsa işleri [MIMARI › Zamanlanmış işler](MIMARI.md#6-zamanlanmış-işler) tablosundan yeniden kur. Satır örneği:

```
* * * * * curl -s -X POST -H @/root/.yh-cron-header http://localhost:3000/api/cron/marketplace-sync >/dev/null 2>&1
```

5. Pazaryeri "yetkisiz" diyorsa anahtar değişmiştir: satıcı panelinden yenisini al, Ayarlar › Entegrasyonlar'a gir.

Sorun uzarsa fazla satışı önlemek için kritik ürünlerin stoğunu pazaryeri panelinden elle düşür.

## 6. E-posta gitmiyor

1. `/admin/email-onay`: ilk kez giden tür onay bekliyor olabilir.
2. Ayarlar: **e-posta kilidi** açık mı? Açıksa yalnız izinli adreslere gider.
3. Panelde `/admin/crm/email-test` sayfasından deneme e-postası gönder; SMTP hatasını yazar.
4. SMTP yanıt vermiyorsa **eski sunucuya** bak (`mail.yerihisset.com`); e-posta orada çalışır.

## 7. Fatura ya da kargo kodu oluşmuyor

- **Paraşüt:** Panel › Paraşüt › bağlantı. Oturum düştüyse "Paraşüt ile bağlan". Resmîleşen fatura geri alınamaz; tekrar kesmeden
  önce Paraşüt'te gerçekten yok mu bak.
- **Kargo:** hata siparişte yazar. Acilse kodu kargo firmasının panelinden al, siparişe elle gir.

## 8. Disk doldu ya da sunucu yavaş

```bash
bash /opt/yerihisset-app/scripts/resource-audit.sh     # hiçbir şeyi değiştirmez
du -xh --max-depth=2 /opt /var | sort -h | tail -20
journalctl --vacuum-size=500M                          # eski sistem günlüğünü siler
```

`/opt/yerihisset-supabase/volumes` ve `/opt/backups` altından elle dosya silme.

## 9. Veri yanlışlıkla silindi

Hemen dur ve [FELAKET-KURTARMA.md](FELAKET-KURTARMA.md) dosyasını aç. Geri yükleme, yedekten sonraki siparişleri siler; birkaç
kayıt için tam geri yükleme yerine yedeği ayrı bir veritabanına açıp yalnız o kayıtları almak daha doğrudur.

## 10. Saldırı ya da sızıntı şüphesi

1. Taramayı çalıştır (salt okunur): `bash scripts/server-audit.sh`.
2. Siteyi kapatman gerekiyorsa `pm2 stop yerihisset` (ziyaretçi bakım sayfası görür). Kayıtları silme.
3. Şüpheli SSH anahtarını `/root/.ssh/authorized_keys` dosyasından çıkar; panel, GitHub ve Contabo şifrelerini değiştir.
4. `CRON_SECRET`, Supabase ve entegrasyon anahtarlarını yenile.
5. Müşteri verisi sızdıysa KVKK bildirimi en geç **72 saat** içinde yapılır.

## Dokunma listesi

| Yapma | Neden |
|---|---|
| `docker compose down -v` | Veritabanını siler |
| `orders`, `products` gibi tablolarda koşulsuz `UPDATE` / `DELETE` | Stok tetikleyicileri pazaryerine de yansıtır |
| Stoğu SQL ile düzeltmek | Panelden düzelt; geçmişe yazılsın |
| `.env.local` ya da yedek dosyasını paylaşmak | Tam yetkili anahtarlar ve müşteri verisi içinde |
| Canlı anahtarlarla yerelde deneme | Gerçek müşteriye e-posta gider |

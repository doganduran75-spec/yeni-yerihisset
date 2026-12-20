-- TRENDYOL YORUMLARI → TASLAK (kullanıcı 2026-12-20: "yorumları ürünler ile beraber gönderiyorum. taslak olarak eklersin, kontrol
-- ederim. bir müşteri yorumda dodura yerine başka birşey yazmış, düzeltmek isterim").
-- Trendyol ekran görüntülerinden birebir; ad Trendyol'daki gibi (maskeli), tarih Trendyol'daki tarih, kaynak = trendyol
-- ("Trendyol müşterisi" etiketi). ONAYSIZ eklenir (is_approved = false) → Panel › Yorumlar'da kontrol edip onayla.
-- Düzeltme: Hülya T. yorumunda "dobura" → "dodura" (kullanıcı isteği; başka değişiklik yok).
-- Yalnız yıldız verilen (yorumsuz) Trendyol değerlendirmeleri alınmadı (puanları görünmüyor).
-- Ek (kullanıcı 2026-12-20: "kahve ekle, mağaza yorumu ekle … beyazı yayınlama"): Koyu Kahve-Natürel ayakkabı 4★ yorumu +
-- TASLAK mağaza yanıtı (panelde değiştirilebilir). Beyaz-Beyaz 2★ yorum (Haziran 2025) bilerek alınmadı.
-- ÖNCE migration 20261231000001_review_store_reply.sql çalışmış olmalı (store_reply kolonu).
-- Tekrar çalıştırmak güvenli: aynı ürün + ad + metin varsa eklemez.
-- Çalıştırma (sunucu): docker exec -i supabase-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 < scripts/trendyol-yorumlari-2026-12-20.sql

WITH src(slug, author, rating, comment, day) AS (VALUES
  ('dodura-barefoot-bot-premium-deri-siyah-siyah', 'Hülya T.', 5,
   'Çok rahat çok şık bir bot tavsiye ederim ilgi ve alakanız içinde ayrıca teşk ederim dodura 🙏🙏', '2026-10-10'),
  ('dodura-barefoot-babet-premium-deri-celik-siyah', 'Anonim', 5,
   'Ayakkabıları beğendim, çok kaliteli malzemeden yapılmış. Rengi çok güzel, deri kalitesi mükemmel. Hafif ve yumuşak, tabanı da olması gerektiği gibi esniyor. Ayakkabıları giydiğinizde turuncu iç taban görünmüyor. Ne yazık ki iade ediyorum; ayak uzunluğum 26 cm, 41 numara fazla büyük geldi ve ayağımdan çıkıyor.', '2026-12-16'),
  ('dodura-barefoot-ayakkabi-premium-deri-koyu-yesil-krep', 'A** S** A**', 5,
   'Orijinal tabanı benim için fazla ince olduğundan farklı bir taban alıp değiştirdim, bunun dışında kesinlikle çok rahat. Ayağımda sinir hasarı var ve normal ayakkabılarda hızlıca ağrılarım olurken bunda olmuyor.', '2026-11-07'),
  ('dodura-barefoot-ayakkabi-premium-deri-siyah-siyah', 'F** Ç**', 5,
   'çok güzel bir ayakkabı, yumuşacık bir derisi var, ben çok beğendim', '2026-01-05'),
  ('dodura-barefoot-babet-premium-deri-koyu-yesil-krep', 'Z** ş**', 5,
   'ayakkabı cok rahat ve hafif .derisi yumuşak .tam numaranizi alabilirsiniz', '2026-08-19'),
  ('dodura-barefoot-ayakkabi-premium-deri-koyu-kahve-naturel', 'A** S** A**', 4,
   'Aynı model yeşil daha önce almıştım, kendi değiştirdiğim daha kalın taban ile çok memnun olduğum için kahverengi almak istedim ancak gelen ayakkabıda renk, görseldekinden çok açık. Koyu değil bayağı açık kahverengi.', '2026-11-18')
), ins AS (
  INSERT INTO public.order_reviews (product_id, author_name, origin, rating_overall, comment, images, created_at, is_approved, source)
  SELECT p.id, s.author, 'trendyol', s.rating, s.comment, '{}', (s.day || ' 12:00:00+03')::timestamptz, false, 'manual'
  FROM src s
  JOIN public.products p ON p.slug = s.slug
  WHERE NOT EXISTS (
    SELECT 1 FROM public.order_reviews r WHERE r.product_id = p.id AND r.author_name = s.author AND r.comment = s.comment
  )
  RETURNING product_id, author_name
)
SELECT (SELECT count(*) FROM ins) AS eklenen,
       (SELECT count(*) FROM src) AS gelen,
       (SELECT string_agg(s.slug, ', ') FROM src s WHERE NOT EXISTS (SELECT 1 FROM public.products p WHERE p.slug = s.slug)) AS bulunamayan_urun;

-- Mağaza yanıtı (taslak; yalnız boşsa yazılır — panelde değiştirdiysen ezilmez)
UPDATE public.order_reviews r
SET store_reply = 'Dodura''yı ikinci kez tercih ettiğiniz için çok teşekkür ederiz; yeşil modelden memnun kalmanıza da çok sevindik. Renkle ilgili geri bildiriminiz bizim için değerli: fotoğraflardaki tonun gerçek renge daha yakın görünmesi için çalışıyoruz. Bir sorunuz olursa bize her zaman yazabilirsiniz.',
    store_reply_at = now()
FROM public.products p
WHERE p.id = r.product_id AND p.slug = 'dodura-barefoot-ayakkabi-premium-deri-koyu-kahve-naturel'
  AND r.author_name = 'A** S** A**' AND r.origin = 'trendyol' AND r.store_reply IS NULL;

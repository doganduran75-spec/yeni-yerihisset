-- GOOGLE GÖRSELİ (kullanıcı 2026-12-20, 2026 Analytics analizi: "Babet Koyu Yeşil-Krep GA'da en çok bakılan ürün ama
-- Merchant'ta tıklama oranı çok düşük → Google görselini değiştir"). Ürünün Google Alışveriş / Meta kataloğunda ana görsel
-- olarak gidecek resmi (images içinden biri). Boşsa ilk resim (kapak) gider; sitedeki sıra değişmez.
ALTER TABLE public.products ADD COLUMN IF NOT EXISTS google_image text;

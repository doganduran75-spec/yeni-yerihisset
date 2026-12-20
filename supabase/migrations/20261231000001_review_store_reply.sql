-- MAĞAZA YANITI (kullanıcı 2026-12-20: "kahve ekle, mağaza yorumu ekle"). Yorumun altında markanın kısa cevabı: olumsuz /
-- eleştirel yoruma sakin, çözüm odaklı yanıt güven verir. Panel › Yorumlar'da yazılır (yalnız yönetici); yerihisset ürün sayfası
-- ve dodura.com'da yorumun altında "YeriHisset yanıtı" olarak görünür. Onaylı yorumla birlikte herkese açık okunur.
-- Üye yanıt yazamaz: kendi yorumunu eklerken store_reply boş olmak zorunda (ekleme kuralı aşağıda yenilenir; üyede güncelleme yok).
-- Tekrar çalıştırmak güvenli.

ALTER TABLE public.order_reviews ADD COLUMN IF NOT EXISTS store_reply text;
ALTER TABLE public.order_reviews ADD COLUMN IF NOT EXISTS store_reply_at timestamptz;

DO $$ BEGIN
  ALTER TABLE public.order_reviews ADD CONSTRAINT order_reviews_store_reply_len CHECK (store_reply IS NULL OR length(store_reply) <= 1500);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Üyenin kendi siparişine yorum ekleme kuralı (MIG 20261196 ile aynı) + mağaza yanıtı boş
DROP POLICY IF EXISTS "user_insert_own_review" ON public.order_reviews;
CREATE POLICY "user_insert_own_review" ON public.order_reviews
  FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = user_id
    AND is_approved = false
    AND admin_note IS NULL
    AND author_name IS NULL
    AND origin IS NULL
    AND store_reply IS NULL
    AND store_reply_at IS NULL
    AND EXISTS (SELECT 1 FROM public.orders o WHERE o.id = order_id AND o.user_id = auth.uid())
    AND coalesce(cardinality(images), 0) <= 5
    AND NOT EXISTS (
      SELECT 1 FROM unnest(coalesce(images, '{}'::text[])) AS u(url)
      WHERE position(('/storage/v1/object/public/product-images/reviews/' || auth.uid()::text || '/') IN u.url) = 0
    )
  );

NOTIFY pgrst, 'reload schema';

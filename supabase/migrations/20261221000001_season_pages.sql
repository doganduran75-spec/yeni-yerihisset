-- ============================================================
-- SEZON SAYFASI (kullanıcı 2026-12-06): reklamlar mevsime uygun ürün grubuna gitsin — kışın bot + ayakkabı (babet yok),
-- yazın babet + ayakkabı (bot yok). Tek adres: /sezon → panelde (Ayarlar › Kategoriler › Sezon sayfası) hangi sezon açıksa
-- o sezonun kategorileri. Sezon değişince reklam adresi değişmez.
--   * Herkes okur (sayfa), yalnız yönetici değiştirir.
--   * Aynı anda tek sezon açık (kısmi tekil dizin).
-- İkinci kez çalıştırılırsa var olan satırlara dokunmaz.
-- ============================================================
CREATE TABLE IF NOT EXISTS public.season_pages (
  key          text PRIMARY KEY CHECK (key ~ '^[a-z0-9-]{2,30}$'),
  name         text NOT NULL,                    -- panelde görünen ad (Kış, Yaz…)
  title        text NOT NULL,                    -- sayfa başlığı (H1 + Google başlığı)
  intro        text NOT NULL DEFAULT '',         -- başlık altı kısa yazı
  category_ids uuid[] NOT NULL DEFAULT '{}',     -- gösterilecek kategoriler
  is_active    boolean NOT NULL DEFAULT false,   -- /sezon'da gösterilen
  sort_order   int NOT NULL DEFAULT 0,
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS season_pages_one_active ON public.season_pages ((true)) WHERE is_active;

ALTER TABLE public.season_pages ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS season_pages_read ON public.season_pages;
CREATE POLICY season_pages_read ON public.season_pages FOR SELECT USING (true);
DROP POLICY IF EXISTS season_pages_admin ON public.season_pages;
CREATE POLICY season_pages_admin ON public.season_pages FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());
GRANT SELECT ON public.season_pages TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.season_pages TO authenticated;
GRANT ALL ON public.season_pages TO service_role;

-- Başlangıç: Kış açık (bot + ayakkabı), İlkbahar / Sonbahar (ayakkabı + bot + babet), Yaz (babet + ayakkabı)
INSERT INTO public.season_pages (key, name, title, intro, category_ids, is_active, sort_order)
SELECT 'kis', 'Kış', 'Kışlık Barefoot Bot ve Ayakkabı',
  'Soğuk günler için kapalı barefoot modeller: dana derisi botlar ve ayakkabılar. Geniş burun, sıfır topuk farkı, esnek taban. Önce numaranı seç, stoktakileri gör; 14 gün evde dene.',
  coalesce((SELECT array_agg(id ORDER BY sort_order NULLS LAST) FROM public.categories WHERE slug IN ('bot', 'ayakkabi')), '{}'),
  true, 1
WHERE NOT EXISTS (SELECT 1 FROM public.season_pages WHERE key = 'kis');

INSERT INTO public.season_pages (key, name, title, intro, category_ids, is_active, sort_order)
SELECT 'ara-sezon', 'İlkbahar / Sonbahar', 'Mevsimlik Barefoot Ayakkabı, Bot ve Babet',
  'Geçiş mevsimi için barefoot ayakkabı, bot ve babetler. Geniş burun, sıfır topuk farkı, esnek taban. Önce numaranı seç, stoktakileri gör; 14 gün evde dene.',
  coalesce((SELECT array_agg(id ORDER BY sort_order NULLS LAST) FROM public.categories WHERE slug IN ('ayakkabi', 'bot', 'babet')), '{}'),
  false, 2
WHERE NOT EXISTS (SELECT 1 FROM public.season_pages WHERE key = 'ara-sezon');

INSERT INTO public.season_pages (key, name, title, intro, category_ids, is_active, sort_order)
SELECT 'yaz', 'Yaz', 'Yazlık Barefoot Babet ve Ayakkabı',
  'Sıcak günler için hafif barefoot babetler ve ayakkabılar. Geniş burun, sıfır topuk farkı, esnek taban. Önce numaranı seç, stoktakileri gör; 14 gün evde dene.',
  coalesce((SELECT array_agg(id ORDER BY sort_order NULLS LAST) FROM public.categories WHERE slug IN ('babet', 'ayakkabi')), '{}'),
  false, 3
WHERE NOT EXISTS (SELECT 1 FROM public.season_pages WHERE key = 'yaz');

DO $$
DECLARE n int;
BEGIN
  SELECT cardinality(category_ids) INTO n FROM public.season_pages WHERE key = 'kis';
  IF n IS DISTINCT FROM 2 THEN
    RAISE WARNING 'Kış sezonunda % kategori var (bot + ayakkabı bekleniyordu) — Ayarlar › Kategoriler › Sezon sayfasından düzelt', n;
  ELSE
    RAISE NOTICE 'Tamam: sezon sayfası kuruldu, Kış açık (bot + ayakkabı)';
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';

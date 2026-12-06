-- ============================================================
-- SEZON SAYFASI YETKİ DÜZELTMESİ (regresyon 52, 2026-12-06): yeni tabloya veritabanının varsayılan ayarı girişsiz
-- ziyaretçiye (anon) de yazma yetkisi vermiş. Satır kuralı (yalnız yönetici) zaten engelliyordu; yetki de kaldırılır.
-- Ziyaretçi yalnız okur; yönetici panelden değiştirir (authenticated + is_admin kuralı). Tekrar çalıştırılabilir.
-- ============================================================
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.season_pages FROM anon;
REVOKE TRUNCATE, REFERENCES, TRIGGER ON public.season_pages FROM authenticated;
GRANT SELECT ON public.season_pages TO anon, authenticated;

DO $$
BEGIN
  IF has_table_privilege('anon', 'public.season_pages', 'UPDATE') THEN RAISE EXCEPTION 'anon hâlâ yazabiliyor'; END IF;
  RAISE NOTICE 'Tamam: ziyaretçi sezon tablosunu yalnız okuyabilir (açık sezon: %)', (SELECT string_agg(name, ', ') FROM public.season_pages WHERE is_active);
END $$;

NOTIFY pgrst, 'reload schema';

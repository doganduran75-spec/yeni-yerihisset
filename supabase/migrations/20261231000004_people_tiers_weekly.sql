-- PANO › KİŞİLER HAFTALIK (kullanıcı 2026-12-23: "solda roller, ilk sütunda toplam, sonra 6 sütun haftalık yeni katılan kişi
-- sayıları … böylece trendi görelim"). people_tiers'a weeks eklendi: gruba o hafta katılanlar, son 6 hafta, eskiden yeniye.
-- "Katıldı" tarihi "son 30 gün" ile aynı: Meraklı = ilk ödenmiş sipariş, Guru / Tutkun / Ortak = rol tarihi, Üye / Kişi = kayıt.
-- Dönüş kolonu değiştiği için DROP + CREATE (tek işlemde).
BEGIN;
DROP FUNCTION IF EXISTS public.people_tiers();
CREATE FUNCTION public.people_tiers()
RETURNS TABLE (tier text, total int, new30 int, weeks int[])
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, auth AS $$
  WITH r AS (
    SELECT ur.user_id, ro.slug, ur.assigned_at FROM user_roles ur JOIN roles ro ON ro.id = ur.role_id
  ), firstbuy AS (
    SELECT o.user_id, min(o.created_at) AS at FROM orders o
     WHERE o.user_id IS NOT NULL AND o.status <> 'cancelled' AND o.payment_status IN ('paid', 'partial_refund')
     GROUP BY o.user_id
  ), p AS (
    SELECT pr.id, pr.created_at, public.profile_tier(pr.id) AS tier, fb.at AS first_buy
    FROM profiles pr
    LEFT JOIN firstbuy fb ON fb.user_id = pr.id
    WHERE pr.deleted_at IS NULL
  ), people AS (
    SELECT p.tier,
      CASE p.tier
        WHEN 'musteri' THEN coalesce(p.first_buy, (SELECT max(r.assigned_at) FROM r WHERE r.user_id = p.id AND r.slug = 'musteri'))
        WHEN 'guru' THEN (SELECT max(r.assigned_at) FROM r WHERE r.user_id = p.id AND r.slug = 'guru')
        WHEN 'mudavim' THEN (SELECT max(r.assigned_at) FROM r WHERE r.user_id = p.id AND r.slug = 'mudavim')
        WHEN 'affiliate' THEN coalesce((SELECT max(r.assigned_at) FROM r WHERE r.user_id = p.id AND r.slug = 'affiliate'), p.created_at)
        ELSE p.created_at
      END AS since
    FROM p
    UNION ALL
    -- Hesaba bağlanmamış kişi kayıtları (Instagram / telefon / e-posta ile stok bildirimi vb.) — Üyeler › Kişiler sekmesi
    SELECT 'kisi', c.created_at FROM contacts c WHERE c.linked_user_id IS NULL
  ), wk AS (
    -- Son 6 hafta, eskiden yeniye (6. = bu hafta); Pazartesi 00:00 Türkiye saati
    SELECT n, (m + (n - 6) * interval '7 days') AT TIME ZONE 'Europe/Istanbul' AS a,
              (m + (n - 5) * interval '7 days') AT TIME ZONE 'Europe/Istanbul' AS b
      FROM generate_series(1, 6) n, (SELECT date_trunc('week', now() AT TIME ZONE 'Europe/Istanbul') AS m) z
  )
  SELECT t.tier, coalesce(count(pe.tier), 0)::int, coalesce(count(pe.tier) FILTER (WHERE pe.since >= now() - interval '30 days'), 0)::int,
         ARRAY(SELECT count(*) FILTER (WHERE x.tier = t.tier AND x.since >= w.a AND x.since < w.b)::int
                 FROM wk w LEFT JOIN people x ON true GROUP BY w.n ORDER BY w.n)
    FROM (VALUES ('yonetici', 1), ('guru', 2), ('affiliate', 3), ('mudavim', 4), ('musteri', 5), ('uye', 6), ('kisi', 7)) AS t(tier, ord)
    LEFT JOIN people pe ON pe.tier = t.tier
   GROUP BY t.tier, t.ord ORDER BY t.ord
$$;
REVOKE ALL ON FUNCTION public.people_tiers() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.people_tiers() TO service_role;
COMMIT;

-- Kontrol
SELECT * FROM public.people_tiers();

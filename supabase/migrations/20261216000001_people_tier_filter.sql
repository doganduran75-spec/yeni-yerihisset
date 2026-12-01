-- PANO GRUPLARI = ÜYELER LİSTESİ (kullanıcı 2026-12-01: "panodaki rakamlar ile üyeler sayfası denk gelmedi"). Pano "Kişiler"
-- kartı herkesi TEK gruba koyar (en üstteki geçerli: Yönetici › Guru › Satış Ortağı › Tutkun › Meraklı › Üye › Kişi); Üyeler
-- sayfasındaki "Rol" süzgeci ise rolü OLAN herkesi getiriyordu (Tutkun'da Meraklı rolü de var) → sayılar tutmuyordu.
--   • profile_tier(id): grup kuralı tek yerde (people_tiers ile birebir aynı mantık; ikisi de bunu kullanır).
--   • people_tiers: aynı sonuç, kural profile_tier'dan.
--   • admin_search_members: p_tier ile panodaki grubu süzer (Üyeler › "Grup" süzgeci, panodaki satıra tıklayınca açılır).

CREATE OR REPLACE FUNCTION public.profile_tier(p_id uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, auth AS $$
  SELECT CASE
    WHEN pr.role = 'admin' OR EXISTS (SELECT 1 FROM user_roles ur JOIN roles ro ON ro.id = ur.role_id
                                       WHERE ur.user_id = pr.id AND ro.slug IN ('yonetici', 'admin')) THEN 'yonetici'
    WHEN EXISTS (SELECT 1 FROM user_roles ur JOIN roles ro ON ro.id = ur.role_id WHERE ur.user_id = pr.id AND ro.slug = 'guru') THEN 'guru'
    WHEN EXISTS (SELECT 1 FROM affiliate_profiles ap WHERE ap.user_id = pr.id AND ap.status = 'active')
      OR EXISTS (SELECT 1 FROM user_roles ur JOIN roles ro ON ro.id = ur.role_id WHERE ur.user_id = pr.id AND ro.slug = 'affiliate') THEN 'affiliate'
    WHEN EXISTS (SELECT 1 FROM user_roles ur JOIN roles ro ON ro.id = ur.role_id WHERE ur.user_id = pr.id AND ro.slug = 'mudavim') THEN 'mudavim'
    WHEN EXISTS (SELECT 1 FROM orders o WHERE o.user_id = pr.id AND o.status <> 'cancelled' AND o.payment_status IN ('paid', 'partial_refund'))
      OR EXISTS (SELECT 1 FROM user_roles ur JOIN roles ro ON ro.id = ur.role_id WHERE ur.user_id = pr.id AND ro.slug = 'musteri') THEN 'musteri'
    WHEN coalesce(u.encrypted_password, '') <> '' AND coalesce(pr.email_verified, false) THEN 'uye'
    ELSE 'kisi'
  END
  FROM public.profiles pr
  LEFT JOIN auth.users u ON u.id = pr.id
  WHERE pr.id = p_id
$$;
REVOKE ALL ON FUNCTION public.profile_tier(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.profile_tier(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.people_tiers()
RETURNS TABLE (tier text, total int, new30 int)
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
  )
  SELECT t.tier, coalesce(count(pe.tier), 0)::int, coalesce(count(pe.tier) FILTER (WHERE pe.since >= now() - interval '30 days'), 0)::int
    FROM (VALUES ('yonetici', 1), ('guru', 2), ('affiliate', 3), ('mudavim', 4), ('musteri', 5), ('uye', 6), ('kisi', 7)) AS t(tier, ord)
    LEFT JOIN people pe ON pe.tier = t.tier
   GROUP BY t.tier, t.ord ORDER BY t.ord
$$;
REVOKE ALL ON FUNCTION public.people_tiers() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.people_tiers() TO service_role;

DROP FUNCTION IF EXISTS public.admin_search_members(text, uuid, uuid, text, int, int, text, text);
CREATE OR REPLACE FUNCTION public.admin_search_members(
  p_q text DEFAULT NULL,
  p_role uuid DEFAULT NULL,
  p_tag uuid DEFAULT NULL,
  p_source text DEFAULT NULL,
  p_limit int DEFAULT 50,
  p_offset int DEFAULT 0,
  p_state text DEFAULT NULL,    -- guest | unverified | member
  p_orders text DEFAULT NULL,   -- none | some
  p_tier text DEFAULT NULL      -- panodaki grup: yonetici | guru | affiliate | mudavim | musteri | uye | kisi
) RETURNS TABLE (
  id uuid, email text, first_name text, last_name text, phone text, city text,
  created_at timestamptz, email_verified boolean, last_active_at timestamptz,
  import_source text, order_count bigint, total bigint, account_state text
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  words text[] := ARRAY(SELECT w FROM regexp_split_to_table(lower(trim(coalesce(p_q, ''))), '\s+') w WHERE w <> '');
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'Yetkisiz'; END IF;
  RETURN QUERY
  WITH base AS (
    SELECT p.*, public.member_account_state(p.id) AS st,
           (SELECT count(*) FROM public.orders o WHERE o.user_id = p.id) AS oc
    FROM public.profiles p
    WHERE (p_role IS NULL OR EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = p.id AND ur.role_id = p_role))
      AND (p_tier IS NULL OR (p.deleted_at IS NULL AND public.profile_tier(p.id) = p_tier))
      AND (p_tag IS NULL OR EXISTS (SELECT 1 FROM public.user_tags ut WHERE ut.user_id = p.id AND ut.tag_option_id = p_tag))
      AND (p_source IS NULL
           OR (p_source = 'legacy' AND p.import_source IS NOT NULL)
           OR (p_source = 'new' AND p.import_source IS NULL)
           OR p.import_source = p_source)
      AND NOT EXISTS (
        SELECT 1 FROM unnest(words) w
        WHERE position(w IN lower(coalesce(p.first_name, '') || ' ' || coalesce(p.last_name, '') || ' ' ||
                                  coalesce(p.email, '') || ' ' || coalesce(p.phone, ''))) = 0
      )
  )
  SELECT b.id, b.email, b.first_name, b.last_name, b.phone, b.city,
         b.created_at, b.email_verified, b.last_active_at, b.import_source,
         b.oc AS order_count, count(*) OVER () AS total, b.st AS account_state
  FROM base b
  WHERE (p_state IS NULL OR b.st = p_state)
    AND (p_orders IS NULL OR (p_orders = 'none' AND b.oc = 0) OR (p_orders = 'some' AND b.oc > 0))
  ORDER BY b.created_at DESC
  LIMIT least(greatest(coalesce(p_limit, 50), 1), 200)
  OFFSET greatest(coalesce(p_offset, 0), 0);
END $$;
REVOKE ALL ON FUNCTION public.admin_search_members(text, uuid, uuid, text, int, int, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_search_members(text, uuid, uuid, text, int, int, text, text, text) TO authenticated;

-- Kontrol: panodaki her grup = listedeki süzgeç (kişi kayıtları hariç)
SELECT t.tier, t.total AS pano,
       (SELECT count(*) FROM public.profiles p WHERE p.deleted_at IS NULL AND public.profile_tier(p.id) = t.tier)
       + CASE WHEN t.tier = 'kisi' THEN (SELECT count(*) FROM public.contacts c WHERE c.linked_user_id IS NULL) ELSE 0 END AS liste
FROM public.people_tiers() t;

-- İLGİ ETİKETLERİ HER SİPARİŞTEN (kullanıcı 2026-12-01: "ülkiye kurban sipariş vermiş, sonra iptal edilmiş ama etiketleri yok,
-- siparişi iptal edilmiş dahi olsa etiketleri olması gerekiyordu"). Kategori / Marka / Numara etiketleri artık ödenmemiş ya da
-- iptal edilmiş siparişten de gelir (ilgiyi gösterir, kampanyada işe yarar). Seviyeler (Barefoot Meraklısı / Tutkunu / Gurusu)
-- DEĞİŞMEDİ: yine yalnız ödenmiş, iptal edilmemiş siparişten. Etiketler eskisi gibi geri alınmaz.
--   • refresh_member_interest_tags(user_ids): yalnız etiket kısmı (seviye rolü dokunmaz) — geçmiş için bir kez çalışır.
--   • refresh_member_auto_tags: seviyeler (20261177 ile aynı) + refresh_member_interest_tags.
--   • order_items eklenince (sipariş kalemleri siparişten SONRA yazılır) sahibin etiketleri tazelenir; sipariş başka hesaba
--     bağlanınca (misafir → üye) da.

CREATE OR REPLACE FUNCTION public.refresh_member_interest_tags(p_user_ids uuid[] DEFAULT NULL)
RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_size_group text;
  n_tags int := 0;
BEGIN
  SELECT name INTO v_size_group FROM public.variant_groups WHERE lower(name) LIKE 'numara%' ORDER BY length(name) LIMIT 1;
  v_size_group := coalesce(v_size_group, 'Numara');

  DROP TABLE IF EXISTS _auto_tag_e;
  CREATE TEMP TABLE _auto_tag_e ON COMMIT DROP AS
  WITH it AS (
    -- HER sipariş (ödeme / iptal durumuna bakılmaz)
    SELECT o.user_id, oi.product_id, oi.variant_id, oi.title, oi.size_label
    FROM public.order_items oi
    JOIN public.orders o ON o.id = oi.order_id
    WHERE o.user_id IS NOT NULL
      AND (p_user_ids IS NULL OR o.user_id = ANY (p_user_ids))
      AND EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = o.user_id)
  )
  SELECT DISTINCT user_id, g, v FROM (
    SELECT it.user_id, 'Kategori'::text AS g, c.name AS v
      FROM it JOIN public.products pr ON pr.id = it.product_id JOIN public.categories c ON c.id = pr.category_id
    UNION ALL
    SELECT it.user_id, 'Marka', b.name
      FROM it JOIN public.products pr ON pr.id = it.product_id JOIN public.brands b ON b.id = pr.brand_id
    UNION ALL
    SELECT it.user_id, 'Marka', b.name
      FROM it JOIN public.brands b
        ON it.product_id IS NULL AND length(b.name) >= 3
       AND lower(coalesce(it.title, '')) LIKE lower(b.name) || ' %'
    UNION ALL
    SELECT it.user_id, vg.name, vo.value
      FROM it JOIN public.product_variants pv ON pv.id = it.variant_id
              JOIN public.variant_options vo ON vo.id = pv.variant_option_id
              JOIN public.variant_groups vg ON vg.id = vo.group_id
    UNION ALL
    SELECT it.user_id, v_size_group, trim(it.size_label)
      FROM it WHERE it.variant_id IS NULL AND coalesce(trim(it.size_label), '') <> ''
  ) x
  WHERE coalesce(trim(v), '') <> '';

  INSERT INTO public.member_tag_groups (name)
  SELECT DISTINCT g FROM _auto_tag_e ON CONFLICT (name) DO NOTHING;

  INSERT INTO public.member_tag_options (group_id, value)
  SELECT DISTINCT mg.id, e.v FROM _auto_tag_e e JOIN public.member_tag_groups mg ON mg.name = e.g
  ON CONFLICT (group_id, value) DO NOTHING;

  INSERT INTO public.user_tags (user_id, tag_option_id)
  SELECT DISTINCT e.user_id, mo.id
  FROM _auto_tag_e e
  JOIN public.member_tag_groups mg ON mg.name = e.g
  JOIN public.member_tag_options mo ON mo.group_id = mg.id AND mo.value = e.v
  ON CONFLICT (user_id, tag_option_id) DO NOTHING;
  GET DIAGNOSTICS n_tags = ROW_COUNT;

  DROP TABLE IF EXISTS _auto_tag_e;
  RETURN n_tags;
END $$;
REVOKE ALL ON FUNCTION public.refresh_member_interest_tags(uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.refresh_member_interest_tags(uuid[]) TO service_role;

CREATE OR REPLACE FUNCTION public.refresh_member_auto_tags(p_user_ids uuid[] DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_role uuid;
  n_roles int := 0;
  n_tags int := 0;
  v_mud uuid;
  v_min int;
  n_mud int := 0;
  v_guru uuid;
  n_guru int := 0;
BEGIN
  SELECT id INTO v_role FROM public.roles WHERE slug = 'musteri' LIMIT 1;
  SELECT id INTO v_mud FROM public.roles WHERE slug = 'mudavim' LIMIT 1;
  SELECT id INTO v_guru FROM public.roles WHERE slug = 'guru' LIMIT 1;
  SELECT coalesce((SELECT mudavim_min_orders FROM public.settings LIMIT 1), 2) INTO v_min;

  -- 1) Barefoot Meraklısı (slug musteri): ödenmiş, iptal edilmemiş sipariş
  IF v_role IS NOT NULL THEN
    INSERT INTO public.user_roles (user_id, role_id)
    SELECT DISTINCT o.user_id, v_role
    FROM public.orders o
    WHERE o.user_id IS NOT NULL AND o.payment_status IN ('paid', 'partial_refund') AND o.status <> 'cancelled'
      AND (p_user_ids IS NULL OR o.user_id = ANY (p_user_ids))
      AND EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = o.user_id)
    ON CONFLICT (user_id, role_id) DO NOTHING;
    GET DIAGNOSTICS n_roles = ROW_COUNT;
  END IF;

  -- 1b) Barefoot Tutkunu (slug mudavim): en az N ödenmiş, iptal edilmemiş sipariş
  IF v_mud IS NOT NULL AND v_min >= 2 THEN
    INSERT INTO public.user_roles (user_id, role_id)
    SELECT o.user_id, v_mud
    FROM public.orders o
    WHERE o.user_id IS NOT NULL AND o.payment_status IN ('paid', 'partial_refund') AND o.status <> 'cancelled'
      AND (p_user_ids IS NULL OR o.user_id = ANY (p_user_ids))
      AND EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = o.user_id)
    GROUP BY o.user_id
    HAVING count(*) >= v_min
    ON CONFLICT (user_id, role_id) DO NOTHING;
    GET DIAGNOSTICS n_mud = ROW_COUNT;
  END IF;

  -- 1c) Barefoot Gurusu: kendi ödenmiş siparişi + iş ortağı olarak en az 1 ödenmiş satış (kendi siparişi değil)
  IF v_guru IS NOT NULL THEN
    INSERT INTO public.user_roles (user_id, role_id)
    SELECT DISTINCT ap.user_id, v_guru
    FROM public.affiliate_profiles ap
    WHERE ap.user_id IS NOT NULL
      AND (p_user_ids IS NULL OR ap.user_id = ANY (p_user_ids))
      AND EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = ap.user_id)
      AND EXISTS (SELECT 1 FROM public.orders o WHERE o.user_id = ap.user_id
                   AND o.payment_status IN ('paid', 'partial_refund') AND o.status <> 'cancelled')
      AND EXISTS (SELECT 1 FROM public.orders s WHERE s.affiliate_id = ap.id
                   AND s.user_id IS DISTINCT FROM ap.user_id
                   AND s.payment_status IN ('paid', 'partial_refund') AND s.status <> 'cancelled')
    ON CONFLICT (user_id, role_id) DO NOTHING;
    GET DIAGNOSTICS n_guru = ROW_COUNT;
  END IF;

  -- 2) İlgi etiketleri (her siparişten)
  n_tags := public.refresh_member_interest_tags(p_user_ids);

  RETURN jsonb_build_object('roles_added', n_roles, 'mudavim_added', n_mud, 'guru_added', n_guru, 'tags_added', n_tags);
END $$;
REVOKE ALL ON FUNCTION public.refresh_member_auto_tags(uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.refresh_member_auto_tags(uuid[]) TO service_role;

-- Sipariş kalemleri yazılınca (sipariş oluşturma / pazaryeri dışı) sahibinin ilgi etiketleri — deyim başına bir kez
CREATE OR REPLACE FUNCTION public.trg_order_items_interest_tags()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_users uuid[];
BEGIN
  SELECT array_agg(DISTINCT o.user_id) INTO v_users
  FROM new_items ni JOIN public.orders o ON o.id = ni.order_id
  WHERE o.user_id IS NOT NULL;
  IF v_users IS NOT NULL THEN PERFORM public.refresh_member_interest_tags(v_users); END IF;
  RETURN NULL;
END $$;
REVOKE EXECUTE ON FUNCTION public.trg_order_items_interest_tags() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_order_items_interest_tags ON public.order_items;
CREATE TRIGGER trg_order_items_interest_tags
  AFTER INSERT ON public.order_items
  REFERENCING NEW TABLE AS new_items
  FOR EACH STATEMENT EXECUTE FUNCTION public.trg_order_items_interest_tags();

-- Sipariş tetikleyicisi: seviyeler eskisi gibi (ödenince); ek olarak sipariş başka hesaba bağlanınca (misafir → üye) ilgi etiketleri
CREATE OR REPLACE FUNCTION public.trg_orders_member_auto_tags()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_aff uuid;
BEGIN
  IF NEW.payment_status IN ('paid', 'partial_refund') AND NEW.status <> 'cancelled'
     AND (TG_OP = 'INSERT'
          OR OLD.payment_status IS DISTINCT FROM NEW.payment_status
          OR OLD.status IS DISTINCT FROM NEW.status
          OR OLD.user_id IS DISTINCT FROM NEW.user_id
          OR OLD.affiliate_id IS DISTINCT FROM NEW.affiliate_id) THEN
    IF NEW.user_id IS NOT NULL THEN PERFORM public.refresh_member_auto_tags(ARRAY[NEW.user_id]); END IF;
    IF NEW.affiliate_id IS NOT NULL THEN
      SELECT user_id INTO v_aff FROM public.affiliate_profiles WHERE id = NEW.affiliate_id;
      IF v_aff IS NOT NULL AND v_aff IS DISTINCT FROM NEW.user_id THEN PERFORM public.refresh_member_auto_tags(ARRAY[v_aff]); END IF;
    END IF;
  ELSIF TG_OP = 'UPDATE' AND NEW.user_id IS NOT NULL AND OLD.user_id IS DISTINCT FROM NEW.user_id THEN
    PERFORM public.refresh_member_interest_tags(ARRAY[NEW.user_id]);
  END IF;
  RETURN NULL;
END $$;

-- Geçmiş: ödenmemiş / iptal edilmiş siparişlerin ilgi etiketleri (seviye rollerine dokunmaz)
SELECT public.refresh_member_interest_tags(NULL) AS eklenen_etiket;

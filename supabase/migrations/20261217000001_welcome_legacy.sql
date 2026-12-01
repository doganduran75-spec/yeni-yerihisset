-- HOŞ GELDİN — ESKİ SİTE MÜŞTERİLERİ (kullanıcı 2026-12-01): eski siteden aktarılan ve ödenmiş siparişi olan müşterilere
-- "sitemiz yenilendi, hesabın hazır" e-postası + hesaba %10 Dodura kuponu (30 gün). Kampanya izni olmayana e-postada indirim
-- geçmez (bilgilendirme); kupon hesapta bekler. Gönderim 10'ar kişi (CRM › Kampanyalar › Hoş geldin kartı).
-- Kitle: crm_welcome_audience(kaynak) — yalnız sunucu (service_role) çağırır.

CREATE OR REPLACE FUNCTION public.crm_welcome_audience(p_source text)
RETURNS TABLE (user_id uuid, email text, first_name text, last_name text, consent boolean, has_password boolean,
               order_count int, last_order_at timestamptz, last_mailed_at timestamptz, welcomed_at timestamptz, coupon_used boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, auth AS $$
  WITH buys AS (
    SELECT o.user_id, count(*)::int AS n, max(o.created_at) AS last_at
      FROM orders o
     WHERE o.user_id IS NOT NULL AND o.status <> 'cancelled' AND o.payment_status IN ('paid', 'partial_refund')
     GROUP BY o.user_id
  ), mails AS (
    -- Son kampanya / hoş geldin e-postası (işlemsel e-postalar sayılmaz) — "son 3 günde e-posta alanı seçme"
    SELECT lower(q.recipient_email) AS em, max(q.sent_at) AS last_at,
           max(coalesce(q.sent_at, q.created_at)) FILTER (WHERE q.kind = 'welcome_legacy') AS welcomed
      FROM email_queue q
     WHERE q.status IN ('sent', 'pending', 'processing') AND coalesce(q.kind, 'campaign') IN ('campaign', 'welcome_legacy')
     GROUP BY lower(q.recipient_email)
  )
  SELECT pr.id, pr.email, pr.first_name, pr.last_name, coalesce(pr.marketing_consent, false),
         coalesce(u.encrypted_password, '') <> '',
         b.n, b.last_at, m.last_at, m.welcomed,
         EXISTS (SELECT 1 FROM user_coupons uc JOIN coupons c ON c.id = uc.coupon_id
                  WHERE uc.user_id = pr.id AND c.campaign_slug LIKE 'hosgeldin-%' AND uc.use_count > 0)
    FROM profiles pr
    JOIN buys b ON b.user_id = pr.id
    LEFT JOIN auth.users u ON u.id = pr.id
    LEFT JOIN mails m ON m.em = lower(pr.email)
   WHERE pr.deleted_at IS NULL AND pr.email IS NOT NULL AND pr.email <> ''
     AND pr.import_source = p_source
   ORDER BY b.last_at DESC
$$;
REVOKE ALL ON FUNCTION public.crm_welcome_audience(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.crm_welcome_audience(text) TO service_role;

-- Kontrol: kaynak başına kitle
SELECT 'woo_yerihisset' AS kaynak, count(*) AS kisi, count(*) FILTER (WHERE NOT has_password) AS sifresiz, count(*) FILTER (WHERE consent) AS izinli
  FROM public.crm_welcome_audience('woo_yerihisset')
UNION ALL
SELECT 'woo_attipas', count(*), count(*) FILTER (WHERE NOT has_password), count(*) FILTER (WHERE consent)
  FROM public.crm_welcome_audience('woo_attipas');

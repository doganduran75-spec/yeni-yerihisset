-- ONAYLANMAMIŞ BÜLTEN KAYITLARI TEMİZLİĞİ (kullanıcı 2026-11-29 "YAP"): bülten formundan gelip 90 gün içinde onay
-- bağlantısına basmayan adresler silinir — kampanya zaten gönderilemiyor, bot adresleri birikmesin, KVKK (kullanılmayan
-- veriyi süresiz tutmama). Hatırlatma e-postası YOK. Günlük bakım işi çağırır (/api/cron/analytics-maintenance).
-- DOKUNULMAZ: üye / sipariş vermiş (aynı e-postayla profil var; misafir siparişler de profil açar), üyeye bağlanmış,
-- yöneticinin elle açtığı ya da bilgi eklediği (ad, telefon, Instagram, not, durum), onay vermiş / abonelikten çıkmış,
-- stok talebi bırakmış kayıtlar.
CREATE OR REPLACE FUNCTION public.prune_unconfirmed_newsletter(p_days int DEFAULT 90)
RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_n int;
BEGIN
  WITH del AS (
    DELETE FROM public.contacts c
     WHERE c.source_channel = 'newsletter'
       AND c.marketing_consent = false
       AND c.marketing_consent_at IS NULL
       AND c.marketing_opt_out_at IS NULL
       AND c.status = 'lead'
       AND c.created_at < now() - make_interval(days => greatest(p_days, 30))
       AND c.linked_user_id IS NULL
       AND c.created_by IS NULL
       AND coalesce(btrim(c.full_name), '') = '' AND coalesce(btrim(c.phone), '') = ''
       AND coalesce(btrim(c.instagram_handle), '') = '' AND coalesce(btrim(c.note), '') = ''
       AND NOT EXISTS (SELECT 1 FROM public.profiles p WHERE lower(p.email) = lower(c.email))
       AND NOT EXISTS (SELECT 1 FROM public.stock_notifications sn WHERE sn.contact_id = c.id)
    RETURNING 1)
  SELECT count(*) INTO v_n FROM del;
  RETURN v_n;
END $$;
REVOKE ALL ON FUNCTION public.prune_unconfirmed_newsletter(int) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.prune_unconfirmed_newsletter(int) TO service_role;

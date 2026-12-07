-- ============================================================
-- E-POSTA TEKRAR GÖNDER BEKLEMESİ (kullanıcı 2026-12-07): müşteri "Şifremi unuttum"a 2 dk içinde 3 kez bastı — her
-- yeni istek önceki e-postadaki bağlantıyı geçersiz kılıyor (yalnız sonuncusu çalışır), müşteri karışıyor.
-- Aynı adrese aynı türden e-posta 60 sn içinde ikinci kez gitmez (şifre sıfırlama, e-posta onayı, misafir "şifreni
-- belirle"). Sayaç veritabanında: tüm uygulama işlemleri ortak (sayfa yenilense de geçerli). Yalnız sunucu çağırır.
-- Tekrar çalıştırmak güvenli.
-- ============================================================
CREATE TABLE IF NOT EXISTS public.mail_cooldown (
  key     text PRIMARY KEY,               -- tür + adres (ör. forgot:ad@ornek.com)
  last_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.mail_cooldown ENABLE ROW LEVEL SECURITY; -- politika yok: yalnız sunucu (service_role)
REVOKE ALL ON public.mail_cooldown FROM anon, authenticated;
GRANT ALL ON public.mail_cooldown TO service_role;

-- true → gönder (an kaydedildi); false → bu adrese bu türden son p_seconds içinde gönderildi, gönderme
CREATE OR REPLACE FUNCTION public.mail_cooldown_ok(p_key text, p_seconds int DEFAULT 60)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_k text := lower(btrim(coalesce(p_key, ''))); v_ok boolean;
BEGIN
  IF v_k = '' THEN RETURN false; END IF;
  -- Ara sıra eski kayıtları temizle (tablo küçük kalsın)
  IF random() < 0.02 THEN DELETE FROM mail_cooldown WHERE last_at < now() - interval '1 day'; END IF;
  INSERT INTO mail_cooldown AS m (key, last_at) VALUES (left(v_k, 300), now())
  ON CONFLICT (key) DO UPDATE SET last_at = now()
    WHERE m.last_at < now() - make_interval(secs => greatest(coalesce(p_seconds, 60), 1))
  RETURNING true INTO v_ok;
  RETURN coalesce(v_ok, false);
END $$;

REVOKE ALL ON FUNCTION public.mail_cooldown_ok(text, int) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mail_cooldown_ok(text, int) TO service_role;

DO $$
DECLARE a boolean; b boolean;
BEGIN
  a := public.mail_cooldown_ok('kurulum-denemesi', 60);
  b := public.mail_cooldown_ok('kurulum-denemesi', 60);
  DELETE FROM public.mail_cooldown WHERE key = 'kurulum-denemesi';
  IF a AND NOT b THEN
    RAISE NOTICE 'Tamam: e-posta tekrar gönder beklemesi (60 sn) kuruldu';
  ELSE
    RAISE WARNING 'Bekleme beklenen gibi çalışmıyor (ilk: %, ikinci: %)', a, b;
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';

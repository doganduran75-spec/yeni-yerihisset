-- ============================================================
-- ADRES TARİFİ / KURYE NOTU (kullanıcı 2026-12-07, YH38462): müşteri tarifi ("eczanenin karşısı, otopark kapısı için
-- arayın, bina şifresi …") açık adresin içine yazınca adres uzuyor, kargo firması reddediyordu. Tarif ayrı alanda tutulur;
-- siparişe adresle birlikte "note" olarak geçer, kargo firmasına gitmez, etikette altta büyük basılır.
-- Tekrar çalıştırmak güvenli.
-- ============================================================
ALTER TABLE public.user_addresses ADD COLUMN IF NOT EXISTS delivery_note text;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'user_addresses_delivery_note_len') THEN
    ALTER TABLE public.user_addresses ADD CONSTRAINT user_addresses_delivery_note_len CHECK (delivery_note IS NULL OR char_length(delivery_note) <= 200);
  END IF;
END $$;

-- Üye kendi adresine notu yazabilsin (tablo yetkisi kolon bazlı kısıtlanmışsa da)
GRANT SELECT (delivery_note), INSERT (delivery_note), UPDATE (delivery_note) ON public.user_addresses TO authenticated;

DO $$
BEGIN
  IF has_column_privilege('authenticated', 'public.user_addresses', 'delivery_note', 'INSERT') THEN
    RAISE NOTICE 'Tamam: adres tarifi alanı eklendi (user_addresses.delivery_note)';
  ELSE
    RAISE WARNING 'delivery_note eklendi ama üye yazamıyor — yetkiyi kontrol et';
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';

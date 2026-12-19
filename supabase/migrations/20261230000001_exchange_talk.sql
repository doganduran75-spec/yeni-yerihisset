-- DEĞİŞİMDE İNSAN KATMANI (kullanıcı 2026-12-20: "müşteriye farklı bir deneyim sağlamak istiyorum ama değerini bilsin").
-- "Oldu mu?" sayfasında müşteri artık numara seçmez: "Olmadı" der, sorunu + nasıl ulaşılacağını yazar → order_cases.status = 'talk'.
-- Yönetici müşteriyle konuşur, teklifi kendisi yapar, panelden "Değişim başlat" (→ requested / waiting_stock).
-- contact_pref: phone | whatsapp | email (müşterinin seçtiği iletişim yolu; 2. ürün teslim olunca da aynı yoldan ulaşılır).
ALTER TABLE public.order_cases ADD COLUMN IF NOT EXISTS contact_pref text;
DO $$ BEGIN
  ALTER TABLE public.order_cases ADD CONSTRAINT order_cases_contact_pref_check CHECK (contact_pref IS NULL OR contact_pref IN ('phone', 'whatsapp', 'email'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

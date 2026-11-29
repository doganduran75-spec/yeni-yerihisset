-- BÜLTEN ONAY E-POSTASI TEK SEFER (kullanıcı 2026-11-29: "neden 3 tane gidiyor, sadece 1 tane atalım"):
-- bülten formu bir adrese "aboneliğini onayla" e-postasını YALNIZ BİR KEZ gönderir; form aynı adresle yeniden doldurulursa
-- e-posta gitmez (cevap aynı). Kural: src/app/api/newsletter/route.ts. Önceden bülten formundan açılan kayıtlara gitmiş sayılır.
ALTER TABLE public.contacts ADD COLUMN IF NOT EXISTS newsletter_confirm_sent_at timestamptz;
COMMENT ON COLUMN public.contacts.newsletter_confirm_sent_at IS 'Bülten onay e-postası bu adrese gönderildi (bir kez gider)';
UPDATE public.contacts SET newsletter_confirm_sent_at = created_at
 WHERE source_channel = 'newsletter' AND newsletter_confirm_sent_at IS NULL;

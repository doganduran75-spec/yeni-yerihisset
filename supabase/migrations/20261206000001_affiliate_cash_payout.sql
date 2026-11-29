-- SATIŞ ORTAKLIĞI — NAKİT / HAVALE ÖDEME (kullanıcı 2026-11-29: "ödemeyi nakit ya da havale yapabilirim, bunu ödeme
-- sürecinde karar verilecek şekilde planla. havale yaptım dediğimde hesap hareketlerine işler ve alacağını ona göre
-- hesaplarız"). Hakediş işlenirken her ortak için seçilir: site kredisi (YeriHisset Kredisi, eskisi gibi) ya da
-- nakit / havale → ortağın ALACAĞINA (cash_balance) yazılır; "Ödeme yaptım" alacaktan düşer. Hareketler ayrı defterde.
ALTER TABLE public.affiliate_profiles
  ADD COLUMN IF NOT EXISTS payout_method text NOT NULL DEFAULT 'credit',
  ADD COLUMN IF NOT EXISTS cash_balance numeric(12,2) NOT NULL DEFAULT 0;
DO $$ BEGIN
  ALTER TABLE public.affiliate_profiles ADD CONSTRAINT affiliate_profiles_payout_method_check CHECK (payout_method IN ('credit', 'cash'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS public.affiliate_cash_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  affiliate_id uuid NOT NULL REFERENCES public.affiliate_profiles(id) ON DELETE CASCADE,
  type text NOT NULL CHECK (type IN ('earning', 'payment')),
  amount numeric(12,2) NOT NULL,            -- +hakediş / −ödeme
  balance_after numeric(12,2) NOT NULL,     -- işlemden sonra kalan alacak
  period text,                              -- hakediş dönemi (YYYY-MM)
  run_id uuid REFERENCES public.affiliate_payout_runs(id) ON DELETE SET NULL,
  method text CHECK (method IS NULL OR method IN ('havale', 'nakit')),
  paid_on date,                             -- ödemenin yapıldığı gün
  note text,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS affiliate_cash_ledger_aff_idx ON public.affiliate_cash_ledger (affiliate_id, created_at DESC);

-- Yazma yalnız sunucudan (yönetici API'si, service role); yönetici panelde okur
ALTER TABLE public.affiliate_cash_ledger ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.affiliate_cash_ledger FROM anon, authenticated;
GRANT SELECT ON public.affiliate_cash_ledger TO authenticated;
DROP POLICY IF EXISTS "Admins read affiliate cash ledger" ON public.affiliate_cash_ledger;
CREATE POLICY "Admins read affiliate cash ledger" ON public.affiliate_cash_ledger
  FOR SELECT TO authenticated USING (public.is_admin());

-- ── Mert Aksoy (eski sitede "mert10" kodu): ortak + site kuponu MERT10 + eski siparişlerin bağlanması ─────────────
-- Hesap: info@kolayscm.pro (kullanıcı 2026-11-29: "bu hesaba tanımlayabilirsin"). Ödeme nakit / havale.
INSERT INTO public.affiliate_profiles (user_id, code, status, commission_rate, payout_method)
SELECT p.id, 'mert', 'active', 10, 'cash'
FROM public.profiles p
WHERE lower(p.email) = 'info@kolayscm.pro'
  AND NOT EXISTS (SELECT 1 FROM public.affiliate_profiles a WHERE a.user_id = p.id)
  AND NOT EXISTS (SELECT 1 FROM public.affiliate_profiles a WHERE a.code = 'mert');

INSERT INTO public.coupons (code, name, description, type, amount, is_active, affiliate_id)
SELECT 'MERT10', 'Mert Aksoy — %10', 'Satış ortağı kodu (eski sitede mert10)', 'percentage', 10, true, a.id
FROM public.affiliate_profiles a
WHERE a.code = 'mert'
  AND NOT EXISTS (SELECT 1 FROM public.coupons c WHERE upper(c.code) = 'MERT10');

-- Eski siteden aktarılan, kuponunda ortağa bağlı kod olan siparişler o ortağa bağlanır (bundan sonrakiler aktarımda:
-- scripts/woo-import.mjs). İptal olanlar da bağlanır; hakediş zaten yalnız tamamlananları sayar.
UPDATE public.orders o
SET affiliate_id = c.affiliate_id
FROM public.coupons c
WHERE o.import_source IS NOT NULL
  AND o.affiliate_id IS NULL
  AND c.affiliate_id IS NOT NULL
  AND EXISTS (SELECT 1 FROM jsonb_array_elements_text(COALESCE(o.external_raw->'coupons', '[]'::jsonb)) k WHERE upper(k) = upper(c.code));

NOTIFY pgrst, 'reload schema';

-- GARANTİ BBVA SANAL POS (kullanıcı 2026-12-16: "garanti için entegrasyon yaz") — src/lib/garanti.ts
-- Kart ödemesi iyzico ya da Garanti'den alınır (Ayarlar › Ödeme Yöntemleri › Kredi / Banka Kartı › sağlayıcı).
-- Garanti siparişi: payment_method = 'garanti'; bankaya giden sipariş no garanti_order_id (iade / iptal / sorgu bununla).

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS garanti_order_id  text,
  ADD COLUMN IF NOT EXISTS garanti_retref    text,   -- banka referans no (hostrefnum / RetrefNum)
  ADD COLUMN IF NOT EXISTS garanti_auth_code text;   -- provizyon no
CREATE UNIQUE INDEX IF NOT EXISTS orders_garanti_order_id_key ON public.orders (garanti_order_id) WHERE garanti_order_id IS NOT NULL;

-- Kart sağlayıcısı (ödeme sayfası yazıyı buna göre gösterir → herkese açık okunur; anahtarlar sunucu .env'inde)
ALTER TABLE public.settings ADD COLUMN IF NOT EXISTS card_provider text NOT NULL DEFAULT 'iyzico';
DO $$ BEGIN
  ALTER TABLE public.settings ADD CONSTRAINT settings_card_provider_check CHECK (card_provider IN ('iyzico', 'garanti'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
GRANT SELECT (card_provider) ON public.settings TO anon, authenticated;

-- İade yöntemi etiketi
CREATE OR REPLACE FUNCTION public.refund_method_label(p text)
RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE p WHEN 'iyzico' THEN 'iyzico' WHEN 'garanti' THEN 'Kart (Garanti)' WHEN 'card' THEN 'Kredi kartı' WHEN 'bank_transfer' THEN 'Havale/EFT' WHEN 'cash' THEN 'Kapıda / nakit'
                WHEN 'marketplace' THEN 'Pazaryeri' ELSE coalesce(nullif(p, ''), 'Diğer') END
$$;

-- Ödenmeyen kart denemesi 30 dk sonra otomatik iptal (Garanti dahil) — gövde 20261139000001 ile aynı
CREATE OR REPLACE FUNCTION public.expire_unpaid_orders()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  o           record;
  it          record;
  n_cancelled integer := 0;
  ids         uuid[] := '{}';
  v_due       timestamptz;
BEGIN
  v_due := (date_trunc('day', now() AT TIME ZONE 'Europe/Istanbul') + interval '10 hours') AT TIME ZONE 'Europe/Istanbul';
  WHILE v_due < now() + interval '8 hours' LOOP v_due := v_due + interval '1 day'; END LOOP;

  FOR o IN
    SELECT id FROM orders
    WHERE stock_reduced_at IS NOT NULL
      AND is_closed = false
      AND status NOT IN ('cancelled', 'refunded')
      AND payment_status = 'pending'
      AND (
        (payment_method = 'bank_transfer' AND created_at < now() - interval '24 hours')
        OR (payment_method IN ('iyzico', 'garanti') AND created_at < now() - interval '30 minutes')
      )
  LOOP
    -- Stoğu geri yükle
    FOR it IN SELECT product_id, variant_id, quantity FROM order_items WHERE order_id = o.id LOOP
      IF it.variant_id IS NOT NULL THEN
        UPDATE product_variants SET stock = stock + it.quantity WHERE id = it.variant_id;
      ELSE
        UPDATE products SET stock = stock + it.quantity WHERE id = it.product_id;
      END IF;
    END LOOP;

    UPDATE orders
      SET status = 'cancelled', payment_status = 'failed', stock_reduced_at = NULL, auto_expired = true,
          recovery_due_at = v_due
      WHERE id = o.id;

    INSERT INTO order_events (order_id, type, note)
      VALUES (o.id, 'note', 'Otomatik iptal: ödeme süresi doldu (stok iade edildi) — hatırlatma ' || to_char(v_due AT TIME ZONE 'Europe/Istanbul', 'DD.MM HH24:MI'));

    ids := array_append(ids, o.id);
    n_cancelled := n_cancelled + 1;
  END LOOP;

  RETURN jsonb_build_object('ok', true, 'cancelled', n_cancelled, 'ids', to_jsonb(ids));
END;
$$;

REVOKE ALL ON FUNCTION public.expire_unpaid_orders() FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.expire_unpaid_orders() TO service_role;

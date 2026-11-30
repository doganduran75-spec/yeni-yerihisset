-- DENEME SÜRECİ YALNIZ AYAKKABIDA (kullanıcı 2026-11-30: "yerihisset ürünü ayakkabı değil, denenmiyor; teslim edildi
-- gönderilebilir ama oldu mu sormayalım"; Attipas Dodura gibi çalışsın). Siparişte YeriHisset markası DIŞINDA en az bir ürün
-- (Dodura, Attipas, markasız) varsa teslimde "deniyor" (fit_status = 'trial') olur → "oldu mu?" kutusu, 4. gün hatırlatması,
-- 14 gün takibi eskisi gibi. Yalnız YeriHisset ürünü olan sipariş "deniyor" olmaz (fit_status boş): teslim e-postasında
-- yalnız kısa iade / değişim satırı, hatırlatma ve 14 gün takibi yok; sipariş teslimle kesinleşir. Tekrar çalıştırmak güvenli.

CREATE OR REPLACE FUNCTION public.order_needs_trial(p_order uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT NOT EXISTS (SELECT 1 FROM public.order_items WHERE order_id = p_order)
      OR EXISTS (SELECT 1 FROM public.order_items oi
                   LEFT JOIN public.products p ON p.id = oi.product_id
                   LEFT JOIN public.brands b ON b.id = p.brand_id
                  WHERE oi.order_id = p_order AND coalesce(b.slug, '') <> 'yerihisset')
$$;
REVOKE ALL ON FUNCTION public.order_needs_trial(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.order_needs_trial(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.trg_orders_delivered()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.shipment_status = 'delivered' AND OLD.shipment_status IS DISTINCT FROM 'delivered' THEN
    NEW.delivered_at := coalesce(NEW.delivered_at, now());
    -- (önceki kural 20261174: her site siparişi; artık yalnız denenecek ürün varsa)
    IF coalesce(NEW.channel, 'site') = 'site' AND NEW.fit_status IS NULL AND public.order_needs_trial(NEW.id) THEN
      NEW.fit_status := 'trial';
    END IF;
  END IF;
  RETURN NEW;
END $$;

-- Geriye dönük: şu an "deniyor" görünen, yalnız YeriHisset ürünü olan, açık talebi olmayan siparişler
UPDATE public.orders o SET fit_status = NULL
 WHERE o.fit_status = 'trial' AND NOT public.order_needs_trial(o.id)
   AND NOT EXISTS (SELECT 1 FROM public.order_cases c WHERE c.order_id = o.id AND c.closed_at IS NULL);

SELECT count(*) AS yalniz_yerihisset_deniyor FROM public.orders o
 WHERE o.fit_status = 'trial' AND NOT public.order_needs_trial(o.id);

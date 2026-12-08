-- ============================================================
-- DEĞİŞİM: "YENİ NUMARAN YOLA ÇIKTI" E-POSTASI KURYE ALINCA (kullanıcı 2026-12-08): e-posta "Alternatifi gönder"e basınca
-- gidiyordu — paket daha bizdeyken; takip kodu kargo okutana kadar bir şey göstermez. Artık kargo entegrasyonuyla giden
-- değişimde e-posta kurye paketi alınca (Kargonomi "teslim sürecinde" / Basit Kargo "kargoda") gider; normal siparişteki
-- "kargoya verildi" ile aynı kural. Elle kod girilen (entegrasyon dışı) gönderide hemen gider.
--   order_cases.alt_mail_pending: bekleyen e-postanın ürün satırları ({lines: [...]}); gidince boşalır.
-- Ayrıca: YH25097 değişiminin e-postası onay sırasında bekliyor (kullanıcı onu "Gönderme" diyecek) → kurye alınca yenisi gitsin.
-- Tekrar çalıştırmak güvenli.
-- ============================================================
ALTER TABLE public.order_cases ADD COLUMN IF NOT EXISTS alt_mail_pending jsonb;

DO $$
DECLARE c record; v_lines jsonb; n int := 0;
BEGIN
  FOR c IN
    SELECT oc.id, oc.order_id FROM public.order_cases oc JOIN public.orders o ON o.id = oc.order_id
     WHERE o.order_number::text = '25097' AND oc.kind = 'exchange' AND oc.closed_at IS NULL AND oc.status = 'alt_shipped'
       AND oc.alt_shipment_id IS NOT NULL AND oc.alt_mail_pending IS NULL
       AND coalesce(oc.alt_kargo_status, '') NOT IN ('webservice_shipment_started', 'webservice_shipment_delivered', 'SHIPPED', 'OUT_FOR_DELIVERY', 'DELAYED', 'DELIVERED')
  LOOP
    SELECT coalesce(jsonb_agg(coalesce(p.title, oi.title, 'Ürün') || CASE WHEN oi.variant_name IS NOT NULL AND oi.variant_name <> '' THEN ' (' || oi.variant_name || ')' ELSE '' END), '[]'::jsonb)
      INTO v_lines
      FROM public.order_items oi LEFT JOIN public.products p ON p.id = oi.product_id
     WHERE oi.order_id = c.order_id AND oi.exchange_of IS NOT NULL;
    UPDATE public.order_cases SET alt_mail_pending = jsonb_build_object('lines', v_lines) WHERE id = c.id;
    INSERT INTO public.order_events (order_id, type, note)
    VALUES (c.order_id, 'note', 'Değişim: "yeni numaran yola çıktı" e-postası kurye paketi alınca gidecek (onaydaki ilk e-posta gönderilmedi)');
    n := n + 1;
  END LOOP;
  RAISE NOTICE 'Tamam: değişim e-postası kurye alınca gider (alt_mail_pending). YH25097 bekleyen e-posta: % talep', n;
END $$;

NOTIFY pgrst, 'reload schema';

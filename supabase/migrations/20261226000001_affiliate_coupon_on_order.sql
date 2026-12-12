-- Hakediş kupon atfı (2026-12-12, YH38953 incelemesi): birden çok kupon birleşince orders.coupon_id "ilk kupon"du;
-- ortağa bağlı kupon (ör. MERT10) ikinci sıradaysa hakediş ortağı bulamıyordu. Uygulama artık ortağın kuponunu
-- yazıyor; bu, geçmiş siparişleri düzeltir. Bağlantıyla gelen (affiliate_id dolu) ve hakedişi işlenmiş siparişe dokunmaz.
UPDATE public.orders o
SET coupon_id = oc.coupon_id
FROM public.order_coupons oc
JOIN public.coupons c ON c.id = oc.coupon_id AND c.affiliate_id IS NOT NULL
WHERE oc.order_id = o.id
  AND o.affiliate_id IS NULL
  AND o.commission_run_id IS NULL
  AND o.coupon_id IS DISTINCT FROM oc.coupon_id
  AND NOT EXISTS (SELECT 1 FROM public.coupons c2 WHERE c2.id = o.coupon_id AND c2.affiliate_id IS NOT NULL);

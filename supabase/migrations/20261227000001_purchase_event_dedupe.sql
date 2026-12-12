-- SATIŞ ÇİFT SAYIMI TEMİZLİĞİ (kullanıcı 2026-12-12, 7 günlük istatistik: 06.12 siparişi sipariş sonuç sayfası
-- yeniden açılınca ikinci kez "satın alma" olarak yazıldı). Aynı sipariş numarasına ait birden çok satın alma adımı
-- varsa ilki kalır, sonrakiler silinir. Yeni kayıtlar /api/track'te zaten elenir.
DELETE FROM public.analytics_events e
USING (
  SELECT id, row_number() OVER (PARTITION BY meta->>'order_id' ORDER BY created_at, id) AS rn
  FROM public.analytics_events
  WHERE event_type = 'purchase' AND coalesce(meta->>'order_id', '') <> ''
) d
WHERE e.id = d.id AND d.rn > 1;

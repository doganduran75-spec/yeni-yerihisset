-- order_needs_trial (MIG 20261213) üyeye açıktı (regresyon güvenlik denetimi uyarısı, 2026-11-30): üye herhangi bir siparişin
-- ürün markasını soruşturabilirdi. Artık yalnız teslim tetikleyicisi çağırır: tetikleyici fonksiyonu tanımlayanın yetkisiyle
-- çalışır (panelden yönetici güncellemesi de dahil), fonksiyonun kendisi üyeye kapalı. Tekrar çalıştırmak güvenli.
ALTER FUNCTION public.trg_orders_delivered() SECURITY DEFINER SET search_path = public;
REVOKE EXECUTE ON FUNCTION public.order_needs_trial(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.order_needs_trial(uuid) TO service_role;
SELECT has_function_privilege('authenticated', 'public.order_needs_trial(uuid)', 'EXECUTE') AS uye_cagirabiliyor;

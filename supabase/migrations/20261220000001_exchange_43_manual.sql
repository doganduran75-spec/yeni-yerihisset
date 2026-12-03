-- ============================================================
-- TEK SEFERLİK DÜZELTME (kullanıcı 2026-12-04): Dodura Barefoot Bot Siyah-Siyah değişimi.
-- Müşteri 41 aldı → 42 gönderildi → o da olmadı → 3. ürün 43 talebe eklendi; 43 elden (sistemde "Alternatifi gönder"
-- denmeden) kargolandı, müşteriye ulaştı, müşteri 43'ü tutuyor. "Alternatifi gönder" müşteriye e-posta atacağı için
-- işlem veritabanından yapılır — MÜŞTERİYE E-POSTA GİTMEZ.
--   * 43 siparişe alternatif kalem olarak eklenir (exchange_add_item: stok −1; kullanıcı stoğu elle düşmemişti)
--   * talep "müşteri seçti" (keep_chosen), tutulan = 43 → sıradaki adım: 41 + 42 için TEK geri gönderim kodu
--   * iade / geri gelen ürüne DOKUNULMAZ (müşteriden henüz bir şey gelmedi)
-- İkinci kez çalıştırılırsa hiçbir şey yapmaz.
-- ============================================================
DO $$
DECLARE
  n int; c record; x jsonb; i int; new_id uuid; v_stock int; vid uuid; done_n int := 0;
  want text := '%Bot - Premium Deri (Siyah-Siyah) (43)%';
BEGIN
  SELECT count(*) INTO n FROM public.order_cases oc
   WHERE oc.kind = 'exchange' AND oc.closed_at IS NULL AND oc.status = 'requested'
     AND EXISTS (SELECT 1 FROM jsonb_array_elements(oc.items) e WHERE e ->> 'want_label' ILIKE want);
  IF n = 0 THEN RAISE NOTICE 'Yapılacak bir şey yok (talep bulunamadı ya da zaten düzeltilmiş)'; RETURN; END IF;
  IF n > 1 THEN RAISE EXCEPTION 'Birden fazla talep eşleşti — hiçbir şey değişmedi'; END IF;

  SELECT * INTO c FROM public.order_cases oc
   WHERE oc.kind = 'exchange' AND oc.closed_at IS NULL AND oc.status = 'requested'
     AND EXISTS (SELECT 1 FROM jsonb_array_elements(oc.items) e WHERE e ->> 'want_label' ILIKE want)
   FOR UPDATE;

  FOR i IN 0 .. jsonb_array_length(c.items) - 1 LOOP
    x := c.items -> i;
    CONTINUE WHEN coalesce(x ->> 'want_label', '') NOT ILIKE want;
    vid := (x ->> 'want_variant_id')::uuid;
    -- 3. ürün: daha önce bir alternatif (42) gönderilmiş olmalı; 43 henüz eklenmemiş olmalı
    IF NOT EXISTS (SELECT 1 FROM public.order_items WHERE order_id = c.order_id AND exchange_of = (x ->> 'order_item_id')::uuid) THEN
      RAISE EXCEPTION 'Beklenen 2. ürün (42) siparişte yok — hiçbir şey değişmedi';
    END IF;
    IF EXISTS (SELECT 1 FROM public.order_items WHERE order_id = c.order_id AND exchange_of = (x ->> 'order_item_id')::uuid AND variant_id = vid) THEN
      RAISE EXCEPTION '43 zaten siparişte — hiçbir şey değişmedi';
    END IF;
    SELECT stock INTO v_stock FROM public.product_variants WHERE id = vid;
    new_id := public.exchange_add_item(c.order_id, (x ->> 'order_item_id')::uuid, vid); -- stok −1 + kalem
    INSERT INTO public.stock_events (product_id, variant_id, old_stock, new_stock, delta, source)
    SELECT pv.product_id, pv.id, v_stock, v_stock - 1, -1, 'exchange_manual' FROM public.product_variants pv WHERE pv.id = vid;
    done_n := done_n + 1;
  END LOOP;
  IF done_n <> 1 THEN RAISE EXCEPTION 'Beklenmeyen kalem sayısı (%) — hiçbir şey değişmedi', done_n; END IF;

  UPDATE public.order_cases SET status = 'keep_chosen', keep_item_id = new_id, updated_at = now() WHERE id = c.id;
  INSERT INTO public.order_events (order_id, type, note) VALUES (c.order_id, 'note',
    'Değişim: 3. ürün (43) elden gönderildi ve teslim edildi; müşteri 43''ü tutuyor (yönetici, veritabanından — müşteriye e-posta gitmedi). Sırada: 41 + 42 için tek geri gönderim kodu');
  RAISE NOTICE 'Tamam: 43 eklendi (stok % → %), talep "müşteri seçti"', v_stock, v_stock - 1;
END $$;

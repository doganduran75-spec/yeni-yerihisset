-- GÜVENLİK SIKILAŞTIRMA (kullanıcı 2026-12-02, "5 güvenlik açığı" kontrolü — IDOR / mass assignment / client-side
-- authorization / race condition / RLS). Bulunan iki eksik:
--
-- 1) RACE CONDITION — kupon kullanım sayacı "oku, sonra yaz" idi (src/lib/coupon-rules.ts countOrderCoupons): aynı anda iki
--    sipariş onaylanırsa ikisi de aynı sayıyı okuyup +1 yazıyor → sayaç eksik kalıyor, tek kullanımlık kupon yeniden
--    kullanılabiliyordu. Artık tek adımda veritabanında artırılır (önceki değer döner → sınır aşıldıysa siparişe not).
-- 2) MASS ASSIGNMENT — sipariş mesajlarını üye tarayıcıdan doğrudan yazıyor; tablonun kuralı migration'larda yoktu (ilk
--    şemadan). Kural sabitlenir: üye yalnız KENDİ adına, "müşteri" olarak, KENDİ siparişine (ya da siparişsiz) mesaj
--    ekleyebilir; okundu olarak ekleyemez; değiştiremez / silemez. Yönetici her şeyi yapar.

-- ── 1) Kupon kullanımını tek adımda say ──
CREATE OR REPLACE FUNCTION public.coupon_count_use(p_coupon uuid, p_user uuid, p_order uuid)
RETURNS jsonb LANGUAGE plpgsql SET search_path = public AS $$
DECLARE v_code text; v_prev int; v_max int; v_per int; v_prev_user int; v_uc_max int;
BEGIN
  UPDATE public.coupons SET used_count = coalesce(used_count, 0) + 1, updated_at = now() WHERE id = p_coupon
    RETURNING code, used_count - 1, max_uses, per_user_limit INTO v_code, v_prev, v_max, v_per;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF p_user IS NOT NULL THEN
    -- Aynı kişi + kupon için eşzamanlı iki sayım sıraya girer (kayıt yoksa iki satır açılmasın)
    PERFORM pg_advisory_xact_lock(hashtext('coupon_use:' || p_user::text || ':' || p_coupon::text));
    UPDATE public.user_coupons SET use_count = coalesce(use_count, 0) + 1, last_used_at = now(), last_order_id = p_order
     WHERE id = (SELECT id FROM public.user_coupons WHERE user_id = p_user AND coupon_id = p_coupon LIMIT 1)
     RETURNING use_count - 1, max_uses INTO v_prev_user, v_uc_max;
    IF NOT FOUND THEN
      INSERT INTO public.user_coupons (user_id, coupon_id, use_count, last_used_at, last_order_id) VALUES (p_user, p_coupon, 1, now(), p_order);
      v_prev_user := 0;
    END IF;
  END IF;
  RETURN jsonb_build_object('code', v_code, 'prev_used', v_prev, 'max_uses', v_max, 'prev_user', v_prev_user, 'user_limit', coalesce(v_uc_max, v_per));
END $$;
REVOKE ALL ON FUNCTION public.coupon_count_use(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.coupon_count_use(uuid, uuid, uuid) TO service_role;

-- ── 2) Sipariş mesajları: üyenin yazma kuralı ──
-- Yönetici şartı olmayan yazma kuralları (eski, kolon kısıtsız) kaldırılır; yerine aşağıdakiler.
DO $$
DECLARE p record;
BEGIN
  FOR p IN SELECT policyname FROM pg_policies
            WHERE schemaname = 'public' AND tablename = 'messages' AND cmd IN ('INSERT', 'UPDATE', 'DELETE', 'ALL')
              AND coalesce(qual, '') || ' ' || coalesce(with_check, '') !~* 'is_admin'
  LOOP
    EXECUTE format('DROP POLICY %I ON public.messages', p.policyname);
  END LOOP;
END $$;

ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS messages_admin_all ON public.messages;
CREATE POLICY messages_admin_all ON public.messages FOR ALL TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());

-- Üye kendi konuşmasını okur (kaldırılan "ALL" kuralı okumayı da veriyor olabilirdi)
DROP POLICY IF EXISTS messages_member_select ON public.messages;
CREATE POLICY messages_member_select ON public.messages FOR SELECT TO authenticated
  USING (user_id = auth.uid());

DROP POLICY IF EXISTS messages_member_insert ON public.messages;
CREATE POLICY messages_member_insert ON public.messages FOR INSERT TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND sender_role = 'user'
    AND is_read IS NOT TRUE
    AND (order_id IS NULL OR EXISTS (SELECT 1 FROM public.orders o WHERE o.id = order_id AND o.user_id = auth.uid()))
  );

SELECT 'güvenlik sıkılaştırma hazır' AS durum;

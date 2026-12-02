-- TRENDYOL İADESİ — "Trendyol'da reddettim" (kullanıcı 2026-12-02: müşteri hatalı paket gönderdi, iade Trendyol panelinden
-- reddedildi ama sitede "İade depoya ulaştı — İadeyi onayla" kaldı). Yönetici siparişte "Trendyol'da reddettim" deyince talep
-- kalemi reddedildi işaretlenir, sıradaki adımdan / panodan düşer. Trendyol sonradan onaylarsa (Accepted) yine "İade onaylandı —
-- işle" olarak döner (src/lib/marketplace/trendyol-claims.ts refreshClaimState).
ALTER TABLE public.mp_claim_items ADD COLUMN IF NOT EXISTS rejected_at timestamptz;

SELECT 'iade reddi hazır' AS durum;

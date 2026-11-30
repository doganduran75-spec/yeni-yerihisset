-- Bilgi Bankası: kapağı olmayan 2 yazıya sitedeki görsellerden kapak (kullanıcı 2026-11-30: "bazı görselleri düzelttim
-- ama tamamı değil"). Görseller ana sayfa prensip görselleri (site/home). Yalnız kapağı BOŞ olana yazar — panelden seçilmiş
-- kapağa dokunmaz. Tekrar çalıştırmak güvenli. Panelden değiştirilebilir (Bilgi Bankası › makale › Kapak).
UPDATE public.kb_articles SET cover_image = 'https://supabase.yerihisset.com/storage/v1/object/public/site/home/1795443841442.jpg', cover_fit = 'cover', cover_pos_y = 60
WHERE slug = 'barefoot-yalinayak-ayakkabi-rehberi-biyomekanik-temeller-ve-saglikli-adimlar' AND coalesce(cover_image, '') = '';
UPDATE public.kb_articles SET cover_image = 'https://supabase.yerihisset.com/storage/v1/object/public/site/home/1795443823559.jpg', cover_fit = 'cover', cover_pos_y = 40
WHERE slug = 'neden-barefoot-ayakkabi-giymeliyiz' AND coalesce(cover_image, '') = '';
SELECT slug, cover_image IS NOT NULL AS kapak_var FROM public.kb_articles
WHERE slug IN ('barefoot-yalinayak-ayakkabi-rehberi-biyomekanik-temeller-ve-saglikli-adimlar', 'neden-barefoot-ayakkabi-giymeliyiz');

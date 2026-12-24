-- BOT: "bir numara büyüğünü alın" her yerde aynı (kullanıcı 2026-12-24: "Siteyi de düzelt"). Ürün sayfasındaki not ve "Numaramı bul"
-- 2026-12-09'dan beri bir büyük numara öneriyor; ürün açıklaması, Hakkımızda › Numara seçimi, ölçü rehberi ve Bot kategorisi
-- soruları hâlâ "kendi numaranızı alın" diyordu. Yalnız bu cümleler değişir (tekrar çalıştırılabilir).

UPDATE public.products
   SET description = replace(description,
     'Hayır, kendi numaranızı alın — burun zaten geniştir. Kalın çorapla giyecekseniz ölçü tablosuna bakın.',
     'Evet. Botlar kalın çorapla giyildiği için alıştığınız numaranın bir büyüğünü almanızı öneririz. Emin olmak için sayfadaki “Numaramı bul” aracına ayak uzunluğunuzu yazın.')
 WHERE description LIKE '%Hayır, kendi numaranızı alın — burun zaten geniştir. Kalın çorapla giyecekseniz ölçü tablosuna bakın.%';

UPDATE public.static_pages
   SET body = replace(body, 'çoğu kişiye alıştığı numara olur; bir numara büyük alman gerekmez. Ölçün',
                            'ayakkabı ve babette çoğu kişiye alıştığı numara olur. <b>Botta</b> kalın çorap payı için bir numara büyüğünü al. Ölçün')
 WHERE body LIKE '%çoğu kişiye alıştığı numara olur; bir numara büyük alman gerekmez. Ölçün%';

UPDATE public.kb_articles
   SET content = replace(content, 'mü almalıyım?</strong><br>Hayır. Barefoot ayakkabıların burnu zaten geniş ve parmaklara yer bırakacak şekilde tasarlanır.',
                                  'mü almalıyım?</strong><br>Ayakkabı ve babette hayır: burun zaten geniş ve parmaklara yer bırakacak şekilde tasarlanır. Botta evet: kalın çorap payı için bir numara büyüğünü al.')
 WHERE slug = 'ayak-olcusu-nasil-alinir';

UPDATE public.categories
   SET faq = replace(faq::text, 'Botu kışın kalın çorapla giyecekseniz numarayı çorapla ölçmenizi öneririz.',
                                'Kalın çorap payı için alıştığınız numaranın bir büyüğünü almanızı öneririz.')::jsonb
 WHERE slug = 'bot' AND faq::text LIKE '%Botu kışın kalın çorapla giyecekseniz numarayı çorapla ölçmenizi öneririz.%';

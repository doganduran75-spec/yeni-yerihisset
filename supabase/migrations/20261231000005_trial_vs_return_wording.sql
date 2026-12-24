-- "14 gün evde dene" sözü kalktı (kullanıcı 2026-12-24): evde deneme (numarayı anlamak için) ile 14 günlük değişim / iade
-- hakkı ayrı ayrı söylenir; "14 gün giyebilirim" diye anlaşılmasın. Kod varsayılanları src/config/static-pages.ts,
-- src/config/segments.ts. Burada yalnız panelden kaydedilmiş metinler düzeltilir (tekrar çalıştırılabilir).

UPDATE public.season_pages
   SET intro = replace(intro, '14 gün evde dene.', '14 gün içinde ücretsiz değişim ve iade.')
 WHERE intro LIKE '%14 gün evde dene.%';

UPDATE public.static_pages
   SET intro = replace(intro, 'acele etmeden evde denemenizi istiyoruz. Olmazsa değişim ve iade ücretsiz.',
                              'numaranızı evde deneyin. Olmazsa {{deneme_gunu}} gün içinde değişim ve iade ücretsiz.')
 WHERE slug = 'iade-degisim' AND intro LIKE '%acele etmeden evde denemenizi istiyoruz. Olmazsa değişim ve iade ücretsiz.%';

UPDATE public.static_pages
   SET body = replace(replace(replace(replace(body,
     '{{deneme_gunu}} gün evde deneyin', 'Numaranızı evde deneyin'),
     'Ayakkabıyı evde, temiz bir zeminde, günün farklı saatlerinde deneyin. Karar verince',
     'Ayakkabıyı evde, temiz bir zeminde giyip birkaç adım atın; ayak gün içinde biraz şiştiği için akşam bir kez daha bakın. Deneme, numarayı anlamak içindir: karar verene kadar ayakkabıyı evde de günlük olarak giymeyin, taban ve deri kısa sürede iz yapar.</p>
<h2>Değişim ve iade süresi: {{deneme_gunu}} gün</h2>
<p>Karar verince'),
     'Bunun için teslimattan itibaren', 'Değişim ya da iade istemek için teslimattan itibaren'),
     'dışarıda giyilmiş veya yıpranmış ürünlerde değer kaybı iadeden düşülebilir',
     'denemenin ötesinde kullanılmış (dışarıda ya da evde günlük giyilmiş, yıpranmış) ürünlerde değer kaybı iadeden düşülebilir')
 WHERE slug = 'iade-degisim';

UPDATE public.static_pages
   SET body = replace(body, '(ör. dışarıda giyilme)', '(ör. dışarıda ya da evde günlük kullanım)')
 WHERE slug = 'mesafeli-satis' AND body LIKE '%(ör. dışarıda giyilme)%';

UPDATE public.static_pages
   SET body = replace(body, '{{deneme_gunu}} gün evde deneme, ücretsiz değişim ve iade', '{{deneme_gunu}} gün içinde ücretsiz değişim ve iade')
 WHERE slug = 'hakkimizda' AND body LIKE '%{{deneme_gunu}} gün evde deneme%';

UPDATE public.email_templates
   SET body_html = replace(body_html, 'Ayakkabılarınızı ev ortamında, acele etmeden denemenizi bekliyoruz.',
                                      'Numarası uygun mu diye ayakkabılarınızı evde, temiz zeminde deneyebilirsiniz.')
 WHERE trigger = 'order_delivered' AND body_html LIKE '%Ayakkabılarınızı ev ortamında, acele etmeden denemenizi bekliyoruz.%';

-- BİLGİ BANKASI: iki rehber yazısı (kullanıcı 2026-12-20: "1-2 ok" — 2026 Analytics analizi, organik Google trafiği %4; içerik
-- taslakları docs/icerik-taslaklari/1 ve 2, c751486). Aynı adres varsa eklenmez (tekrar çalıştırılabilir). Panel › Bilgi
-- Bankası'ndan düzenlenebilir / silinebilir. Kategori: adında Rehber / Ölçü / Beden / Numara geçen ilk kategori, yoksa Genel.
INSERT INTO public.kb_articles (title, slug, content, category_id)
SELECT 'Ayak Ölçüsü Nasıl Alınır? Numara – cm Tablosu', 'ayak-olcusu-nasil-alinir', $kb$<p>Ayakkabı numarası markadan markaya değişir; aynı kişi bir markada 41, diğerinde 42 giyebilir. En sağlam yol, <strong>ayağının uzunluğunu santimetre olarak ölçüp</strong> markanın tablosuyla karşılaştırmak. Evde bir kâğıt, kalem ve cetvelle 2 dakikada yapabilirsin.</p>
<h2>Ayak ölçüsü nasıl alınır? (Adım adım)</h2>
<ol><li><strong>Kâğıdı duvarın dibine koy.</strong> Düz, sert bir zemin seç; halı üstünde ölçme.</li><li><strong>Ayakta dur ve topuğunu duvara daya.</strong> Ölçerken ağırlığın iki ayağında olsun; oturarak ölçünce ayak daha kısa çıkar.</li><li><strong>En uzun parmağının ucunu işaretle.</strong> Kalemi dik tut. En uzun parmak her zaman başparmak değildir, bazı kişilerde ikinci parmaktır.</li><li><strong>Duvardan işarete kadar ölç.</strong> Sonucu milimetreye kadar yaz (ör. 26,3 cm).</li><li><strong>İki ayağı da ölç.</strong> Ayaklar genelde birkaç milimetre farklıdır; <strong>büyük olanı</strong> esas al.</li></ol>
<p><strong>İpuçları</strong></p>
<ul><li>Ayak gün içinde biraz şişer; <strong>akşamüstü</strong> ölçmek daha doğru sonuç verir.</li><li>Ayakkabıyı çorapla giyeceksen ölçerken de aynı kalınlıkta çorap giy.</li><li>İki numara arasında kaldıysan ve ayağın genişse büyük numarayı seç.</li></ul>
<h2>Numara – cm tablosu (yetişkin)</h2>
<p>Aşağıdaki tablo <strong>ayak uzunluğuna</strong> göredir; ölçtüğün değere ayrıca pay eklemene gerek yok.</p>
<table><thead><tr><th>Numara</th><th>Ayak uzunluğu</th></tr></thead><tbody><tr><td>36</td><td>21,1 – 22,0 cm</td></tr><tr><td>37</td><td>22,1 – 23,0 cm</td></tr><tr><td>38</td><td>23,1 – 24,0 cm</td></tr><tr><td>39</td><td>24,1 – 25,0 cm</td></tr><tr><td>40</td><td>25,1 – 25,5 cm</td></tr><tr><td>41</td><td>25,6 – 26,5 cm</td></tr><tr><td>42</td><td>26,6 – 27,0 cm</td></tr><tr><td>43</td><td>27,1 – 27,5 cm</td></tr><tr><td>44</td><td>27,6 – 28,0 cm</td></tr><tr><td>45</td><td>28,1 – 29,0 cm</td></tr><tr><td>46</td><td>29,1 – 30,0 cm</td></tr></tbody></table>
<p><em>Tablo Dodura barefoot ayakkabılarına aittir. Başka markalarda birkaç milimetre fark olabilir; her ürün sayfasında o ürünün tablosu ve “Numaramı bul” aracı var.</em></p>
<h2>Sık sorulan sorular</h2>
<p><strong>43 numara ayak kaç cm?</strong><br>Tablomuza göre 43 numara, 27,1 – 27,5 cm ayak uzunluğuna uyar.</p>
<p><strong>42 numara ayak kaç cm?</strong><br>26,6 – 27,0 cm.</p>
<p><strong>36 numara ayak kaç cm?</strong><br>21,1 – 22,0 cm.</p>
<p><strong>24 santim ayak kaç numara?</strong><br>24,0 cm 38 numaraya, 24,1 cm ve üstü 39 numaraya denk gelir.</p>
<p><strong>28 santim ayak kaç numara?</strong><br>28,0 cm 44 numara; 28,1 cm ve üstü 45 numara.</p>
<p><strong>Barefoot ayakkabıda bir numara büyük mü almalıyım?</strong><br>Hayır. Barefoot ayakkabıların burnu zaten geniş ve parmaklara yer bırakacak şekilde tasarlanır. Ölçtüğün uzunluğa karşılık gelen numarayı seç; ayağın geniş ve iki numara arasındaysan büyüğünü düşün.</p>
<p><strong>Ölçtüm ama yine de emin değilim.</strong><br>Ölçünü bize mesajla yaz, birlikte bakalım. Numara uymazsa değişim yapıyoruz (ayrıntılar: <a href="/iade-degisim">İade ve Değişim sayfası</a>).</p>
<p>Barefoot ayakkabılarımıza <a href="/magaza/yetiskin">Yetişkin mağazasından</a> bakabilirsin. Bebeğin ya da çocuğun için: <a href="/bilgi-bankasi/bebek-cocuk-ayak-numarasi-tablosu">Bebek ve Çocuk Ayak Numarası Tablosu</a>.</p>$kb$, (SELECT id FROM public.kb_categories WHERE name ILIKE ANY (ARRAY['%rehber%','%ölçü%','%olcu%','%beden%','%numara%']) ORDER BY created_at LIMIT 1)
WHERE NOT EXISTS (SELECT 1 FROM public.kb_articles WHERE slug = 'ayak-olcusu-nasil-alinir');

INSERT INTO public.kb_articles (title, slug, content, category_id)
SELECT 'Bebek ve Çocuk Ayak Numarası Tablosu (Aya ve Yaşa Göre)', 'bebek-cocuk-ayak-numarasi-tablosu', $kb$<p>Bebeklerin ayağı ilk yıllarda çok hızlı büyür; birkaç ay önce alınan ayakkabı bugün küçük gelebilir. Aya göre verilen numaralar yalnızca fikir verir; aynı yaştaki iki bebeğin ayağı bir numara farklı olabilir. Doğru numarayı bulmanın yolu <strong>ayağı ölçmek</strong>.</p>
<h2>Bebek ve çocuk ayağı nasıl ölçülür?</h2>
<ol><li><strong>Kâğıdı duvarın dibine koy</strong>, bebeğin topuğunu duvara değdir.</li><li><strong>Bebek ayaktaysa</strong> ayakta, değilse ayağını hafifçe kâğıda bastırarak ölç. Parmaklarını kıvırmamasına dikkat et (oyuncakla dikkatini dağıtmak işe yarar).</li><li><strong>En uzun parmağın ucunu işaretle</strong> ve duvardan işarete kadar ölç.</li><li><strong>İki ayağı da ölç</strong>, büyük olanı esas al.</li><li>Sonucu <strong>milimetre</strong> olarak yaz (ör. 11,2 cm = 112 mm).</li></ol>
<p><strong>İpuçları</strong></p>
<ul><li>Bebek uyurken ya da ağlarken ölçme; parmaklar kıvrılır, ölçü kısa çıkar.</li><li>Ayak hızlı büyüdüğü için <strong>2–3 ayda bir</strong> yeniden ölç.</li><li>Ölçü bir aralığın üst sınırına yakınsa (2 mm ya da daha az kaldıysa) <strong>bir üst bedeni</strong> seç.</li></ul>
<h2>Bebek ayak numarası tablosu</h2>
<table><thead><tr><th>Numara</th><th>Beden</th><th>Ayak uzunluğu</th><th>Yaklaşık yaş</th></tr></thead><tbody><tr><td>19</td><td>S</td><td>9,6 – 10,8 cm</td><td>0 – 8 ay</td></tr><tr><td>20</td><td>M</td><td>10,9 – 11,5 cm</td><td>8 – 12 ay</td></tr><tr><td>21,5</td><td>L</td><td>11,6 – 12,5 cm</td><td>12 – 18 ay</td></tr><tr><td>22,5</td><td>XL</td><td>12,6 – 13,5 cm</td><td>18 – 24 ay</td></tr><tr><td>24</td><td>XXL</td><td>13,6 – 14,5 cm</td><td>24 – 36 ay</td></tr><tr><td>25,5</td><td>XXXL</td><td>14,6 – 15,5 cm</td><td>36 ay ve üstü</td></tr></tbody></table>
<p><em>Tablo Attipas ilk adım ayakkabılarına aittir; yaş aralıkları ortalamadır, numarayı her zaman ölçüye göre seç. Her ürün sayfasında o ürünün tablosu ve “Numaramı bul” aracı var.</em></p>
<h2>Sık sorulan sorular</h2>
<p><strong>11 aylık bebeğin ayak numarası kaç?</strong><br>Çoğu bebek bu yaşta 20 (M) bedene uyar; bu 10,9 – 11,5 cm ayak uzunluğu demek. Ama ölçmeden alma: ölçü 11,4–11,5 cm ise ayak hızlı büyüdüğü için 21,5 (L) daha uzun süre giyilir.</p>
<p><strong>18–24 aylık bebek kaç numara giyer?</strong><br>Genelde 22,5 (XL), yani 12,6 – 13,5 cm ayak.</p>
<p><strong>Bebek ayak numarası nasıl hesaplanır?</strong><br>Yaştan hesaplamak yanıltıcıdır. Ayağı santimetre olarak ölç ve yukarıdaki tablodan karşılığını bul.</p>
<p><strong>İlk adım ayakkabısını ne zaman almalıyım?</strong><br>Bebek ayakta durmaya ve destekle adım atmaya başladığında. Evde ayakkabı şart değil; ayakkabı daha çok dışarıda ve soğuk zeminde gerekir.</p>
<p><strong>Bir numara büyük alırsam daha uzun giyer mi?</strong><br>Çok büyük ayakkabıda bebek takılabilir ve ayakkabı ayaktan çıkar. Ölçü aralığın üst sınırına yakın değilse tam numarasını al.</p>
<p><strong>Ölçtüm ama emin değilim.</strong><br>Ölçüyü bize mesajla yaz, birlikte bakalım. Numara uymazsa değişim yapıyoruz (ayrıntılar: <a href="/iade-degisim">İade ve Değişim sayfası</a>).</p>
<p>İlk adım ayakkabılarımız <a href="/magaza/ilkadim">İlkadım mağazasında</a>. Kendi numaran için: <a href="/bilgi-bankasi/ayak-olcusu-nasil-alinir">Ayak Ölçüsü Nasıl Alınır? Numara – cm Tablosu</a>.</p>$kb$, (SELECT id FROM public.kb_categories WHERE name ILIKE ANY (ARRAY['%rehber%','%ölçü%','%olcu%','%beden%','%numara%']) ORDER BY created_at LIMIT 1)
WHERE NOT EXISTS (SELECT 1 FROM public.kb_articles WHERE slug = 'bebek-cocuk-ayak-numarasi-tablosu');

SELECT slug, title FROM public.kb_articles WHERE slug IN ('ayak-olcusu-nasil-alinir', 'bebek-cocuk-ayak-numarasi-tablosu');

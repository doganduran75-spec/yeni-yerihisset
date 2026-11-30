-- Hakkımızda › "Ayakkabılarımız hakkında" sekmeleri (Malzeme / Üretim / Dayanıklılık ve bakım / Numara seçimi) — kullanıcı
-- 2026-11-30: köşeli parantezli notlar sitedeki bilgilerle dolduruldu, taslak kaldırıldı. Panelde bu sayfa hiç kaydedilmediyse
-- satır yoktur ve kodun varsayılanı (src/config/static-pages.ts) zaten yayındadır; kaydedilip notlarla taslak kaldıysa
-- burada güncellenir. Panelden ELLE yazılmış metne dokunmaz (yalnız "[Saya:" notu duruyorsa). Tekrar çalıştırmak güvenli.
UPDATE public.static_pages SET body = $t$<h2>Malzeme</h2>
<p><b>Dodura (yetişkin):</b> saya, astar ve iç taban kaplaması %100 dana derisidir. İç astar nefes alan gerçek deri olduğu için çıplak ayakla da rahatça giyilir.</p>
<p>Dış taban %100 kauçuk, 5,5 mm; esnek ve kaymaz. Ayak ile zemin arasında toplam yaklaşık 10,5 mm var: 5,5 mm kauçuk taban, 1 mm keçe, 3 mm Orthoflex iç taban (antibakteriyel, geri dönüştürülmüş malzeme, üzeri deri kaplı) ve 1 mm deri. Topuk ile burun arasında yükseklik farkı yok (0 mm).</p>
<p><b>Attipas (0–4 yaş İlkadım):</b> çorap kadar hafif ve esnek. Taban ince, düz ve kaymaz; küçük delikleri ısının ve nemin dışarı çıkmasına yardım eder. Ek dolgu ya da destek yoktur.</p>
<h2>Üretim</h2>
<p><b>Dodura</b> ayakkabılar Türkiye'de üretilir; ayakkabı, bot ve babet modelleri 36–46 numara aralığındadır.</p>
<p><b>Attipas</b>, Seul'de yürümeyi öğrenen bebeklerin hareketleri üzerine yedi yıllık bir araştırma ve geliştirme çalışmasının ardından 2011'de çıkan, tasarımı uluslararası patentli bir ilk adım ayakkabısıdır.</p>
<h2>Dayanıklılık ve bakım</h2>
<p><b>Deri (Dodura):</b> tozunu ve kirini nemli bir bezle sil, ara ara deri kremiyle besle. Islanırsa içine kâğıt koyup oda sıcaklığında kurut; kalorifer ya da saç kurutma makinesi deriyi kurutup çatlatabilir. Beyaz deri ve beyaz taban kenarı nemli bez ve deri temizleyiciyle kolayca silinir.</p>
<p><b>Botlar:</b> deri doğal yapısıyla suya dayanıklıdır ama dikişli olduğu için tamamen su geçirmez değildir; sağanak yağmurda deri koruyucu sprey öneririz.</p>
<p><b>Attipas:</b> çamaşır makinesinde hassas programda yıkanabilir, doğal havada çabuk kurur.</p>
<h2>Numara seçimi</h2>
<p>Ayağını akşam saatinde, ayakta dururken ölç: kâğıdı duvarın dibine koy, topuğun duvara değsin; en uzun parmağının ucunu işaretle ve duvardan işarete kadar ölç. İki ayağı da ölç, büyük olanı esas al.</p>
<p><b>Dodura'da</b> burun geniş olduğu için çoğu kişiye alıştığı numara olur; bir numara büyük alman gerekmez. Ölçün tablodaki aralığın üst sınırındaysa ya da ayağın genişse bir büyüğünü düşünebilirsin.</p>
<p><b>Attipas'ta</b> numara yaşa göre değil, ayak uzunluğuna göre seçilir. Çocuk ayağı hızlı büyüdüğü için 2–3 ayda bir yeniden ölç.</p>
<p>Her ürün sayfasında ölçü tablosu ve “Numaramı bul” aracı var. Olmazsa değişimde iki numara birden gönderiyoruz: <a href="/iade-degisim">iade ve değişim</a>.</p>$t$, draft = false, updated_at = now()
WHERE slug = 'hakkimizda-bilgi' AND body LIKE '%[Saya:%';
SELECT count(*) AS taslak_kalan FROM public.static_pages WHERE slug = 'hakkimizda-bilgi' AND (draft OR body LIKE '%[Saya:%');

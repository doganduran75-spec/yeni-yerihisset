// ATTIPAS VİTRİN SİTESİ — sabit metinler. Kaynak: eski attipas.com.tr yazıları (Bilimsel 7 nokta, Barefoot ilkadım ayakkabısı
// nedir, İlkadım ayakkabıları ortopedik olmalı mı — 2021) + panelde Attipas markasının "Sayfa metni". Sağlık iddiası YOK:
// "destekler / tedavi eder" yerine ayakkabının ne olduğunu anlatır; endişede uzmana yönlendirir.
// Ürün, fiyat, numara, ölçü tablosu ve SSS'nin markaya ait kısmı veritabanından gelir (data.ts) — burada yalnız rehber metinleri.

export const SEVEN_POINTS: { title: string; text: string; icon: string }[] = [
  { title: "Güvenli malzeme", text: "Toksik madde içermeyen malzemelerden üretilir.", icon: "shield" },
  { title: "Geniş parmak alanı", text: "Burun kısmı geniştir; parmaklar sıkışmadan hareket eder.", icon: "toes" },
  { title: "Nefes alan taban", text: "Tabandaki küçük kanallar ısının ve nemin dışarı çıkmasına yardım eder.", icon: "air" },
  { title: "Çorap kadar hafif", text: "19 numara yaklaşık 65 gram; giyince yalnız çorap varmış gibi hissedilir.", icon: "feather" },
  { title: "Kaymaz, esnek taban", text: "İnce taban kolayca bükülür; parke ve fayansta tutunur.", icon: "grip" },
  { title: "İçeride ve dışarıda", text: "Ev, kreş, park — günün her anında giyilebilir.", icon: "home" },
  { title: "Kolay giyilir, kolay yıkanır", text: "Çorap gibi geçirilir; çamaşır makinesinde yıkanabilir.", icon: "wash" },
];

export type Article = { slug: string; title: string; description: string; lead: string; body: string; updated: string };

export const ARTICLES: Article[] = [
  {
    slug: "barefoot",
    title: "Barefoot ilk adım ayakkabısı nedir?",
    description: "Barefoot ilk adım ayakkabısı ne demek, klasik bebek ayakkabısından farkı ne? İnce taban, geniş burun, düz taban ve hafiflik.",
    lead: "Barefoot, İngilizcede “yalınayak” demek. Barefoot ayakkabı, çıplak ayağa en yakın hissi veren ayakkabıdır: ayağı korur ama ayağın işini onun yerine yapmaya çalışmaz.",
    updated: "2026-12-14",
    body: `
<h2>Klasik bebek ayakkabısından farkı</h2>
<p>Birçok ilk adım ayakkabısı kalın, sert tabanlı, dar burunlu ve “bileği tutan” bir yapıdadır. Barefoot ilk adım ayakkabısı bunun tersini hedefler: <b>ince ve esnek taban</b>, <b>geniş burun</b>, <b>düz taban</b> (topuk ile burun arasında yükseklik farkı yok) ve <b>hafiflik</b>.</p>

<h2>İnce ve esnek taban</h2>
<p>Ayak tabanında çok sayıda sinir ucu vardır; zeminin sert mi yumuşak mı, düz mü eğimli mi olduğu bilgisi buradan gelir. Bebek emeklemeden yürümeye geçerken dengeyi bu bilgilerle öğrenir. Kalın ve yastıklı bir taban bu hissi azaltır; ince ve esnek bir taban ise zemini hissettirirken ayağı korur.</p>

<h2>Yeterli parmak alanı</h2>
<p>Parmaklar hem yukarı-aşağı hem sağa-sola rahatça hareket edebilmeli. Bu yüzden ayakkabının burnu ayağın en geniş yeri kadar geniş olmalı. Burun kısmı aynı zamanda yürüme denemelerindeki çarpmalarda ayağı korur.</p>

<h2>Düz taban, sıfır topuk farkı</h2>
<p>Topuğu yükseltilmiş ayakkabıda vücut ağırlığı öne kayar. Barefoot ayakkabıda topuk ile burun aynı yüksekliktedir; bebek yalınayakken nasıl duruyorsa ayakkabıyla da öyle durur.</p>

<h2>Kolay giyilmeli, ayaktan çıkmamalı</h2>
<p>Dar kalıp, bağcık ya da cırt cırt, giydirmeyi bebek için de anne-baba için de zorlaştırır. Attipas çorap gibi geçirilir, ayağı sarar ve çok hafif olduğu için bebeği rahatsız etmez. 19 numara yaklaşık 65 gramdır.</p>

<h2>Ne zaman giydirmeli?</h2>
<p>Güvenli bir zeminde yalınayak gezmek en doğal olanıdır. Ayakkabı; kaygan zeminde, kreşte, parkta ya da serin havada ayağı korumak için giyilir. Doğru numara yaşa göre değil, <a href="/olcu-rehberi">ayak uzunluğuna göre</a> seçilir ve 2–3 ayda bir kontrol edilmelidir.</p>
`,
  },
  {
    slug: "ortopedik-mi",
    title: "İlk adım ayakkabıları ortopedik olmalı mı?",
    description: "Ortopedik ayakkabı ne zaman gerekir, sağlıklı bir bebeğin ilk adım ayakkabısı neden ortopedik olmak zorunda değil?",
    lead: "Kısa cevap: sağlıklı bir bebeğin ilk adım ayakkabısının ortopedik olması gerekmez. Ortopedik ayakkabı, uzmanın tespit ettiği bir sorun için kişiye özel hazırlanır.",
    updated: "2026-12-14",
    body: `
<h2>Ortopedi nedir?</h2>
<p>Ortopedi, kas-iskelet sistemini ve onun doğuştan ya da sonradan ortaya çıkan sorunlarını inceleyen, önleyen ve tedavi eden tıp dalıdır.</p>

<h2>Ortopedik ayakkabı nedir?</h2>
<p>Ortopedik ayakkabı, uzmanın tespit ettiği belirli bir sorunu düzeltmek için kişinin ayak yapısına göre hazırlanan ayakkabıdır. Hazır alınan “ortopedik” etiketli bir ayakkabı, her ayağa uygun bir çözüm değildir.</p>

<h2>Bebek ayağı neden düz görünür?</h2>
<p>Bebeklerin çoğunda ayak tabanı ilk yıllarda düz görünür; ayak kemeri, çocuk ayağını kullandıkça zamanla belirginleşir. Bu dönemde ayağın serbestçe hareket edebilmesi önemlidir.</p>

<h2>Peki ne yapmalı?</h2>
<p>Doktor önermedikçe bebeğe ortopedik ayakkabı giydirmeye gerek yoktur; ince tabanlı, geniş burunlu ve esnek bir <a href="/barefoot">barefoot ilk adım ayakkabısı</a> yeterlidir. Çocuğunuzun ayağı, yürüyüşü ya da duruşu hakkında bir endişeniz varsa en doğru bilgiyi çocuk ortopedi uzmanı verir.</p>
`,
  },
];

export const ARTICLE_BY_SLUG = new Map(ARTICLES.map((a) => [a.slug, a]));

export const CARE_HTML = `
<h2>Yıkama</h2>
<ul>
<li>Attipas çamaşır makinesinde yıkanabilir. <b>Hassas / narin programı</b> ve <b>30 °C</b> öneriyoruz.</li>
<li>Tercihen bir çamaşır filesine koyun; çok kirliyse önce ılık suyla elde çalkalayın.</li>
<li>Çamaşır suyu ve ağartıcı kullanmayın.</li>
</ul>
<h2>Kurutma</h2>
<ul>
<li>Gölgede, doğal havada kurutun; çabuk kurur.</li>
<li>Kurutma makinesine, kaloriferin ya da sobanın üstüne koymayın — ısı tabanı ve kumaşı şekilden çıkarabilir.</li>
</ul>
<h2>Günlük kullanım</h2>
<ul>
<li>Islandığında içini kâğıt havluyla doldurup kurumaya bırakın.</li>
<li>Numara küçüldüğünde parmaklar öne dayanır; 2–3 ayda bir <a href="/olcu-rehberi">ölçüyü kontrol edin</a>.</li>
</ul>
`;

export const MEASURE_STEPS: string[] = [
  "Bebeğinizi bir kâğıdın üzerine ayakta durdurun (tercihen öğleden sonra; ayak gün içinde biraz büyür).",
  "Topuğun arkasını ve en uzun parmağın ucunu kâğıda işaretleyin.",
  "İki işaret arasını cetvelle ölçün — bu, ayak uzunluğudur (mm).",
  "İki ayağı da ölçün; uzun olanı esas alın.",
  "Aşağıdaki tabloda ölçünüzün düştüğü numarayı seçin. Ölçü aralığın üst sınırına yakınsa bir üst numarayı öneriyoruz.",
];

/** Markanın SSS'sine (veritabanı) eklenen satın alma soruları */
export const BUY_FAQ: { q: string; a: string }[] = [
  { q: "Attipas'ı nereden satın alabilirim?", a: "Attipas'ın Türkiye satışı yerihisset.com üzerinden yapılıyor. Bu sitedeki her modelde “Satın al” düğmesi sizi doğrudan o ürünün yerihisset.com sayfasına götürür." },
  { q: "Kargo, iade ve değişim nasıl?", a: "Sipariş, ödeme, kargo ve iade süreçlerinin hepsi yerihisset.com üzerinden yürür. Numara olmazsa 14 gün içinde ücretsiz değişim ve iade hakkınız var." },
];

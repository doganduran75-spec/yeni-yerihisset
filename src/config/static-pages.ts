// DÜZENLENEBİLİR SAYFALAR — Ayarlar › Sayfalar'dan değiştirilir (tablo: static_pages, migration 20261110000001).
// Buradakiler VARSAYILAN metinlerdir: panelde hiç kaydedilmemiş sayfa bunu gösterir; panelde "Varsayılana dön"
// bu metni geri yükler. Metinlerde yer tutucular kullanılır → künye bir yerden değişince her sayfada güncellenir
// (src/lib/static-pages.ts › fillPlaceholders).

export type StaticPageSlug = "kvkk" | "gizlilik" | "cerez-politikasi" | "mesafeli-satis" | "uyelik-sozlesmesi" | "iade-degisim" | "hakkimizda" | "hakkimizda-bilgi" | "barefoot-nedir";

export const PLACEHOLDERS: { key: string; label: string }[] = [
  { key: "marka", label: "Marka adı (YeriHisset)" },
  { key: "unvan", label: "Şirket unvanı" },
  { key: "adres", label: "Adres" },
  { key: "eposta", label: "İletişim e-postası" },
  { key: "telefon", label: "Telefon" },
  { key: "vergi_dairesi", label: "Vergi dairesi" },
  { key: "vergi_no", label: "Vergi numarası" },
  { key: "mersis", label: "MERSİS no" },
  { key: "kep", label: "KEP adresi" },
  { key: "satici_bilgileri", label: "Satıcı bilgileri listesi (unvan, adres, vergi, iletişim)" },
  { key: "deneme_gunu", label: "Değişim / iade süresi (gün)" },
  { key: "barindirma", label: "Barındırma hizmeti (sunucu)" },
  { key: "istatistik_onay", label: "İstatistik çerezi onay cümlesi (Çerez Onayı ayarına göre)" },
  { key: "cerez_tercihleri", label: "\"Çerez tercihlerini değiştir\" bağlantısı" },
];

// href: ayrı sayfası olmayan bölüm (ör. Hakkımızda'daki sekmeler) — panelde "Görüntüle" bağlantısı; hint: panelde açıklama
export const STATIC_PAGES: Record<StaticPageSlug, { title: string; intro: string; body: string; draftDefault: boolean; href?: string; hint?: string }> = {
  kvkk: {
    title: "KVKK Aydınlatma Metni",
    intro: "Kişisel verilerinizi hangi amaçla işlediğimizi, kimlerle paylaştığımızı ve haklarınızı 6698 sayılı Kişisel Verilerin Korunması Kanunu (KVKK) uyarınca aşağıda açıklıyoruz.",
    draftDefault: true,
    body: `<h2>1. Veri sorumlusu</h2>
<p>{{unvan}} ({{marka}}) — {{adres}}. E-posta: {{eposta}} · KEP: {{kep}}</p>
<h2>2. Hangi verileri, neden işliyoruz?</h2>
<table><thead><tr><th>Veri</th><th>Amaç</th><th>Hukuki sebep (KVKK md. 5)</th></tr></thead><tbody>
<tr><td>Ad soyad, e-posta, telefon, teslimat ve fatura adresi; kurumsal faturada vergi dairesi ve numarası</td><td>Üyelik, siparişin alınması, teslimatı, faturalandırılması</td><td>Sözleşmenin kurulması ve ifası; kanuni yükümlülük (fatura, tüketici mevzuatı)</td></tr>
<tr><td>Sipariş, ödeme ve iade kayıtları; iade için IBAN</td><td>Ödemenin alınması, iade ve değişim, muhasebe</td><td>Sözleşmenin ifası; kanuni yükümlülük</td></tr>
<tr><td>Mesajlarınız (site, e-posta ya da WhatsApp), değişim/iade talepleriniz, ürün yorumlarınız</td><td>Sorularınızı yanıtlamak, satış sonrası hizmet</td><td>Sözleşmenin ifası; meşru menfaat</td></tr>
<tr><td>Stok bildirimi ve talep formlarında verdiğiniz e-posta, telefon, Instagram adı, numara bilgisi</td><td>İstediğiniz ürün stoğa girince size haber vermek</td><td>Talebinizle kurulan ilişkinin ifası</td></tr>
<tr><td>E-posta adresiniz (kampanya izni verdiyseniz)</td><td>Kampanya ve yeni ürün duyuruları</td><td>Açık rızanız / ticari ileti izniniz — istediğiniz an geri alabilirsiniz</td></tr>
<tr><td>IP adresi, tarayıcı bilgisi, ziyaret edilen sayfalar</td><td>Site güvenliği, kötüye kullanımın önlenmesi, ziyaret istatistiği</td><td>Meşru menfaat; istatistik ve reklam ölçümü için çerez tercihiniz (<a href="/cerez-politikasi">Çerez Politikası</a>)</td></tr>
</tbody></table>
<p>Kart bilgileriniz sitemize kaydedilmez; ödeme sırasında doğrudan bankanın (Garanti BBVA) ya da lisanslı ödeme kuruluşu iyzico'nun güvenli ödeme sayfasına iletilir. Verileriniz site formları, e-posta ve çerezler aracılığıyla elektronik ortamda toplanır.</p>
<h2>3. Verileriniz kimlere aktarılır?</h2>
<ul>
<li><b>Kargo firmaları</b> (UPS, Sürat Kargo, Aras Kargo ve diğerleri; Basit Kargo / Kargonomi aracılığıyla) — teslimat ve iade gönderisi için.</li>
<li><b>Garanti BBVA</b> ve <b>iyzico</b> — kartlı ödemenin alınması ve iadesi için.</li>
<li><b>Muhasebe ve e-fatura hizmeti aldığımız kişi/kuruluşlar</b> — yasal kayıt ve fatura için.</li>
<li><b>Barındırma hizmeti:</b> sitemiz ve veritabanımız {{barindirma}} sunucularında tutulur. Bu aktarım KVKK md. 9 kapsamında, Kurul'un ilan ettiği standart sözleşme ile yapılır.</li>
<li><b>Google ve Meta</b> — yalnız çerezlere onay verdiyseniz, ziyaret istatistiği ve reklam ölçümü için (yurt dışında işlenir).</li>
<li><b>WhatsApp (Meta)</b> — bize WhatsApp'tan yazarsanız telefon numaranız ve mesajlarınız WhatsApp altyapısında (yurt dışında) işlenir. WhatsApp'tan yazmak isteğe bağlıdır; bize e-postayla da ulaşabilirsiniz.</li>
<li><b>Yetkili kamu kurumları</b> — yasal zorunluluk hâlinde.</li>
</ul>
<h2>4. Ne kadar süre saklıyoruz?</h2>
<p>Sipariş ve fatura kayıtlarını yasal saklama süreleri boyunca (ticari defter ve belgelerde 10 yıl, mesafeli satış kayıtlarında 3 yıl) saklarız. Kampanya izni, geri alınana kadar; ziyaret kayıtları en fazla 1 yıl tutulur. Süresi dolan veriler silinir veya anonim hâle getirilir.</p>
<h2>5. Haklarınız (KVKK md. 11)</h2>
<p>Verilerinizin işlenip işlenmediğini öğrenme, bilgi isteme, düzeltilmesini veya silinmesini isteme, aktarıldığı kişileri öğrenme, otomatik analiz sonucuna itiraz etme ve zarar hâlinde tazminat isteme haklarına sahipsiniz.</p>
<p>Başvurunuzu üyelikte kayıtlı e-posta adresinizden <b>{{eposta}}</b> adresine, yazılı olarak yukarıdaki adrese ya da KEP ile iletebilirsiniz. Başvurunuz en geç 30 gün içinde ücretsiz sonuçlandırılır.</p>`,
  },

  gizlilik: {
    title: "Gizlilik Politikası",
    intro: "{{marka}} olarak bilgilerinizi yalnız alışverişinizi tamamlamak ve size daha iyi hizmet vermek için kullanırız. Kısaca nasıl koruduğumuzu aşağıda bulabilirsiniz.",
    draftDefault: true,
    body: `<h2>Ne topluyoruz?</h2>
<p>Sipariş ve üyelik için gerekli iletişim ve adres bilgilerinizi, sipariş geçmişinizi ve bize yazdığınız mesajları. Ayrıntılı liste, amaçlar ve haklarınız <a href="/kvkk">KVKK Aydınlatma Metni</a>'nde yer alır.</p>
<h2>Ödeme güvenliği</h2>
<p>Kart bilgileriniz sitemizde saklanmaz. Kartlı ödemeler, Garanti BBVA sanal POS ya da BDDK lisanslı ödeme kuruluşu iyzico üzerinden ve 3D Secure doğrulamasıyla alınır. Sitemizle aranızdaki tüm iletişim SSL (HTTPS) ile şifrelenir.</p>
<h2>Hesabınız</h2>
<p>Şifreniz tek yönlü şifrelenerek saklanır; biz de göremeyiz. Bilgilerinizi Hesabım sayfasından güncelleyebilir, hesabınızın silinmesini {{eposta}} adresine yazarak isteyebilirsiniz.</p>
<h2>Kampanya e-postaları</h2>
<p>Kampanya e-postası yalnız izin verdiyseniz gönderilir. İzninizi Hesabım › Profil › İletişim tercihleri bölümünden ya da e-postalardaki bağlantıdan tek tıkla geri alabilirsiniz. Sipariş ve kargo bilgilendirmeleri bu izinden bağımsız olarak gönderilir.</p>
<h2>Çerezler</h2>
<p>İstatistik ve reklam ölçümü çerezleri için tercihinizi çerez penceresinden yaparsınız; reklam çerezleri (Meta, Google) yalnız onayınızla çalışır. Ayrıntılar: <a href="/cerez-politikasi">Çerez Politikası</a> · {{cerez_tercihleri}}</p>
<h2>Bilgilerinizi paylaşmıyoruz</h2>
<p>Bilgilerinizi satmayız ve kiralamayız. Yalnız siparişinizi tamamlamak için gerekli olan hizmet sağlayıcılarla (kargo, ödeme, fatura) ve yasal zorunluluk hâlinde yetkili kurumlarla paylaşırız.</p>
<h2>İletişim</h2>
<p>Gizlilikle ilgili her sorunuz için: {{eposta}}</p>`,
  },

  "cerez-politikasi": {
    title: "Çerez Politikası",
    intro: "Çerezler ve benzeri tarayıcı kayıtları, sitenin çalışmasını sağlayan ve ziyaretinizi hatırlayan küçük dosyalardır. Hangilerini neden kullandığımızı aşağıda açıklıyoruz.",
    draftDefault: true,
    body: `<h2>Kullandığımız çerezler</h2>
<table><thead><tr><th>Tür</th><th>Ne işe yarar?</th><th>Onay</th></tr></thead><tbody>
<tr><td><b>Zorunlu</b></td><td>Sepetiniz, oturum açma, çerez tercihiniz, güvenlik. Bunlar olmadan site çalışmaz.</td><td>Gerekmez</td></tr>
<tr><td><b>İşlevsel</b></td><td>Bir satış ortağımızın bağlantısıyla geldiyseniz, alışverişin ona yazılması için 30 gün saklanan kayıt; reklam bağlantısıyla geldiyseniz siparişin hangi kampanyadan geldiğinin kaydı.</td><td>Gerekmez</td></tr>
<tr><td><b>İstatistik</b></td><td>Hangi sayfaların ziyaret edildiğini anlamak: kendi ziyaret istatistiğimiz ve Google Analytics.</td><td>{{istatistik_onay}}</td></tr>
<tr><td><b>Pazarlama</b></td><td>Instagram ve Facebook reklamlarımızın sonucunu ölçmek (Meta Pixel).</td><td>Yalnız onayınızla</td></tr>
</tbody></table>
<p>Google ve Meta çerezleriyle toplanan bilgiler bu şirketlerin yurt dışındaki sunucularında işlenir. Ayrıntılar için <a href="/kvkk">KVKK Aydınlatma Metni</a>.</p>
<h2>Tercihinizi nasıl değiştirirsiniz?</h2>
<p>İlk ziyaretinizde çıkan pencereden <b>Tümünü Kabul Et</b>, <b>Reddet</b> ya da <b>Tercihler</b> ile kategori bazında seçim yapabilirsiniz; reddetmek alışverişinizi etkilemez. Kararınızı istediğiniz an değiştirmek için: {{cerez_tercihleri}}. Tarayıcınızın ayarlarından da çerezleri silebilir veya engelleyebilirsiniz.</p>
<h2>İletişim</h2>
<p>Sorularınız için: {{eposta}}</p>`,
  },

  "mesafeli-satis": {
    title: "Mesafeli Satış Sözleşmesi",
    intro: "Bu sözleşme, sitemizden verdiğiniz siparişe ilişkin hak ve yükümlülükleri 6502 sayılı Tüketicinin Korunması Hakkında Kanun ve Mesafeli Sözleşmeler Yönetmeliği uyarınca düzenler. Siparişinizi onaylamadan önce aşağıdaki Ön Bilgilendirme Formu ile birlikte okumanızı rica ederiz.",
    draftDefault: true,
    body: `<h2>1. Taraflar</h2>
<p><b>Satıcı:</b></p>
{{satici_bilgileri}}
<p><b>Alıcı:</b> Siparişi veren kişi; ad, adres ve iletişim bilgileri sipariş formunda belirttiği gibidir.</p>
<h2>2. Konu, ürün ve fiyat</h2>
<p>Sözleşmenin konusu, Alıcı'nın sitede siparişini verdiği ürünlerin satışı ve teslimidir. Ürünlerin temel nitelikleri ürün sayfasında; adet, satış fiyatı (KDV dahil), kargo ücreti, ödeme yöntemi ve teslimat adresi sipariş özetinde ve sipariş onay e-postasında yer alır. Fiyatlar sipariş anında geçerli olanlardır.</p>
<h2>3. Ödeme</h2>
<p>Ödeme kredi/banka kartı (Garanti BBVA ya da iyzico güvencesiyle, 3D Secure) veya havale/EFT ile yapılır. Havale/EFT siparişleri, ödeme 24 saat içinde hesabımıza geçmezse iptal edilir.</p>
<h2>4. Teslimat</h2>
<p>Ürünler ödemenin onaylanmasından sonra genellikle 1–3 iş günü içinde kargoya verilir; teslim süresi her hâlükârda yasal üst sınır olan 30 günü aşmaz. Teslimat, Alıcı'nın belirttiği adrese ve kişiye yapılır. Paket hasarlı gelirse lütfen kargo görevlisine tutanak tutturarak teslim almayın ve bize bildirin. Ürünü teslim süresi içinde gönderemezsek sizi bilgilendirir, isterseniz ödediğiniz tutarı 14 gün içinde iade ederiz.</p>
<h2>5. Cayma hakkı</h2>
<ul>
<li>Ürünü teslim aldığınız günden itibaren <b>14 gün</b> içinde, hiçbir gerekçe göstermeden ve cezai şart ödemeden sözleşmeden cayabilirsiniz. Teslimattan önce de cayabilirsiniz.</li>
<li>Cayma bildirimini Hesabım › Siparişlerim üzerinden, sipariş e-postalarındaki bağlantıdan ya da {{eposta}} adresine yazarak yapabilirsiniz.</li>
<li>Ürünü, bildiriminizden itibaren 14 gün içinde size ileteceğimiz iade kargo koduyla, bizim belirlediğimiz kargo firmasıyla geri gönderirsiniz. Bu durumda <b>iade kargo ücreti bize aittir.</b></li>
<li>Ödediğiniz tutar (varsa size gönderimdeki kargo ücreti dahil), cayma bildiriminizin bize ulaştığı tarihten itibaren <b>en geç 14 gün içinde</b> ödeme yaptığınız yöntemle iade edilir.</li>
<li>Ürün; kutusu, etiketi ve varsa birlikte gönderilen hediyeyle geri gönderilmelidir. Ürünü evde denemeniz hakkınızdır; ancak olağan denemenin ötesinde kullanım (ör. dışarıda ya da evde günlük kullanım) nedeniyle oluşan değer kaybından Alıcı sorumludur.</li>
<li>Kişiye özel üretilen veya kişiselleştirilen ürünlerde cayma hakkı yoktur.</li>
</ul>
<p>Değişim ve iade adımları için: <a href="/iade-degisim">İade, Değişim ve Teslimat</a>.</p>
<h2>6. Ayıplı ürün</h2>
<p>Ürün ayıplı çıkarsa 6502 sayılı Kanun'un 11. maddesindeki haklarınızı (sözleşmeden dönme, bedel indirimi, ücretsiz onarım veya ayıpsız misliyle değişim) kullanabilirsiniz. Ayıplı ürünün gönderim masrafları bize aittir.</p>
<h2>7. Uyuşmazlık</h2>
<p>Şikâyet ve itirazlarınızı öncelikle {{eposta}} adresine iletebilirsiniz. Uyuşmazlıklarda, Ticaret Bakanlığı'nca her yıl ilan edilen parasal sınırlar içinde yerleşim yerinizdeki veya işlemi yaptığınız yerdeki <b>Tüketici Hakem Heyeti</b>'ne, sınırın üzerinde <b>Tüketici Mahkemesi</b>'ne başvurabilirsiniz.</p>
<h2>8. Yürürlük</h2>
<p>Alıcı, sipariş öncesinde Ön Bilgilendirme Formu'nu ve bu sözleşmeyi okuduğunu, siparişi onaylamakla ödeme yükümlülüğü altına girdiğini kabul eder. Sözleşme sipariş onayıyla kurulur; bir örneği sipariş onay e-postasıyla Alıcı'ya iletilir ve Satıcı tarafından 3 yıl saklanır.</p>
<h2 id="on-bilgilendirme">Ön Bilgilendirme Formu</h2>
<p>Siparişinizi onaylamadan önce bilmeniz gerekenler:</p>
<h3>Satıcı</h3>
{{satici_bilgileri}}
<h3>Ürün ve fiyat</h3>
<p>Ürünün temel nitelikleri ürün sayfasında; adet, toplam fiyat (vergiler dahil), kargo ücreti ve ödeme yöntemi ödeme sayfasındaki sipariş özetinde yer alır.</p>
<h3>Teslimat</h3>
<p>Ödeme onayından sonra genellikle 1–3 iş günü içinde kargoya verilir; en geç 30 gün içinde teslim edilir.</p>
<h3>Cayma hakkı</h3>
<p>Teslimden itibaren 14 gün içinde gerekçesiz cayabilirsiniz. Bildirim: Hesabım › Siparişlerim, sipariş e-postasındaki bağlantı veya {{eposta}}. İade kargosu, bildirdiğimiz firmayla ücretsizdir; ödemeniz 14 gün içinde iade edilir.</p>
<h3>Şikâyet</h3>
<p>{{eposta}} · Tüketici Hakem Heyeti / Tüketici Mahkemesi.</p>`,
  },

  // ÜYELİK SÖZLEŞMESİ (2026-11-12): üyelik formundaki zorunlu kutu bu metne onay alır (onay anı + metnin sürümü
  // profiles.terms_* — src/lib/terms-acceptance.ts). TASLAK — avukat onayından sonra Ayarlar › Sayfalar'da "Taslak" kalkar.
  "uyelik-sozlesmesi": {
    title: "Üyelik Sözleşmesi",
    intro: "Bu sözleşme, {{marka}} sitesine üye olurken kabul ettiğiniz kullanım koşullarını düzenler. Siparişleriniz ayrıca Mesafeli Satış Sözleşmesi'ne tabidir.",
    draftDefault: true,
    body: `<h2>1. Taraflar</h2>
<p>Bu sözleşme, aşağıda bilgileri yer alan satıcı ile siteye üye olan kişi ("Üye") arasında, üyelik formundaki onay kutusunun işaretlenmesiyle elektronik ortamda kurulur.</p>
<p><b>Satıcı:</b></p>
{{satici_bilgileri}}
<h2>2. Konu</h2>
<p>Sözleşmenin konusu; Üye'nin siteden yararlanmasına, hesabını kullanmasına ve üyelikle sunulan hizmetlere (sipariş takibi, adres defteri, kuponlar, {{marka}} Kredisi, stok bildirimi, mesajlaşma) ilişkin hak ve yükümlülüklerdir.</p>
<h2>3. Üyelik</h2>
<ul>
<li>Üyelik ücretsizdir. Üye olmadan da sipariş verilebilir; üyelik sipariş takibi, adres defteri, kupon ve kredi gibi kolaylıklar sağlar.</li>
<li>Üye olmak için 18 yaşını doldurmuş ve ehliyetli olmak gerekir.</li>
<li>Üye, üyelik ve sipariş sırasında verdiği bilgilerin doğru ve güncel olduğunu kabul eder; değişiklikleri hesabından günceller. Gerçeğe aykırı bilgiden doğan sorumluluk Üye'ye aittir.</li>
<li>Şifrenin güvenliğinden Üye sorumludur; şifresini başkalarıyla paylaşmaz. Hesabın başkası tarafından kullanıldığını fark ederse şifresini değiştirir ve bize hemen bildirir.</li>
<li>Her kişi tek hesap kullanır; hesap başkasına devredilemez.</li>
</ul>
<h2>4. Üye'nin yükümlülükleri</h2>
<ul>
<li>Siteyi hukuka ve bu sözleşmeye uygun kullanmak; sitenin işleyişini bozacak, güvenliğini tehlikeye atacak girişimlerde bulunmamak.</li>
<li>Ürün yorumlarında ve mesajlarda başkalarının haklarını ihlal eden, yanıltıcı, hakaret içeren ya da reklam amaçlı içerik paylaşmamak. Yorumlar sitede adınız ve soyadınızın baş harfiyle (ör. "Ayşe K.") yayımlanır.</li>
<li>Siteye otomatik araçlarla (bot, tarayıcı yazılım vb.) toplu erişmemek, içerik ve fiyat bilgilerini izinsiz toplamamak.</li>
<li>Kupon, kredi ve kampanyaları amacına uygun kullanmak; bunları birden çok hesap açarak ya da başka yollarla kötüye kullanmamak.</li>
</ul>
<h2>5. Satıcı'nın hak ve yükümlülükleri</h2>
<ul>
<li>Satıcı, siteyi ve üyelik hizmetlerini özenle sunar; hizmetlerin kapsamını, görünümünü ve işleyişini geliştirebilir veya değiştirebilir. Bakım, güncelleme ya da teknik arıza nedeniyle site geçici olarak erişilemez olabilir; Satıcı kesintiyi en kısa sürede gidermeye çalışır. Verilmiş siparişlerden doğan haklar bu değişikliklerden etkilenmez.</li>
<li>Bu sözleşmeye aykırı kullanım, sahte bilgi veya kötüye kullanım hâlinde Satıcı hesabı askıya alabilir ya da kapatabilir; kötüye kullanımla elde edilen kupon ve krediler geri alınabilir. Kapatma, verilmiş siparişlerden doğan hakları ortadan kaldırmaz.</li>
<li>Yorumlar yayımlanmadan önce incelenebilir; kurallara uymayan içerik yayımlanmayabilir veya kaldırılabilir.</li>
</ul>
<h2>6. Siparişler, kuponlar ve {{marka}} Kredisi</h2>
<ul>
<li>Her sipariş, sipariş sırasında ayrıca onaylanan <a href="/mesafeli-satis">Mesafeli Satış Sözleşmesi ve Ön Bilgilendirme Formu</a>'na tabidir. Cayma, iade ve değişim hakları bu metinlerde ve <a href="/iade-degisim">İade ve Değişim</a> sayfasında yer alır.</li>
<li>Kupon ve {{marka}} Kredisi'nin kullanım koşulları (geçerlilik süresi, alt limit, kapsam) kupon ya da kredi tanımlanırken belirtilir. Kupon ve kredi nakde çevrilemez, başkasına devredilemez.</li>
<li>Üyelik seviyeleri (ör. Barefoot Meraklısı, Tutkunu, Gurusu) ve seviyelere özel fırsatlar sitede açıklanan koşullarla verilir; Satıcı bu koşulları ileriye dönük olarak değiştirebilir, kazanılmış ve kullanılmış haklar korunur.</li>
<li>Satış ortaklığı programına katılım ayrı koşullara tabidir.</li>
</ul>
<h2>7. Kişisel veriler ve iletişim</h2>
<p>Kişisel verileriniz <a href="/kvkk">KVKK Aydınlatma Metni</a> ve <a href="/gizlilik">Gizlilik Politikası</a>'nda açıklandığı şekilde işlenir. Sipariş, kargo ve hesap bilgilendirmeleri üyeliğin gereği olarak gönderilir. Kampanya e-postaları (ticari elektronik ileti) yalnız ayrıca izin verirseniz gönderilir; üyelik bu izne bağlı değildir. İzninizi dilediğiniz an Hesabım'dan ya da her e-postadaki "abonelikten çık" bağlantısıyla geri alabilirsiniz. Sitede kullanılan çerezler <a href="/cerez-politikasi">Çerez Politikası</a>'nda açıklanır.</p>
<h2>8. Fikri mülkiyet</h2>
<p>Sitedeki metin, görsel, logo, tasarım ve yazılımların hakları Satıcı'ya veya lisans verenlerine aittir; izin alınmadan kopyalanamaz, çoğaltılamaz ve ticari amaçla kullanılamaz.</p>
<h2>9. Sözleşmenin değiştirilmesi</h2>
<p>Satıcı bu sözleşmeyi güncelleyebilir. Güncel metin bu sayfada yayımlanır; esaslı değişiklikler Üye'ye e-postayla bildirilir. Değişiklikten sonra siteyi kullanmaya devam etmeyen Üye üyeliğini sonlandırabilir.</p>
<h2>10. Üyeliğin sona ermesi</h2>
<p>Üye, dilediği zaman Hesabım › Profil Bilgilerim › "Hesabımı Kapat" ile ya da {{eposta}} adresine yazarak üyeliğini sonlandırabilir. Hesap kapatılınca ad, telefon, adres ve e-posta bilgileri silinir ya da anonimleştirilir; yasal saklama süresi bulunan kayıtlar (sipariş, fatura) bu süre boyunca saklanır. Kullanılmamış kupon ve krediler üyelikle birlikte sona erer; kapatmadan önce kullanmanızı öneririz. Devam eden siparişlerden doğan haklar (teslimat, cayma, iade) üyelik sona erse de geçerlidir.</p>
<h2>11. Bildirimler</h2>
<p>Üye'ye yapılacak bildirimler üyelikte verdiği e-posta adresine gönderilir; Üye bu adresi güncel tutar. Üye'nin Satıcı'ya bildirimleri için bu sözleşmenin başındaki iletişim bilgileri geçerlidir.</p>
<h2>12. Mücbir sebep</h2>
<p>Doğal afet, salgın, savaş, grev, altyapı veya iletişim kesintisi gibi tarafların kontrolü dışındaki olaylar süresince tarafların yükümlülükleri askıya alınır. Bu durum Üye'nin kanundan doğan tüketici haklarını ortadan kaldırmaz.</p>
<h2>13. Kayıtlar ve delil</h2>
<p>Uyuşmazlıklarda Satıcı'nın elektronik kayıtları (sipariş, onay ve e-posta kayıtları gibi) 6100 sayılı Hukuk Muhakemeleri Kanunu'nun 193. maddesi çerçevesinde delil olarak kullanılabilir. Bu hüküm, Üye'nin kanundan doğan ispat ve başvuru haklarını sınırlamaz.</p>
<h2>14. Uyuşmazlıklar ve yürürlük</h2>
<p>Bu sözleşmeden doğan uyuşmazlıklarda Türk hukuku uygulanır. Tüketici işlemlerinde, Ticaret Bakanlığı'nca her yıl belirlenen parasal sınırlar dahilinde Üye'nin yerleşim yerindeki veya işlemin yapıldığı yerdeki Tüketici Hakem Heyeti, bu sınırları aşan durumlarda Tüketici Mahkemesi yetkilidir. Sözleşmenin bir hükmünün geçersiz sayılması diğer hükümlerini etkilemez. Sözleşme, Üye'nin üyelik formundaki onay kutusunu işaretleyerek üye olmasıyla elektronik ortamda yürürlüğe girer ve üyelik süresince geçerlidir; onaylanan metin, onay anıyla birlikte Satıcı tarafından saklanır.</p>`,
  },

  "iade-degisim": {
    title: "İade, Değişim ve Teslimat",
    intro: "Barefoot ayakkabıda doğru numara önemli; numaranızı evde deneyin. Olmazsa {{deneme_gunu}} gün içinde değişim ve iade ücretsiz.",
    draftDefault: true,
    body: `<h2>Teslimat</h2>
<ul>
<li>Siparişiniz ödeme onayından sonra genellikle <b>1–3 iş günü</b> içinde kargoya verilir; kargo takip numarası e-postanıza ve Hesabım › Siparişlerim'e gelir.</li>
<li>Kargo ücreti ve ücretsiz kargo sınırı ödeme sayfasında gösterilir.</li>
<li>Paket hasarlıysa kargo görevlisine tutanak tutturun, teslim almayın ve bize yazın; ürününüzü yeniden göndeririz.</li>
</ul>
<h2>Numaranızı evde deneyin</h2>
<p>Ürün elinize ulaştığında size bir e-posta gönderiyoruz. Ayakkabıyı evde, temiz bir zeminde giyip birkaç adım atın; ayak gün içinde biraz şiştiği için akşam bir kez daha bakın. Deneme, numarayı anlamak içindir: karar verene kadar ayakkabıyı evde de günlük olarak giymeyin, taban ve deri kısa sürede iz yapar.</p>
<h2>Değişim ve iade süresi: {{deneme_gunu}} gün</h2>
<p>Karar verince e-postadaki ya da Hesabım › Siparişlerim'deki <b>Oldu / Değişim / İade</b> düğmesine basın. Değişim ya da iade istemek için teslimattan itibaren <b>{{deneme_gunu}} gününüz</b> var. Bu süre geçtiyse de bize {{eposta}} adresinden yazın; birlikte çözelim.</p>
<h2>Değişim</h2>
<ul>
<li>Numarası olmadıysa size uygun numarayı öneririz; aynı modelin stokta olan numaraları gösterilir.</li>
<li>İstediğiniz numara stokta yoksa aynı numarada başka bir model seçebilir, stoğa girmesini bekleyebilir ya da iade edebilirsiniz.</li>
<li>Yeni ürün aynı fiyatla gönderilir; değişimde sizden ek kargo ücreti alınmaz.</li>
</ul>
<h2>İade</h2>
<ul>
<li>İade gönderimi için yöntemi siz seçersiniz: <b>UPS adresinizden alır</b> ya da <b>Sürat Kargo / Aras Kargo şubesine</b> teslim edersiniz. Size bir iade kodu gönderiyoruz; <b>iade kargosu ücretsizdir.</b></li>
<li>Ürünü kutusu, etiketi ve varsa birlikte gönderilen hediyeyle, sağlam bir pakette gönderin.</li>
<li>Evde denemek hakkınızdır; denemenin ötesinde kullanılmış (dışarıda ya da evde günlük giyilmiş, yıpranmış) ürünlerde değer kaybı iadeden düşülebilir.</li>
</ul>
<h2>Paranız ne zaman iade edilir?</h2>
<ul>
<li>İade talebiniz bize ulaştıktan sonra <b>en geç 14 gün içinde</b> ödeme yaptığınız yöntemle iade edilir.</li>
<li><b>Kartla ödemede</b> tutar kartınıza iade edilir; hesabınıza yansıması bankanıza göre birkaç gün sürebilir.</li>
<li><b>Havale/EFT'de</b> iade talebinde bildirdiğiniz IBAN'a gönderilir.</li>
<li>Siparişte <b>YeriHisset Kredisi</b> kullandıysanız o kısım kredinize geri yüklenir.</li>
<li>İndirimli bir kampanyadan aldığınız ürünlerin bir kısmını iade ederseniz ve kalan sepet kampanya koşulunu karşılamıyorsa, indirim tutarı iadeden düşülebilir.</li>
</ul>
<h2>Kusurlu ürün</h2>
<p>Üründe üretim hatası görürseniz fotoğrafıyla {{eposta}} adresine yazın; tüm masrafları biz karşılarız.</p>
<p>Yasal haklarınız ve ayrıntılar: <a href="/mesafeli-satis">Mesafeli Satış Sözleşmesi</a>. Sorularınız için: {{eposta}}</p>`,
  },

  hakkimizda: {
    title: "Hakkımızda",
    intro: "{{marka}}, ayaklarımızın yeri hissetmesi gerektiğine inanan bir barefoot (yalınayak) ayakkabı mağazası ve topluluğudur.",
    draftDefault: true,
    body: `<p>{{marka}}, 2020 yılında İstanbul'da kuruldu. O günden bu yana tek bir fikrin peşindeyiz: <b>Yeri Hisset.</b> Ayaklarımız; geniş burunlu, sıfır topuk farklı, esnek ve ince tabanlı ayakkabılarla doğal hareketine kavuştuğunda bunu bütün bedenimizde hissederiz.</p>
<h2>Ne satıyoruz?</h2>
<ul>
<li><b>Yetişkinler için Dodura</b> — Türkiye'de üretilen, deri barefoot ayakkabı ve botlar.</li>
<li><b>İlk adımlar için Attipas</b> — bebeklerin ve küçük çocukların yürümeyi öğrenirken ayaklarını özgür bırakan ilk adım ayakkabıları.</li>
</ul>
<h2>Neden barefoot?</h2>
<p>Barefoot ayakkabı; parmakların sıkışmadığı geniş bir burun, topuk ile ön ayak arasında yükseklik farkı olmayan düz bir taban ve zemini hissettiren esnek ince bir taban demektir. Ayrıntılı bilgi için <a href="/barefoot-nedir">Barefoot nedir?</a> ve <a href="/bilgi-bankasi">Bilgi Bankası</a>.</p>
<h2>Topluluğumuz</h2>
<p>Kendimizi Türkiye'nin ilk barefoot (yalınayak) topluluğu olarak görüyoruz. Doğaya, müşterilerimize ve birlikte çalıştığımız herkese saygıyı temel değerimiz sayıyoruz.</p>
<h2>Güvenle alışveriş</h2>
<ul>
<li>{{deneme_gunu}} gün içinde ücretsiz değişim ve iade — <a href="/iade-degisim">ayrıntılar</a>.</li>
<li>Kartlı ödemeler Garanti BBVA ya da iyzico güvencesiyle, 3D Secure.</li>
<li>Satışlarımız yalnız internet üzerindendir; showroom / mağazamız yoktur.</li>
</ul>
<h2>Şirket bilgileri</h2>
{{satici_bilgileri}}`,
  },

  // Hakkımızda › sekmeli "pratik bilgiler" (Origo sürdürülebilirlik sayfası gibi; kullanıcı 2026-10-18).
  // Her <h2> başlığı bir sekme olur. Taslakken sitede HİÇ görünmez → köşeli parantezli notlar müşteriye çıkmaz.
  // Bilgi uydurulmaz: köşeli parantezleri kullanıcı kendi bilgisiyle doldurur.
  "hakkimizda-bilgi": {
    title: "Ayakkabılarımız hakkında",
    intro: "Malzemeden bakıma, merak edilenler.",
    // Kullanıcı 2026-11-30: köşeli parantezli notları Claude sitedeki bilgilerle doldurdu (marka metinleri, ürün açıklamaları,
    // numara bulucu) — uydurma bilgi yok; deri kaynağı / tabaklama / tamir gibi bilinmeyenler yazılmadı. Yayında.
    draftDefault: false,
    href: "/hakkimizda",
    hint: "Hakkımızda sayfasında sekmeli bölüm — her H2 başlığı bir sekme. Taslakken sitede görünmez.",
    body: `<h2>Malzeme</h2>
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
<p><b>Dodura'da</b> burun geniş olduğu için ayakkabı ve babette çoğu kişiye alıştığı numara olur. <b>Botta</b> kalın çorap payı için bir numara büyüğünü al. Ölçün tablodaki aralığın üst sınırındaysa ya da ayağın genişse bir büyüğünü düşünebilirsin.</p>
<p><b>Attipas'ta</b> numara yaşa göre değil, ayak uzunluğuna göre seçilir. Çocuk ayağı hızlı büyüdüğü için 2–3 ayda bir yeniden ölç.</p>
<p>Her ürün sayfasında ölçü tablosu ve “Numaramı bul” aracı var. Olmazsa değişimde iki numara birden gönderiyoruz: <a href="/iade-degisim">iade ve değişim</a>.</p>`,
  },

  "barefoot-nedir": {
    title: "Barefoot Ayakkabı Nedir?",
    intro: "Barefoot (yalınayak) ayakkabı; geniş burunlu, topuk ile ön ayak arasında yükseklik farkı olmayan (sıfır drop), esnek ve ince tabanlı ayakkabıdır. Ayağı korur ama sınırlamaz: ayak, çıplak yürürken olduğu gibi doğal şeklinde hareket eder.",
    draftDefault: false,
    body: `<h2>Kısaca</h2>
<p>Barefoot ayakkabı, ayağın doğal şeklini ve hareketini taklit etmek için tasarlanmış minimal bir ayakkabıdır. Klasik ayakkabıdan dört farkı vardır: <b>geniş burun</b>, <b>sıfır topuk farkı</b>, <b>esnek taban</b> ve <b>ince taban</b>. Amaç, ayağı dış etkenlerden korurken parmakların yayılmasına, ayak kaslarının çalışmasına ve zeminin hissedilmesine izin vermektir.</p>
<h2>Barefoot ayakkabının 4 özelliği</h2>
<table><thead><tr><th>Özellik</th><th>Ne demek?</th><th>Neden önemli?</th></tr></thead><tbody>
<tr><td><b>Geniş burun</b></td><td>Ayakkabının önü, ayağın en geniş yeri olan parmak hizasında da geniştir; sivrilmez.</td><td>Parmaklar sıkışmadan yayılır, denge için doğal tabanı oluşturur.</td></tr>
<tr><td><b>Sıfır topuk farkı (zero drop)</b></td><td>Topuk ile ön ayak aynı yükseklikte, 0 mm fark.</td><td>Vücut ağırlığı ayağa doğal dağılır; duruş topukla öne itilmez.</td></tr>
<tr><td><b>Esnek taban</b></td><td>Taban elle kolayca bükülür, burkulabilir.</td><td>Ayak eklemleri ve kasları her adımda çalışır.</td></tr>
<tr><td><b>İnce taban</b></td><td>Klasik ayakkabıya göre çok daha az yastık.</td><td>Zemin hissedilir; ayak dengesini kendisi kurar.</td></tr>
</tbody></table>
<h2>Barefoot ayakkabının tabanı kaç mm olmalı?</h2>
<p>Literatürde minimal (barefoot tarzı) ayakkabıların taban kalınlığı genellikle <b>3–10 mm</b> aralığında tanımlanır; topuk farkı 0 mm'dir. Daha ince taban zemini daha çok hissettirir, biraz daha kalın taban ise şehir yüzeylerinde daha konforludur. Örneğin Dodura'da ayak ile zemin arasında toplam yaklaşık 10,5 mm vardır: 5,5 mm organik kauçuk taban, 1 mm keçe, 3 mm geri dönüştürülmüş memory foam iç taban ve 1 mm gerçek deri.</p>
<h2>Zero drop (sıfır topuk farkı) nedir?</h2>
<p>"Drop", topuk altındaki kalınlık ile ön ayak altındaki kalınlık arasındaki farktır. Spor ve günlük ayakkabılarda bu fark çoğunlukla 8–12 mm'dir; barefoot ayakkabıda <b>0 mm</b>'dir. Yani ayakkabının içinde ayak, düz bir zemindeymiş gibi durur.</p>
<h2>Bilim ne diyor?</h2>
<ul>
<li><b>Ayak kuvveti:</b> Altı ay boyunca günlük hayatta minimal ayakkabı giyen yetişkinlerde ayak kuvveti ortalama <b>%57</b> arttı (Curtis ve ark., <i>Scientific Reports</i>, 2021 — <a href="https://doi.org/10.1038/s41598-021-98070-0" target="_blank" rel="noopener">kaynak</a>).</li>
<li><b>Ayak kasları:</b> Minimal ayakkabıyla yürümek, 8 haftada ayak kaslarının boyut ve kuvvetini ayak egzersizleri kadar artırdı (Ridge ve ark., <i>Medicine &amp; Science in Sports &amp; Exercise</i>, 2019 — <a href="https://pubmed.ncbi.nlm.nih.gov/30113521/" target="_blank" rel="noopener">kaynak</a>).</li>
<li><b>Çocuklarda:</b> 2.300 çocuğun incelendiği bir çalışmada düz taban, ayakkabı giyen çocuklarda %8,6, giymeyenlerde %2,8 oranında görüldü; fark en çok kapalı burunlu ayakkabılarda belirgindi (Rao ve Joseph, <i>Journal of Bone and Joint Surgery</i>, 1992 — <a href="https://pubmed.ncbi.nlm.nih.gov/1624509/" target="_blank" rel="noopener">kaynak</a>). Bu bir ilişki göstergesidir; tek başına neden-sonuç kanıtı değildir.</li>
<li><b>Çocuk ayakkabısı önerisi:</b> Çocuk ortopedisi uzmanı Lynn Staheli'nin derlemesine göre ayağın en iyi gelişimi yalınayak ortamda olur; çocuk ayakkabısı "yalınayak modeli" esas alınarak seçilmelidir (<i>Pediatrics</i>, 1991).</li>
</ul>
<h2>Barefoot'a nasıl geçilir?</h2>
<p>Ayak kasları yıllarca destekli ayakkabıya alıştıysa geçişi yavaş yapın. Araştırmacıların önerisi: günde yaklaşık <b>2.500 adımla</b> başlayıp her hafta kademeli artırmak. İlk haftalarda evde ve kısa yürüyüşlerde giyin, ayak ya da baldırda yorgunluk hissederseniz bir gün ara verin. Ayak, diz veya bel ağrınız, diyabet ya da dolaşım sorununuz varsa geçişten önce hekiminize veya fizyoterapistinize danışın.</p>
<h2>Çocuklar için barefoot</h2>
<p>Bebekler yürümeyi öğrenirken ayaklarıyla zemini hissetmeye ihtiyaç duyar. İlk adım ayakkabısında esnek, ince ve kaymaz bir taban; parmakları sıkmayan geniş bir burun ve hafiflik aranır. Çocuk ayağı hızlı büyüdüğü için numara 2–3 ayda bir kontrol edilmelidir.</p>
<h2>Doğru numara nasıl seçilir?</h2>
<p>Akşam saatinde, ayakta dururken ayağınızı topuktan en uzun parmağa kadar ölçün. Barefoot ayakkabıda burun geniş olduğu için çoğu kişiye alıştığı numara olur. Ürün sayfalarında her numaranın ayak uzunluğu ve "Numaramı bul" aracı var. Olmazsa {{deneme_gunu}} gün içinde ücretsiz değişim ve iade: <a href="/iade-degisim">ayrıntılar</a>.</p>
<h2>Sık sorulan sorular</h2>
<h3>Barefoot ayakkabı her gün giyilir mi?</h3>
<p>Evet; geçiş dönemini tamamladıktan sonra günlük kullanım için tasarlanmıştır. Başlangıçta süreyi kademeli artırmanız önerilir.</p>
<h3>Barefoot ayakkabı ortopedik ayakkabı mı?</h3>
<p>Hayır. Ortopedik ayakkabı ayağı destekleyip yönlendirir; barefoot ayakkabı ise destek eklemez, ayağın kendi kas ve eklemleriyle çalışmasına alan bırakır. Tıbbi bir sorununuz varsa hekiminizin önerisini izleyin.</p>
<h3>Taş ve sert zeminde acıtır mı?</h3>
<p>Taban ince ama koruyucudur; zemini hissedersiniz, keskin cisimlere karşı korunursunuz. Alışma döneminde sert ve engebeli zeminlerde daha dikkatli yürüyün.</p>
<h3>Kışın giyilir mi?</h3>
<p>Evet. Deri barefoot bot ve ayakkabılar kışın da giyilir; soğuk havalarda yün çorapla kullanabilirsiniz.</p>
<h3>Hangi numarayı almalıyım?</h3>
<p>Genellikle alıştığınız numarayı. Ayak uzunluğunuzu ölçüp ürün sayfasındaki tabloya bakın; arada kalırsanız bize yazın, birlikte seçelim ({{eposta}}).</p>
<p>Daha fazlası için: <a href="/bilgi-bankasi">Bilgi Bankası</a> · <a href="/magaza">Barefoot ayakkabılar</a></p>`,
  },
};

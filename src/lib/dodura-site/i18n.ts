// DODURA VİTRİN SİTESİ — Türkçe / İngilizce metinler. Türkçe kökte (/), İngilizce /en altında.
// Sağlık iddiası YOK ("destekler / tedavi eder" yerine ayakkabının ne olduğunu anlatır). Teknik değerler src/config/product-specs.ts ile aynı.
import type { ModelKey } from "./data";

export type Lang = "tr" | "en";

export const MODEL_SLUG: Record<Lang, Record<ModelKey, string>> = {
  tr: { ayakkabi: "ayakkabi", bot: "bot", babet: "babet" },
  en: { ayakkabi: "shoe", bot: "boot", babet: "ballet-flat" },
};

// Trendyol bağlantısı (kullanıcı 2026-12-20: "trendyolda o ürüne gitmesi yeterli, hatta dodura markasına gitmesi bile yeterli").
// Markanın Trendyol sayfa adresi gelene kadar Trendyol araması; DODURA_TRENDYOL_URL ile sunucudan da değiştirilebilir.
export const TRENDYOL_URL = process.env.DODURA_TRENDYOL_URL || "https://www.trendyol.com/sr?q=dodura";

export const PATHS = {
  home: { tr: "/", en: "/en" },
  partner: { tr: "/satis-ortakligi", en: "/en/become-a-retailer" },
  model: (lang: Lang, k: ModelKey) => `${lang === "en" ? "/en" : ""}/model/${MODEL_SLUG[lang][k]}`,
};

export const MODEL_TEXT: Record<Lang, Record<ModelKey, { name: string; short: string; lead: string; weight: string; note?: string }>> = {
  tr: {
    ayakkabi: {
      name: "Barefoot Ayakkabı", short: "Ayakkabı",
      lead: "Her gün için. Sıfır topuk farkı, geniş burun ve esnek kauçuk taban; içi ve dışı gerçek deri.",
      weight: "250 g (42 numara, tek ayak)",
    },
    bot: {
      name: "Barefoot Bot", short: "Bot",
      lead: "Soğuk ve yağışlı günler için bilekte deri bot. Aynı düz ve esnek taban, aynı geniş burun.",
      weight: "298 g (42 numara, tek ayak)",
      note: "Botlar kalın çorapla giyilir: alıştığınız numaranın bir büyüğünü seçmenizi öneririz.",
    },
    babet: {
      name: "Barefoot Babet", short: "Babet",
      lead: "En hafif Dodura. Yaz için, ofis için, şehir için; ayakta değil, ayağınızda olduğunu unutursunuz.",
      weight: "180 g (42 numara, tek ayak)",
    },
  },
  en: {
    ayakkabi: {
      name: "Barefoot Shoe", short: "Shoe",
      lead: "For every day. Zero drop, a wide toe box and a flexible rubber sole; genuine leather inside and out.",
      weight: "250 g (EU 42, single shoe)",
    },
    bot: {
      name: "Barefoot Boot", short: "Boot",
      lead: "An ankle-high leather boot for cold and wet days. The same flat, flexible sole and the same roomy toe box.",
      weight: "298 g (EU 42, single shoe)",
      note: "Boots are worn with thick socks: we suggest one size up from your usual size.",
    },
    babet: {
      name: "Barefoot Ballet Flat", short: "Ballet flat",
      lead: "The lightest Dodura. For summer, the office and the city — light enough to forget you are wearing it.",
      weight: "180 g (EU 42, single shoe)",
    },
  },
};

export const SPECS: Record<Lang, [string, string][]> = {
  tr: [
    ["Üretim", "İstanbul — el yapımı"],
    ["Dış yüz ve astar", "%100 gerçek deri (içi ve dışı)"],
    ["Taban", "5,5 mm organik kauçuk"],
    ["Ara katman", "1 mm keçe"],
    ["İç taban", "3 mm Orthoflex (geri dönüştürülmüş memory foam) + 1 mm gerçek deri"],
    ["Ayak ile zemin arası", "toplam ~10,5 mm"],
    ["Topuk farkı (drop)", "0 mm — topuk ve ön ayak aynı yükseklikte"],
    ["Kalıp", "Normal genişlik; parmak alanı klasik ayakkabılara göre geniş"],
  ],
  en: [
    ["Made in", "Istanbul, Türkiye — handmade"],
    ["Upper and lining", "100% genuine leather (inside and out)"],
    ["Outsole", "5.5 mm organic rubber"],
    ["Midlayer", "1 mm felt"],
    ["Insole", "3 mm Orthoflex (recycled memory foam) + 1 mm genuine leather"],
    ["Stack height", "~10.5 mm in total"],
    ["Heel-to-toe drop", "0 mm — heel and forefoot at the same height"],
    ["Fit", "Regular width; a roomier toe box than classic shoes"],
  ],
};

export const POINTS: Record<Lang, { icon: string; title: string; text: string }[]> = {
  tr: [
    { icon: "level", title: "Sıfır topuk farkı", text: "Topuk ve ön ayak aynı yükseklikte (0 mm). Yalınayak nasıl duruyorsanız öyle durursunuz." },
    { icon: "toes", title: "Geniş parmak alanı", text: "Burun, ayağın en geniş yeri kadar geniş; parmaklar sıkışmadan yayılır." },
    { icon: "flex", title: "Esnek, ince taban", text: "5,5 mm organik kauçuk taban kolayca bükülür, zemini hissettirir." },
    { icon: "leaf", title: "İçi dışı gerçek deri", text: "Dış yüz, astar ve iç taban gerçek deri; ayak nefes alır, deri zamanla ayağa uyar." },
    { icon: "hand", title: "İstanbul'da el yapımı", text: "Her çift İstanbul'daki atölyede, elde, tek tek üretilir." },
    { icon: "feather", title: "Hafif", text: "Babet 180 g, ayakkabı 250 g, bot 298 g (42 numara, tek ayak)." },
  ],
  en: [
    { icon: "level", title: "Zero drop", text: "Heel and forefoot sit at the same height (0 mm) — you stand just as you would barefoot." },
    { icon: "toes", title: "Wide toe box", text: "As wide as the widest part of your foot, so your toes can spread out." },
    { icon: "flex", title: "Thin, flexible sole", text: "A 5.5 mm organic rubber sole that bends easily and lets you feel the ground." },
    { icon: "leaf", title: "Leather inside and out", text: "Upper, lining and insole are genuine leather: breathable, and it shapes to your foot over time." },
    { icon: "hand", title: "Handmade in Istanbul", text: "Every pair is made by hand, one by one, in our workshop in Istanbul." },
    { icon: "feather", title: "Light", text: "Ballet flat 180 g, shoe 250 g, boot 298 g (EU 42, single shoe)." },
  ],
};

export const T = {
  tr: {
    htmlLang: "tr", ogLocale: "tr_TR", skip: "İçeriğe geç",
    nav: { models: "Modeller", partner: "Satış ortaklığı", buy: "Satın al", menu: "Menü" },
    langName: "Türkçe", other: "EN", otherLabel: "English",
    siteTitle: "Dodura — İstanbul'da el yapımı barefoot deri ayakkabı",
    siteDesc: "Dodura: İstanbul'da elde üretilen, içi dışı gerçek deri barefoot ayakkabı, bot ve babet. Sıfır topuk farkı, geniş burun, esnek kauçuk taban.",
    heroEyebrow: "İstanbul'da el yapımı · barefoot",
    heroTitle: "Ayağınıza <em>yer açan</em> deri ayakkabı",
    heroLead: "Sıfır topuk farkı, geniş burun, ince ve esnek taban. İçi ve dışı gerçek deri; her çift İstanbul'daki atölyede elde yapılır.",
    seeModels: "Modelleri gör", buyAt: "Satın al",
    modelsTitle: "Modeller", modelsSub: "Bir modele dokunun: renkleri ve numaraları görün, beğendiğinizi yerihisset.com'dan alın.",
    colors: (n: number) => `${n} renk`, from: (p: string) => `tavsiye fiyat ${p}`,
    whyTitle: "Neden Dodura?", whySub: "Ayağın işini onun yerine yapmaya çalışmayan, onu sıkmayan ayakkabı.",
    numbers: [["0 mm", "topuk farkı"], ["5,5 mm", "kauçuk taban"], ["%100", "gerçek deri"], ["36–46", "numara"]] as [string, string][],
    aboutTitle: "Dodura",
    aboutFallback: "Dodura, İstanbul'da el yapımı üretilen deri barefoot ayakkabı markasıdır. Ayakkabı, bot ve babet modelleri; sıfır topuk farkı, geniş burun ve 5,5 mm esnek kauçuk tabanla yapılır.",
    partnerBandTitle: "Ürünlerimizi satmak ister misiniz?",
    partnerBandText: "Mağazanızda, online sitenizde ya da kendi ülkenizde Dodura satmak isterseniz bize yazın.",
    partnerBandBtn: "Başvuru formu",
    home: "Ana sayfa",
    color: "Renk", sizes: "Numaralar", footCm: "· altında ayak uzunluğu (cm)", soldOut: "tükendi", inStock: "stokta", allSoldOut: "Bu renk şu an tükendi",
    pickSize: "Numaranızı seçin",
    buyBtn: "yerihisset.com'da satın al", buyBtnSize: "{n} numara — yerihisset.com'da satın al", seeBtn: "yerihisset.com'da gör",
    buyNote: "Seçtiğiniz numara yerihisset.com'da seçili açılır. Trendyol'dan alırken numarayı Trendyol'da seçersiniz.",
    priceNote: "Tavsiye edilen satış fiyatı",
    reviewsTitle: "Müşteri yorumları", ratings: (n: number) => `${n} değerlendirme`, comments: (n: number) => `${n} yorum`,
    reviewsNote: "", reviewSiteBadge: "yerihisset.com müşterisi", replyTitle: "Dodura yanıtı", reviewAnon: "Müşteri",
    whereTitle: "Nereden alınır?",
    yhSub: "Resmî satış noktası · 14 gün içinde ücretsiz değişim / iade",
    tyBtn: "Trendyol'da gör", tySub: "Dodura mağazamız Trendyol'da",
    badgeYh: "Resmî satış noktası: yerihisset.com", badgeTy: "Trendyol'da da satıyoruz",
    whereHomeSub: "Dodura'yı iki yerden alabilirsiniz; hangisi size kolaysa.",
    yhCard: "Resmî satış noktamız. Numara seçimi, hızlı kargo, 14 gün içinde ücretsiz değişim ve iade.",
    tyCard: "Trendyol'u tercih ediyorsanız Dodura ürünleri orada da satışta.",
    specsTitle: "Teknik bilgiler", weight: "Ağırlık",
    sizeTitle: "Ölçü tablosu", sizeHead: ["Numara", "Ayak uzunluğu"],
    sizeHint: "Ayağınızı topuktan en uzun parmağın ucuna kadar ölçün; ölçünün düştüğü numarayı seçin.",
    otherModels: "Diğer modeller",
    gallery: "Ürün görselleri", image: "görsel",
    partner: {
      title: "Ürünlerimizi satmak ister misiniz?",
      metaDesc: "Dodura barefoot deri ayakkabıları mağazanızda, online sitenizde ya da ülkenizde satmak için başvurun.",
      lead: "Mağazanızda, online sitenizde, pazaryeri hesabınızda ya da kendi ülkenizde Dodura satmak isterseniz formu doldurun; başvurunuzu okuyup size dönelim.",
      points: [
        ["El yapımı, gerçek deri", "İstanbul'da elde üretilen, içi dışı gerçek deri barefoot ayakkabı, bot ve babet."],
        ["Renk ve numara seçeneği", "{models} model, {colors} renk, 36–46 numara aralığı."],
        ["Hazır ürün bilgisi", "Ürün fotoğrafları, teknik bilgiler ve ölçü tablosu hazır."],
        ["Türkiye ve yurt dışı", "Yurt içindeki mağazalardan da, yurt dışındaki satıcılardan da başvuru alıyoruz."],
      ] as [string, string][],
      formTitle: "Başvuru formu",
      f: { name: "Ad soyad", company: "Firma / mağaza adı", email: "E-posta", phone: "Telefon", city: "Şehir / ülke", channel: "Nasıl satıyorsunuz?", web: "Web sitesi ya da Instagram", message: "Mesajınız", optional: "isteğe bağlı" },
      channels: ["Fiziki mağaza", "Online mağaza / web sitesi", "Pazaryeri (Trendyol, Amazon…)", "Distribütör / ithalatçı", "Diğer"],
      send: "Başvuruyu gönder", sending: "Gönderiliyor…",
      ok: "Teşekkürler, başvurunuz bize ulaştı. En kısa sürede e-posta ya da telefonla dönüyoruz.",
      err: "Gönderilemedi. Lütfen biraz sonra tekrar deneyin ya da e-postayla yazın.",
      privacy: "Bilgileriniz yalnız bu başvuruya dönmek için kullanılır.",
      orMail: "Dilerseniz doğrudan e-posta da gönderebilirsiniz:",
    },
    footBlurb: "İstanbul'da el yapımı barefoot deri ayakkabı. Türkiye'de satış ve destek: yerihisset.com.",
    footModels: "Modeller", footShop: "Satış ve destek", footContact: "İletişim",
    footShopLinks: [["Satın al (yerihisset.com)", "/magaza/dodura"], ["İade ve değişim", "/iade-degisim"], ["Gizlilik", "/gizlilik"]] as [string, string][],
    footLegal: "Bu sitede çerez kullanılmaz; satın alma işlemleri yerihisset.com'da yapılır.",
    notFound: "Sayfa bulunamadı", notFoundLead: "Aradığınız sayfa taşınmış ya da kaldırılmış olabilir.", maintenance: "Kısa bir bakım arası",
  },
  en: {
    htmlLang: "en", ogLocale: "en_US", skip: "Skip to content",
    nav: { models: "Models", partner: "Become a retailer", buy: "Buy", menu: "Menu" },
    langName: "English", other: "TR", otherLabel: "Türkçe",
    siteTitle: "Dodura — Handmade barefoot leather shoes from Istanbul",
    siteDesc: "Dodura: barefoot shoes, boots and ballet flats handmade in Istanbul from genuine leather inside and out. Zero drop, wide toe box, flexible rubber sole.",
    heroEyebrow: "Handmade in Istanbul · barefoot",
    heroTitle: "Leather shoes that <em>make room</em> for your feet",
    heroLead: "Zero drop, a wide toe box and a thin, flexible sole. Genuine leather inside and out; every pair is made by hand in our Istanbul workshop.",
    seeModels: "See the models", buyAt: "Buy",
    modelsTitle: "Models", modelsSub: "Tap a model to see its colours and sizes, then buy the one you like on yerihisset.com.",
    colors: (n: number) => `${n} colour${n === 1 ? "" : "s"}`, from: (p: string) => `recommended price ${p}`,
    whyTitle: "Why Dodura?", whySub: "A shoe that doesn't squeeze your foot or try to do its job for it.",
    numbers: [["0 mm", "drop"], ["5.5 mm", "rubber sole"], ["100%", "genuine leather"], ["EU 36–46", "sizes"]] as [string, string][],
    aboutTitle: "Dodura",
    aboutFallback: "Dodura is a barefoot leather shoe brand handmade in Istanbul, Türkiye. Our shoes, boots and ballet flats share the same idea: zero drop, a wide toe box and a 5.5 mm flexible rubber sole, with genuine leather inside and out.",
    partnerBandTitle: "Would you like to sell our products?",
    partnerBandText: "If you'd like to sell Dodura in your shop, your online store or your country, get in touch.",
    partnerBandBtn: "Application form",
    home: "Home",
    color: "Colour", sizes: "Sizes (EU)", footCm: "· foot length below (cm)", soldOut: "sold out", inStock: "in stock", allSoldOut: "This colour is currently sold out",
    pickSize: "Choose your size",
    buyBtn: "Buy on yerihisset.com", buyBtnSize: "Size {n} — buy on yerihisset.com", seeBtn: "View on yerihisset.com",
    buyNote: "Your chosen size opens pre-selected on yerihisset.com, our official store in Türkiye (site in Turkish). Ordering from abroad? Write to us.",
    priceNote: "Recommended retail price",
    reviewsTitle: "Customer reviews", ratings: (n: number) => `${n} rating${n === 1 ? "" : "s"}`, comments: (n: number) => `${n} review${n === 1 ? "" : "s"}`,
    reviewsNote: "Reviews are shown in their original language (Turkish).", reviewSiteBadge: "yerihisset.com customer", replyTitle: "Reply from Dodura", reviewAnon: "Customer",
    whereTitle: "Where to buy",
    yhSub: "Official store · free exchanges and returns within 14 days",
    tyBtn: "View on Trendyol", tySub: "Our Dodura store on Trendyol",
    badgeYh: "Official store: yerihisset.com", badgeTy: "Also sold on Trendyol",
    whereHomeSub: "You can buy Dodura in two places — whichever suits you.",
    yhCard: "Our official store: size selection, fast shipping, free exchanges and returns within 14 days.",
    tyCard: "If you prefer Trendyol, Dodura is on sale there too.",
    specsTitle: "Specifications", weight: "Weight",
    sizeTitle: "Size chart", sizeHead: ["Size (EU)", "Foot length"],
    sizeHint: "Measure your foot from the heel to the tip of the longest toe and pick the size your length falls into.",
    otherModels: "Other models",
    gallery: "Product images", image: "image",
    partner: {
      title: "Would you like to sell our products?",
      metaDesc: "Apply to sell Dodura handmade barefoot leather shoes in your shop, online store or country.",
      lead: "If you'd like to sell Dodura in your shop, online store, marketplace account or in your country, fill in the form — we read every application and get back to you.",
      points: [
        ["Handmade, genuine leather", "Barefoot shoes, boots and ballet flats made by hand in Istanbul, leather inside and out."],
        ["Colours and sizes", "{models} models, {colors} colours, EU sizes 36–46."],
        ["Ready product content", "Product photos, specifications and a size chart are ready to use."],
        ["Türkiye and abroad", "We welcome applications from shops in Türkiye and from retailers and distributors abroad."],
      ] as [string, string][],
      formTitle: "Application form",
      f: { name: "Full name", company: "Company / shop name", email: "Email", phone: "Phone", city: "City / country", channel: "How do you sell?", web: "Website or Instagram", message: "Your message", optional: "optional" },
      channels: ["Physical shop", "Online store / website", "Marketplace (Amazon, Etsy…)", "Distributor / importer", "Other"],
      send: "Send application", sending: "Sending…",
      ok: "Thank you — we've received your application and will get back to you by email or phone soon.",
      err: "Couldn't send. Please try again in a moment, or write to us by email.",
      privacy: "Your details are used only to reply to this application.",
      orMail: "You can also email us directly:",
    },
    footBlurb: "Barefoot leather shoes handmade in Istanbul. Sales and support in Türkiye: yerihisset.com.",
    footModels: "Models", footShop: "Shop and support", footContact: "Contact",
    footShopLinks: [["Buy (yerihisset.com)", "/magaza/dodura"], ["Returns and exchanges", "/iade-degisim"], ["Privacy", "/gizlilik"]] as [string, string][],
    footLegal: "This site uses no cookies; purchases are made on yerihisset.com.",
    notFound: "Page not found", notFoundLead: "The page you're looking for may have moved or been removed.", maintenance: "A short maintenance break",
  },
};
export type Texts = (typeof T)["tr"];

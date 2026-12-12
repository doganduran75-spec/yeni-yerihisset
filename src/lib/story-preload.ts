// HİKÂYE GÖRSELİNİ ERKEN İNDİR (kullanıcı 2026-12-03, site kontrolü: telefonda LCP 4,5 sn, "LCP request discovery" hatası).
// Telefonda ilk ziyarette tam ekran prensip hikâyesi açılır; ekrandaki en büyük şey onun görseli — ama <img> ancak sayfa
// kodu yüklenip hikâye açılınca oluşuyordu. Bu küçük satır içi betik HTML okunurken çalışır ve hikâyeyi GÖRECEK
// ziyaretçi için (PrincipleStories'in aynı koşulları) ilk görseli yüksek öncelikle indirmeye başlar. Reklamdan / kampanyadan
// gelen, daha önce gören, bilgisayardaki ziyaretçide hiçbir şey yapmaz (boşuna indirme yok).
// Aynı src + srcset + sizes (optimizedImg "100vw") → tarayıcı hikâye açılınca dosyayı yeniden indirmez.
import type { HomeContent } from "@/config/homeContent";
import { optimizedImg } from "@/lib/principle-image";

export const STORIES_SEEN_KEY = "yh:stories-seen";
export const STORY_AD_PARAMS = ["gclid", "gbraid", "wbraid", "fbclid", "ttclid", "msclkid"];
/** HİKÂYE TESTİ (kullanıcı 2026-12-06: "hikâyeyi görenle görmeyenin gezinmesini ölçelim"): hikâyeyi görecek ilk ziyaretçinin
 *  hikâyeyi görme olasılığı. Görmeyen yarı "görüldü" kaydına x:… yazılır (bir daha da açılmaz), gören g:… —
 *  track.ts bu grubu ilk oturuma "story_ab" adımı olarak ekler → İstatistik › Excel › Hikâye testi. Test bitince 1 yap.
 *  2026-12-12 TEST BİTTİ, HERKESE AÇIK (kullanıcı: "hikayeyi herkese açalım"; 7 gün: gören 16 → sepete ekleyen %18,8,
 *  8,1 sayfa; görmeyen 19 → %5,3, 4,0 sayfa). 1 = ilk ziyaretçinin hepsi görür (Math.random() hiçbir zaman ≥ 1 değil). */
export const STORY_AB_SHARE = 1;
/** Hikâye açılana kadar siteyi örten sınıf (<html>; globals.css) */
export const STORY_WAIT_CLASS = "yh-story-wait";

type P = HomeContent["principles"] & { storiesEnabled?: boolean; storyFullscreen?: boolean };

/** Hikâyenin ilk görseli (PrincipleStories ile aynı seçim: tam ekranda dik görsel önce, değilse yatay görsel önce) */
export function firstStoryImage(principles: P): string | null {
  if (!principles?.storiesEnabled) return null;
  const it = (principles.items || []).find((x) => x.show && x.title);
  if (!it) return null;
  const full = !!principles.storyFullscreen;
  const t = (it as { imageTall?: string }).imageTall;
  return (full ? t || it.image : it.image || t) || null;
}

/** JSON + "<" kaçışı (panelden gelen adres </script> ile betiği kıramasın) */
const j = (v: unknown) => JSON.stringify(v).replace(/</g, "\\u003c");

/** Satır içi betik metni (yoksa null). Değerler JSON ile kaçışlı. */
export function storyPreloadScript(principles: P): string | null {
  const src = firstStoryImage(principles);
  if (!src) return null;
  const o = optimizedImg(src, "100vw");
  return `(function(){try{var q=new URLSearchParams(location.search);if(q.get("hikaye")!=="1"){`
    + `if(innerWidth>=768||localStorage.getItem(${j(STORIES_SEEN_KEY)}))return;`
    + `var a=${j(STORY_AD_PARAMS)};for(var i=0;i<a.length;i++)if(q.has(a[i]))return;`
    + `var k=Array.from(q.keys());for(var j=0;j<k.length;j++)if(k[j].indexOf("utm_")===0)return;`
    + `if(matchMedia("(prefers-reduced-motion: reduce)").matches)return;`
    // Hikâye testi: yazı-tura; gösterilmeyecekse örtü / ön-indirme yok, grup kaydı yazılır (PrincipleStories okur)
    + `if(Math.random()>=${j(STORY_AB_SHARE)}){localStorage.setItem(${j(STORIES_SEEN_KEY)},"x:"+Date.now());return;}window.__yhStoryAb="g";}`
    // HİKÂYE ÖNCE (kullanıcı 2026-12-06: "site açılırken arka planda websitesi gözüküyor, sonra 1. prensip yükleniyor"):
    // hikâyeyi görecek ziyaretçide site, hikâye açılana kadar düz zeminle örtülür (globals.css html.yh-story-wait).
    // Örtüyü PrincipleStories hikâye ekrana gelince kaldırır; bir şey ters giderse 8 sn sonra kendiliğinden kalkar.
    + `var h=document.documentElement;h.classList.add(${j(STORY_WAIT_CLASS)});setTimeout(function(){h.classList.remove(${j(STORY_WAIT_CLASS)})},8000);`
    + `var l=document.createElement("link");l.rel="preload";l.as="image";l.setAttribute("fetchpriority","high");`
    + `l.href=${j(o.src)};`
    + (o.srcSet ? `l.setAttribute("imagesrcset",${j(o.srcSet)});l.setAttribute("imagesizes",${j(o.sizes || "100vw")});` : "")
    + `document.head.appendChild(l);}catch(e){}})();`;
}

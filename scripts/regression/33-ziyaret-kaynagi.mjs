// ZİYARET KAYNAĞI (kullanıcı 2026-11-30, canlının ilk haftasının istatistiği): 91 ziyaretin 90'ında "geldiği site" ve "giriş
// sayfası" boştu, hepsi "doğrudan" görünüyordu. Sebep: ilk sayfada çerez modu henüz bilinmediği için kaynak yakalanmıyor,
// yeni oturum açılınca da siliniyordu. Artık sayfa yüklenişinin giriş sayfası + geldiği site ilk anda alınır, yeni oturum
// açılınca hemen yazılır; sunucu ilk kayıtta boş kalanı sonraki gönderimde doldurur.
import { readFileSync } from "node:fs";

const rd = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

export default {
  name: "Ziyaret kaynağı: geldiği site + giriş sayfası",
  async run(t) {
    await t.part("Toplayıcı (tarayıcı)", async () => {
      const tr = rd("src/lib/track.ts");
      const trackFn = tr.slice(tr.indexOf("export function track("));
      t.add(/function snapshotLoad\(\)/.test(tr) && /\nsnapshotLoad\(\);/.test(tr) && /bootstrapped = false;\s*\n\s*bootstrapSession\(\);/.test(tr)
        && /first \? \(loadLanding as string\)/.test(tr) && /first \? loadRef : ""/.test(tr)
        && trackFn.indexOf("getSessionId();") < trackFn.indexOf("bootstrapSession();")
        && /getSessionId\(\);\s*\n\s*bootstrapSession\(\); \/\/ ilk sayfada mod geç/.test(tr) ? "ok" : "fail",
        "Giriş sayfası + geldiği site sayfa yüklenince alınır; yeni oturumda silinip kaybolmaz");
    });
    await t.part("Sunucu", async () => {
      const rt = rd("src/app/api/track/route.ts");
      t.add(/if \(!existing\.data\.landing_path && body\?\.landing_path\) upd\.landing_path/.test(rt) && /if \(!existing\.data\.referrer && body\?\.referrer\) upd\.referrer/.test(rt) ? "ok" : "fail",
        "İlk kayıtta boş kalan giriş sayfası / geldiği site sonraki gönderimde dolar");
      if (!t.SB_URL || typeof t.one !== "function") return;
      let sid = null;
      try { sid = t.one("SELECT gen_random_uuid()"); } catch { return; } // yerel çalıştırma (veritabanı yok)
      const UA = { "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36" };
      const ev = () => [{ type: "page_view", path: "/regresyon-test", ts: Date.now() }];
      await t.api("/api/track", { headers: UA, body: { session_id: sid, cs: "1", events: ev() } });
      await t.api("/api/track", { headers: UA, body: { session_id: sid, cs: "1", landing_path: "/regresyon-test", referrer: "https://www.google.com/", events: ev() } });
      const got = t.one(`SELECT coalesce(landing_path, '') || ' · ' || coalesce(referrer, '') FROM public.analytics_sessions WHERE session_id = ${t.lit(sid)}`);
      t.sql(`DELETE FROM public.analytics_sessions WHERE session_id = ${t.lit(sid)}`);
      t.add(got === "/regresyon-test · https://www.google.com/" ? "ok" : "fail", "Uçtan uca: boş açılan oturuma giriş sayfası + Google sonradan yazıldı", String(got));
    });
  },
};

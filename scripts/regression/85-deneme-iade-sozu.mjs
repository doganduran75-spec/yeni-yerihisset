// "14 GÜN EVDE DENE" SÖZÜ YOK (kullanıcı 2026-12-24: "ayakkabı evde dahi kullanılsa 14 günde deforme olmaya başlar …
// 14 gün içinde iade etmesi tamam, evde denemesi tamam ama birleştirmiyor olmamız gerekiyor").
import { readFileSync, readdirSync, statSync } from "node:fs";

const root = new URL("../../", import.meta.url);
const rd = (p) => readFileSync(new URL(p, root), "utf8").replace(/\r\n/g, "\n");
const MERGED = /(14|\$\{TRIAL_DAYS\}|\{\{deneme_gunu\}\}) gün(lük)? evde den/i;
const walk = (d) => readdirSync(new URL(d, root)).flatMap((f) => (statSync(new URL(`${d}/${f}`, root)).isDirectory() ? walk(`${d}/${f}`) : [`${d}/${f}`]));

export default {
  name: "Evde deneme ile 14 günlük iade hakkı ayrı söyleniyor",
  async run(t) {
    await t.part("Kod", async () => {
      const bad = walk("src").filter((f) => /\.tsx?$/.test(f) && MERGED.test(rd(f)));
      t.add(!bad.length ? "ok" : "fail", "Hiçbir metinde “14 gün evde dene” yok", bad.join(", "));
      const sp = rd("src/config/static-pages.ts");
      t.add(/<h2>Numaranızı evde deneyin<\/h2>/.test(sp) && /<h2>Değişim ve iade süresi: \{\{deneme_gunu\}\} gün<\/h2>/.test(sp) ? "ok" : "fail", "İade sayfasında deneme ve iade süresi ayrı başlık");
      const af = rd("src/lib/after-sale.ts");
      t.add(!/birkaç gün evde/.test(af) && /evde de günlük giyme/.test(af) ? "ok" : "fail", "Teslim e-postası günlerce giymeye çağırmıyor");
    });
    await t.part("Kayıtlı metinler", async () => {
      const n = t.one(`SELECT (SELECT count(*) FROM public.season_pages WHERE intro ~* 'gün evde dene')
        + (SELECT count(*) FROM public.static_pages WHERE coalesce(intro,'') || body ~* 'gün evde dene')
        + (SELECT count(*) FROM public.email_templates WHERE body_html ~* 'gün evde dene')`);
      t.add(String(n) === "0" ? "ok" : "fail", "Panelde kayıtlı sayfa / sezon / e-posta metinlerinde birleşik söz yok", `${n} kayıt`);
    });
    await t.part("Canlı sayfalar", async () => {
      const pages = ["/", "/magaza", "/magaza/yetiskin", "/sezon", "/iade-degisim", "/hakkimizda"];
      const res = await Promise.all(pages.map(async (p) => { const r = await fetch(`${t.APP}${p}`); return { p, ok: r.ok, bad: /14(<!-- -->)? gün evde den/i.test(await r.text()) }; }));
      const bad = res.filter((x) => !x.ok || x.bad).map((x) => x.p);
      t.add(!bad.length ? "ok" : "fail", "Açılan sayfalarda birleşik söz yok", bad.join(", "));
    });
  },
};

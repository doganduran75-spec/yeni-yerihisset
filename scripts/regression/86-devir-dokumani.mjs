// DEVİR DOKÜMANI GÜNCEL Mİ (kullanıcı 2026-12-24: başka bir yazılımcı dokümana bakıp sorunu çözebilsin). Doküman sessizce
// eskimesin: adı geçen dosyalar duruyor, her ortam değişkeni ve zamanlanmış iş yazılı, root crontab gece yedeğinde.
import { readFileSync, readdirSync, existsSync, statSync } from "node:fs";

const root = new URL("../../", import.meta.url);
const rd = (p) => readFileSync(new URL(p, root), "utf8").replace(/\r\n/g, "\n");
const walk = (d) => readdirSync(new URL(d, root)).flatMap((f) => (statSync(new URL(`${d}/${f}`, root)).isDirectory() ? walk(`${d}/${f}`) : [`${d}/${f}`]));
const DOCS = ["README.md", "docs/MIMARI.md", "docs/RUNBOOK.md", "docs/ERISIM-LISTESI.md"];
// Next / test / betik içi değişkenler: sunucuda elle girilmez
const INTERNAL = new Set(["NODE_ENV", "PORT", "NEXT_RUNTIME", "NEXT_DIST_DIR", "NEXT_DEPLOYMENT_ID", "APP_URL", "DB_CONTAINER", "SKIP_FUNCTIONAL"]);

export default {
  name: "Devir dokümanı kodla uyumlu",
  async run(t) {
    await t.part("Doküman", async () => {
      const text = Object.fromEntries(DOCS.map((d) => [d, rd(d)]));
      const all = Object.values(text).join("\n");
      const paths = new Set([...all.matchAll(/(?<![\w/.-])((?:src|scripts|supabase|docs)\/[\w./-]*[\w])/g)].map((m) => m[1]));
      const gone = [...paths].filter((p) => !p.endsWith("/DOSYA.sql") && !existsSync(new URL(p, root)));
      t.add(!gone.length ? "ok" : "fail", "Adı geçen dosya ve klasörler duruyor", gone.join(", "));

      const env = new Set(walk("src").filter((f) => /\.tsx?$/.test(f)).flatMap((f) => [...rd(f).matchAll(/process\.env\.([A-Z0-9_]+)/g)].map((m) => m[1])));
      for (const m of rd("src/lib/garanti.ts").matchAll(/\bGARANTI_(?:MODE|MERCHANT_ID|TERMINAL_ID|STORE_KEY|[A-Z]+_PASSWORD)\b/g)) env.add(m[0]);
      const missing = [...env].filter((k) => !INTERNAL.has(k) && !text["docs/MIMARI.md"].includes(`\`${k}\``));
      t.add(!missing.length ? "ok" : "fail", "Her ortam değişkeni MIMARI.md'de yazılı", missing.join(", "));

      const jobs = readdirSync(new URL("src/app/api/cron", root)).filter((j) => !text["docs/MIMARI.md"].includes(`/api/cron/${j}`));
      t.add(!jobs.length ? "ok" : "fail", "Her zamanlanmış iş MIMARI.md'de yazılı", jobs.join(", "));

      const leak = /eyJ[A-Za-z0-9_-]{20,}|\b[a-f0-9]{32,}\b|sb_secret_/.test(all);
      t.add(!leak ? "ok" : "fail", "Dokümanda şifre / anahtar yok");
    });
    await t.part("Yedek", async () => {
      const b = rd("scripts/db-backup.sh");
      t.add(/^for p in[\s\S]*?\/var\/spool\/cron\/crontabs\/root[\s\S]*?; do$/m.test(b) && b.includes("/root/.yh-cron-header") ? "ok" : "fail", "Zamanlanmış işler (root crontab) gece yedeğine giriyor");
    });
  },
};

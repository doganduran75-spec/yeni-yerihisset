// SUNUCU BELLEĞİ: VERİTABANI İSTEMCİSİ (kullanıcı 2026-12-12, iş listesi c-site-bellek-artisi: site süreçlerinin belleği
// ziyaretçi yokken de saatte ~60 MB artıyordu). supabase-js sunucuda her createClient'ta hiç durmayan 30 sn'lik oturum
// yenileme zamanlayıcısı açıyordu; her sayfa / API / dakikalık cron yeni istemci açınca istemciler birikiyordu. Artık sunucuda
// tek paylaşılan istemci (anon + servis), yenileme kapalı. Sunucu kodunda doğrudan createClient açılırsa bu test yakalar.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const rd = (p) => readFileSync(join(ROOT, p), "utf8").replace(/\r\n/g, "\n");

function walk(dir, out = []) {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(n)) out.push(p);
  }
  return out;
}

export default {
  name: "Sunucu belleği: paylaşılan veritabanı istemcisi",
  async run(t) {
    await t.part("Kod", async () => {
      const srv = rd("src/lib/supabase-server.ts"), adm = rd("src/lib/supabase-admin.ts");
      t.add(/autoRefreshToken: false/.test(srv) && /if \(!anon\) anon = createClient/.test(srv) && /if \(admin\) return admin;/.test(adm) && /auth: SERVER_AUTH/.test(adm) ? "ok" : "fail",
        "Sunucu istemcileri tek örnek, oturum yenileme zamanlayıcısı kapalı");
      // Sunucu kodu ("use client" olmayan) doğrudan createClient açmasın — izinli: paylaşılan yardımcılar + tarayıcı istemcisi
      const allow = new Set(["src/lib/supabase-server.ts", "src/lib/supabase-admin.ts", "src/lib/supabase.ts"]);
      const bad = [];
      for (const f of walk(join(ROOT, "src"))) {
        const rel = f.slice(ROOT.length).replace(/\\/g, "/");
        if (allow.has(rel)) continue;
        const s = readFileSync(f, "utf8");
        if (/^\s*["']use client["']/.test(s)) continue;
        for (const m of s.matchAll(/\bcreateClient\s*(<[^>]*>)?\s*\(([\s\S]{0,400}?)\)\s*;/g)) {
          if (!/SERVER_AUTH|autoRefreshToken:\s*false/.test(m[2])) bad.push(rel);
        }
      }
      t.add(bad.length ? "fail" : "ok", "Sunucu kodunda yenileme zamanlayıcılı istemci açılmıyor", [...new Set(bad)].join(", "));
      t.add(/docker logs --tail/.test(rd("scripts/rest-usage.sh")) ? "ok" : "fail", "Veritabanı istek dağılımı betiği (scripts/rest-usage.sh) var");
    });
  },
};

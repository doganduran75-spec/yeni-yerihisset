// PARAŞÜT GELEN E-FATURALAR — KALDIRILDI (kullanıcı 2026-12-01): Paraşüt destek "Webhook özelliği mevcut Temel paket
// kapsamında sunulmadığı… deneme veya test amacıyla da açılamamaktadır" dedi → bildirim (webhook) olmadan gelen fatura
// alınamıyor (Paraşüt'te liste ucu yok). Menü, sayfa, pano satırı, bildirim adresi ve saatlik iş kaldırıldı.
// MIG 20261198 tabloları (parasut_inbound_*) boş ve dışarıya kapalı olarak kalır — veri yok, silmek gereksiz risk.
import { existsSync, readFileSync } from "node:fs";

const url = (p) => new URL(`../../${p}`, import.meta.url);
const rd = (p) => readFileSync(url(p), "utf8");

export default {
  name: "Paraşüt gelen e-fatura (kaldırıldı)",
  async run(t) {
    await t.part("Gelen e-faturalar kaldırıldı", async () => {
      const gone = ["src/lib/parasut-inbound.ts", "src/app/api/parasut/webhook/route.ts", "src/app/admin/parasut/gelen/page.tsx"].filter((p) => existsSync(url(p)));
      const layout = rd("src/app/admin/layout.tsx"), dash = rd("src/app/admin/page.tsx");
      const api = rd("src/app/api/admin/parasut/route.ts"), cron = rd("src/app/api/cron/marketplace-sync/route.ts");
      const left = [
        /parasut\/gelen/.test(layout) && "menü", /parasut_inbound|parasut\/gelen/.test(dash) && "pano",
        /inbound_|parasut-inbound/.test(api) && "yönetici API", /parasut-inbound/.test(cron) && "saatlik iş",
      ].filter(Boolean);
      t.add(!gone.length && !left.length ? "ok" : "fail", "Menüde / panoda “Gelen e-faturalar” yok; sayfa, bildirim adresi ve saatlik iş kaldırıldı", [...gone, ...left].join(", "));

      t.add(/\nrm -rf \.next\/types \.next\/dev\n/.test(rd("scripts/deploy.sh").replace(/\r/g, "")) ? "ok" : "fail",
        "Deploy eski sürümün tip dosyalarını temizliyor (silinen sayfa yeni build'i düşürmez)");

      const hook = await t.api("/api/parasut/webhook", { body: { resource: "inbound_e_invoice", action: "create", data: { data: { id: "1" } } } });
      t.add(hook.status === 404 || hook.status === 405 ? "ok" : "warn", "Paraşüt bildirim adresi artık yok (deploy sonrası 404)", `HTTP ${hook.status}`);

      const closed = t.one(`SELECT NOT has_table_privilege('anon', 'public.parasut_inbound_invoices', 'SELECT')
        AND NOT has_table_privilege('anon', 'public.parasut_inbound_rules', 'SELECT')
        AND NOT has_table_privilege('authenticated', 'public.parasut_inbound_rules', 'SELECT')
        AND NOT has_table_privilege('authenticated', 'public.parasut_inbound_invoices', 'INSERT')`) === "t";
      t.add(closed ? "ok" : "fail", "Kalan boş tablolar dışarıya kapalı");
    });
  },
};

// DEPLOY ANINDA ESKİ SÜRÜM ÖNBELLEKTE (2026-12-02 gözlemi, iş listesi c-deploy-eski-sayfa): süreçler sırayla yenilenirken
// eski süreç ana sayfayı yeni klasöre eski sürüm kimliğiyle yazabiliyordu. deploy.sh geçişten sonra ana sayfaların
// sürüm kimliğine bakar; eskiyse süre dolunca bir kez çağırıp yeni süreçle yeniden ürettirir.
import { readFileSync } from "node:fs";

export default {
  name: "Deploy sonrası eski sürüm önbellek denetimi",
  async run(t) {
    await t.part("Kod", async () => {
      const ds = readFileSync(new URL("../../scripts/deploy.sh", import.meta.url), "utf8").replace(/\r\n/g, "\n");
      const i = ds.indexOf("pm2 startOrReload"), j = ds.indexOf("dpl_of() {");
      t.add(j > i && /if \[ -n "\$d" \] && \[ "\$d" != "\$NEXT_DEPLOYMENT_ID" \]; then STALE=/.test(ds) && /sleep 62/.test(ds) ? "ok" : "fail",
        "deploy.sh: geçişten sonra sayfaların sürüm kimliği denetlenir, eskiyse yeniden ürettirilir");
    });
    await t.part("Canlı", async () => {
      let fileId = "";
      try { fileId = readFileSync(new URL("../../.deployment-id", import.meta.url), "utf8").trim(); } catch { /* yerel */ }
      if (!fileId) { t.add("ok", "Sürüm kimliği dosyası yok (yerel) — atlandı"); return; }
      const stale = [];
      for (const p of ["/", "/magaza", "/sezon"]) {
        const r = await fetch(`${t.APP}${p}`, { signal: AbortSignal.timeout(30000) }).then((x) => x.text()).catch(() => "");
        const d = (/data-dpl-id="([^"]+)"/.exec(r) || [])[1];
        if (d && d !== fileId) stale.push(`${p} (${d})`);
      }
      t.add(stale.length ? "warn" : "ok", "Ana sayfalar yeni sürümle", stale.length ? `eski: ${stale.join(", ")}` : "");
    });
  },
};

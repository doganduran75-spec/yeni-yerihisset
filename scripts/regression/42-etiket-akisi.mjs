// ETİKET AKIŞI (kullanıcı 2026-12-01: "ülkiye kurban sipariş vermiş, sonra iptal edilmiş ama etiketleri yok … iptal edilmiş
// dahi olsa etiketleri olması gerekiyordu"; "bir kişi hem barefoot tutkunu hem meraklısı olabiliyor mu"; "eski site etiketine
// çok gerek yok"). MIG 20261215:
//  - Kategori / Marka / Numara etiketleri HER siparişten (ödenmemiş / iptal dahil); seviyeler yine yalnız ödenmiş siparişten.
//  - Üyeler listesinde yalnız en yüksek seviye (Guru > Tutkun > Meraklı); veri değişmedi (seviyeler üst üste).
//  - "Eski site" rozeti listede yok; veri + Kaynak süzgeci duruyor. "Misafir" (şifresiz hesap) durumu değişmedi.
// Ödenmemiş siparişte etiket verildiğinin canlı denemesi: 10-siparis-akisi.mjs (Satış sonrası).
import { readFileSync } from "node:fs";

const rd = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

export default {
  name: "Etiket akışı (ilgi etiketleri + seviye gösterimi)",
  async run(t) {
    await t.part("Kural", async () => {
      const mig = rd("supabase/migrations/20261215000001_interest_tags_all_orders.sql");
      const fn = mig.slice(mig.indexOf("FUNCTION public.refresh_member_interest_tags"), mig.indexOf("REVOKE ALL ON FUNCTION public.refresh_member_interest_tags"));
      t.add(/WHERE o\.user_id IS NOT NULL\s*\n\s*AND \(p_user_ids IS NULL/.test(fn) && !/payment_status/.test(fn) ? "ok" : "fail",
        "İlgi etiketleri ödeme / iptal durumuna bakmıyor");
      const auto = mig.slice(mig.indexOf("FUNCTION public.refresh_member_auto_tags"), mig.indexOf("REVOKE ALL ON FUNCTION public.refresh_member_auto_tags"));
      t.add((auto.match(/payment_status IN \('paid', 'partial_refund'\) AND o\.status <> 'cancelled'/g) || []).length >= 3 && /n_tags := public\.refresh_member_interest_tags/.test(auto) ? "ok" : "fail",
        "Seviyeler (Meraklı / Tutkun / Guru) yine yalnız ödenmiş, iptal edilmemiş siparişten");
      t.add(/AFTER INSERT ON public\.order_items\s*\n\s*REFERENCING NEW TABLE AS new_items/.test(mig) && /OLD\.user_id IS DISTINCT FROM NEW\.user_id THEN\s*\n\s*PERFORM public\.refresh_member_interest_tags/.test(mig) ? "ok" : "fail",
        "Sipariş kalemi yazılınca ve sipariş başka hesaba bağlanınca (misafir → üye) etiketler tazeleniyor");
      if (t.one) {
        const v = t.one("SELECT EXISTS(SELECT 1 FROM pg_trigger WHERE tgname = 'trg_order_items_interest_tags')");
        t.add(v === "t" ? "ok" : "warn", "Veritabanında kalem tetikleyicisi kurulu", v === "t" ? "" : "MIG 20261215 uygulanmamış");
      }
    });

    await t.part("Üyeler listesi", async () => {
      const pg = rd("src/app/admin/members/page.tsx");
      t.add(/const TIER_ORDER = \["guru", "mudavim", "musteri"\]/.test(pg) && /owned\.filter\(r => !TIER_ORDER\.includes\(r\.slug\) \|\| r\.slug === topTier\)/.test(pg) ? "ok" : "fail",
        "Listede yalnız en yüksek seviye rozeti (Guru > Tutkun > Meraklı)");
      t.add(!/\? "Attipas" : "Eski site"/.test(pg) && /value="legacy">Eski siteden aktarılan/.test(pg) && /member\.account_state === "guest"/.test(pg) ? "ok" : "fail",
        "“Eski site” rozeti listede yok, Kaynak süzgeci ve Misafir durumu duruyor");
    });
  },
};

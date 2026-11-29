// (1) MESAJ "CEVAPLAMAYA GEREK YOK" (kullanıcı 2026-11-29: "müşteriye tekrar cevap yazmayacağım senaryo olabilir"):
//     orders.messages_no_reply_at (MIG 20261207); pano sayacı + Mesajlar ekranı aynı kural (src/lib/message-threads.ts);
//     müşteri sonra yeniden yazarsa konuşma yine cevap bekler.
// (2) HESABIM bölümleri KAPALI açılır (kullanıcı 2026-11-29); ?tab=orders bağlantısı Siparişlerim'i açar; kapalı başlıkta
//     süren sipariş sayısı.
import { readFileSync } from "node:fs";

const rd = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

export default {
  name: "Mesaj: cevaplamaya gerek yok · Hesabım kapalı açılır",
  async run(t) {
    await t.part("Kural: cevap bekliyor mu", async () => {
      let m = null;
      try { m = await import(new URL("../../src/lib/message-threads.ts", import.meta.url)); } catch { /* eski Node */ }
      if (!m) { t.add("warn", "Kural denenemedi", "Node TS yükleyemedi"); return; }
      const at = "2026-11-29T10:00:00Z";
      const ok = m.needsReply({ last_role: "user", last_at: at, no_reply_at: null })
        && !m.needsReply({ last_role: "admin", last_at: at, no_reply_at: null })
        && !m.needsReply({ last_role: "user", last_at: at, no_reply_at: "2026-11-29T10:05:00Z" })
        && m.needsReply({ last_role: "user", last_at: at, no_reply_at: "2026-11-29T09:00:00Z" })
        && m.closedWithoutReply({ last_role: "user", last_at: at, no_reply_at: "2026-11-29T10:05:00Z" })
        && !m.closedWithoutReply({ last_role: "admin", last_at: at, no_reply_at: "2026-11-29T10:05:00Z" });
      t.add(ok ? "ok" : "fail", "Son mesaj müşterideyse cevap bekler; “gerek yok” denince beklemez; müşteri sonra yazarsa yine bekler");
    });

    await t.part("Ekranlar", async () => {
      const pg = rd("src/app/admin/messages/page.tsx"), dash = rd("src/app/admin/page.tsx");
      t.add(/data-msg-no-reply\b/.test(pg) && /data-msg-no-reply-undo/.test(pg) && /messages_no_reply_at: at/.test(pg)
        && /threads\.filter\(\(t\) => needsReply\(t\)\)/.test(pg) && !/t\.last_role === "user"\)\.length/.test(pg) ? "ok" : "fail",
        "Mesajlar: “Cevaplamaya gerek yok” + geri al; sekme sayısı aynı kuralla");
      t.add(/needsReply\(\{ last_role: m\.sender_role, last_at: m\.created_at, no_reply_at: noReplyAt\.get\(m\.order_id\) \}\)/.test(dash)
        && !/filter\(\(m\) => m\.sender_role === 'user'\)\.length/.test(dash) ? "ok" : "fail", "Pano: “Cevaplanacak mesaj” gerek yok denenleri saymaz");
      const ac = rd("src/app/account/page.tsx");
      t.add(/case "orders": return "orders";\s*\n\s*default: return null;/.test(ac) && /badge=\{activeOrderBadge\(orders\)\}/.test(ac) ? "ok" : "fail",
        "Hesabım: bölümler kapalı açılır (?tab=orders Siparişlerim'i açar), başlıkta süren sipariş sayısı");
      const ah = rd("src/components/account/AccountHeader.tsx");
      t.add(/<AccountHeader /.test(ac) && /href="\/" className=\{item\} data-account-home/.test(ah) && /href="\/sepet"/.test(ah) && /data-account-signout/.test(ah) && /Ana Sayfa/.test(ah) ? "ok" : "fail",
        "Hesabım üst çubuğu: yazılı Ana Sayfa (ev) · Sepet (adet) · Çıkış");
    });
  },
};

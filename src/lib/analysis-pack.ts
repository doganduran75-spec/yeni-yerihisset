/* eslint-disable @typescript-eslint/no-explicit-any */
// ANALİZ PAKETİ (kullanıcı 2026-12-01): "amacın süreci yakın takip etmek. ziyaretçi artışı olduğunda sitenin nasıl reaksiyon
// verdiğini ve anomalileri tespit etmek … 3 günlük ziyaretçi verisi ve 3 günlük sistem verisini bir kerede çek ve analiz et".
// Ziyaretçi (analytics), sunucu ölçümleri (server_health_runs), site hataları, giden e-postalar, siparişler ve form bot
// engelleri TEK düz metinde, saat saat yan yana. Pano › Sunucu Sağlığı › "Analiz paketi" → Claude'a yapıştırılır.
// SAF modül (import yok; regresyon Node'da doğrudan yükler) — veriyi /api/admin/analysis-pack toplar.
// Kişisel veri en aza: isim / e-posta yok (üye = "üye-ab12" takma adı), IP son bölümü gizli.

export type PackEvent = { t: string; type: string; path: string | null; meta?: any };
export type PackSession = {
  start: string; source: string; campaign: string | null; device: string | null; ip: string | null; landing: string | null;
  member: string | null; admin: boolean; bot: boolean; events: PackEvent[];
};
export type PackPoint = {
  t: string; cpu: number | null; mem: number | null; disk: number | null; issues: string[];
  cpu1?: number | null; swapMb?: number | null; appMb?: number | null; restarts?: number | null; respSec?: number | null; deploying?: boolean;
};
export type PackInput = {
  from: string; to: string; days: number;
  sessions: PackSession[]; points: PackPoint[];
  errors: { t: string; kind: string; path: string | null; message: string | null }[];
  emails: { t: string; kind: string; status: string }[];
  orders: { t: string; number: string | null; channel: string | null; status: string | null; payment: string | null; total: number }[];
  botBlocks: { t: string; endpoint: string }[];
  /** SATIŞ = SİPARİŞ (kullanıcı 2026-12-19): sitemizden ödenmiş siparişler, kaynağıyla (src/lib/order-sales.ts buildSales).
   *  Verilmezse (eski çağrı) satış ziyaret yolculuğundaki "satın alma" adımından sayılır. */
  sales?: { t: string; total: number; source: string; campaign: string | null; tracked: boolean }[];
  /** Kampanya izni (2026-12-12, izin artırma — 10 gün sonra karşılaştırma): şu anki toplam + dönem içi değişiklikler kaynağıyla */
  consent?: { granted: number; members: number; log: { t: string; granted: boolean; source: string }[] };
};

// İzin kaynağı → ekran adı (src/lib/marketing-consent.ts ConsentSource)
const CONSENT_SRC: Record<string, string> = {
  signup: "kayıt", checkout: "ödeme", set_password: "şifre belirleme", account: "Hesabım (alttaki kutu)", account_card: "Hesabım kartı",
  coupons: "Kuponlarım", cart: "sepet", order_done: "sipariş tamam", welcome_email: "hoş geldin e-postası", order_email: "sipariş e-postası",
  email_link: "e-posta bağlantısı", admin: "panel",
};

// Türkiye UTC+3 (2016'dan beri yaz saati yok) — sunucu / tarayıcı saat diliminden bağımsız
const tr = (iso: string) => new Date(new Date(iso).getTime() + 3 * 3600_000);
const p2 = (n: number) => String(n).padStart(2, "0");
export const dayKey = (iso: string) => { const d = tr(iso); return `${p2(d.getUTCDate())}.${p2(d.getUTCMonth() + 1)}`; };
export const hourKey = (iso: string) => `${dayKey(iso)} ${p2(tr(iso).getUTCHours())}`;
const hm = (iso: string) => { const d = tr(iso); return `${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}`; };
const dhm = (iso: string) => `${dayKey(iso)} ${hm(iso)}`;

const CART = new Set(["add_to_cart", "quick_buy"]);
const CHECKOUT = new Set(["begin_checkout", "checkout_step"]);
export const ERROR_LABEL: Record<string, string> = {
  checkout: "Ödeme başlatılamadı", payment_failed: "Kart ödemesi başarısız", payment_unmatched: "Ödeme alındı, sipariş bulunamadı",
  crash: "Sayfa çöktü", server: "Sunucu hatası", stock: "Stok", after_sale: "İade / değişim", other: "Diğer",
};

/** "/products/dodura-barefoot-ayakkabi-premium-deri-siyah-siyah?x" → "ü:ayakkabi-siyah-siyah" (yol satırı kısa kalsın) */
export function shortPath(p: string | null | undefined): string {
  let s = String(p || "").split("?")[0] || "/";
  if (s.startsWith("/products/")) s = "ü:" + s.slice(10).replace(/^dodura-barefoot-/, "").replace(/-premium(-mat)?-deri/, "").replace(/-ddr[a-z0-9]+$/, "");
  return s.length > 40 ? s.slice(0, 40) + "…" : s;
}
/** IP'nin son bölümünü gizle: 88.228.182.197 → 88.228.182.x · IPv6 ilk 3 grup */
export function maskIp(ip: string | null | undefined): string {
  const s = String(ip || "");
  if (!s) return "—";
  if (s.includes(".")) return s.split(".").slice(0, 3).join(".") + ".x";
  return s.split(":").slice(0, 3).join(":") + ":…";
}

const avg = (a: number[]) => (a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) : null);
const max = (a: number[]) => (a.length ? Math.max(...a) : null);
const nums = (a: (number | null | undefined)[]) => a.filter((v): v is number => typeof v === "number" && Number.isFinite(v));
const tl = (n: number) => `₺${Math.round(n).toLocaleString("tr-TR")}`;

/** Dağıtım / yeniden başlama anları: "dağıtım sürüyor" ölçümü, bellekte ani düşüş (≥8 puan) ya da yeniden başlama sayısının artması */
export function detectRestarts(points: PackPoint[]): { t: string; why: string }[] {
  const out: { t: string; why: string }[] = [];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    const why: string[] = [];
    if (b.deploying) why.push("dağıtım sürüyor");
    // Saat başı / çeyrek dışı ölçüm = deploy.sh ya da server-update.sh bitince alınan ara ölçüm (cron yalnız :00 :15 :30 :45)
    if (tr(b.t).getUTCMinutes() % 15 !== 0) why.push("ara ölçüm (dağıtım / güncelleme sonrası)");
    if (a.mem != null && b.mem != null && a.mem - b.mem >= 8) why.push(`bellek %${a.mem}→%${b.mem}`);
    if (a.restarts != null && b.restarts != null && b.restarts !== a.restarts) why.push(`yeniden başlama ${a.restarts}→${b.restarts}`);
    if (why.length) out.push({ t: b.t, why: why.join(", ") });
  }
  return out;
}

export function buildAnalysisPack(d: PackInput): string {
  const human = d.sessions.filter((s) => !s.bot && !s.admin);
  const bots = d.sessions.filter((s) => s.bot && !s.admin);
  const admins = d.sessions.filter((s) => s.admin);
  const has = (s: PackSession, set: Set<string>) => s.events.some((e) => set.has(e.type));
  const buys = (s: PackSession) => s.events.filter((e) => e.type === "purchase");
  const bounce = (s: PackSession) => s.events.filter((e) => e.type === "page_view").length <= 1 && !has(s, CART);
  const restarts = detectRestarts(d.points);
  // Satış: siparişlerden (çerezi reddedenin satışı da) — yoksa yolculuktaki satın alma adımı
  const sales = d.sales ?? human.flatMap((s) => buys(s).map((e) => ({ t: e.t, total: Number(e.meta?.value || 0), source: s.source, campaign: s.campaign, tracked: true })));
  const srcKey = (source: string, campaign: string | null) => `${source}${campaign ? " · " + campaign : ""}`;

  const L: string[] = [];
  L.push(`YeriHisset — ANALİZ PAKETİ · son ${d.days} gün (${dhm(d.from)} – ${dhm(d.to)}, saat TR)`);
  L.push("Açıklama: ziyaret = insan oturumu (bot ve yönetici oturumları hariç, ayrıca sayıldı) · işlemci = 15 dk yük ortalaması / 4 çekirdek (1dk = son 1 dakika)");
  L.push("bellek = kullanılan RAM % · site MB = site süreçlerinin toplam belleği (her süreç 1 GB'ı aşarsa kendiliğinden yeniden başlar) · yanıt = ana sayfanın sunucu içinden açılma süresi");
  L.push("e-posta = kuyruktan giden toplu / kampanya / hoş geldin e-postaları (sipariş e-postaları kuyruğa girmez) · tek sayfa = 1 sayfa görüp sepete eklemeden çıkan");
  L.push("satış / ciro = sitemizden verilmiş, ödemesi alınmış, iptal edilmemiş siparişler (tutar − iade); çerezi reddedenin satışı da sayılır — ziyaret kaydı yoksa kaynak siparişin reklam bilgisinden ya da \"kaynak bilinmiyor\" · sepete / ödemeye geçen yalnız izinli ziyaretlerde görünür");

  // ── 1. Günlük özet ──
  const days = [...new Set([...d.sessions.map((s) => dayKey(s.start)), ...d.points.map((p) => dayKey(p.t)), ...(d.sales || []).map((x) => dayKey(x.t))])].sort((a, b) => {
    const [da, ma] = a.split(".").map(Number), [db, mb] = b.split(".").map(Number); return ma - mb || da - db;
  });
  L.push("", "## 1. GÜNLÜK ÖZET", "gün | ziyaret | üye | tek sayfa | sepete ekleyen | ödemeye geçen | satış | ciro | bot oturum | yönetici oturum | e-posta giden | site hatası | form bot engeli | sipariş (site/pazaryeri) | işlemci ort/en | bellek ort/en | yanıt en sn | dağıtım");
  for (const day of days) {
    const hs = human.filter((s) => dayKey(s.start) === day);
    const pts = d.points.filter((p) => dayKey(p.t) === day);
    const ords = d.orders.filter((o) => dayKey(o.t) === day);
    const site = ords.filter((o) => (o.channel || "site") === "site").length;
    const ds = sales.filter((x) => dayKey(x.t) === day);
    const rev = ds.reduce((a, x) => a + x.total, 0);
    L.push([day, hs.length, hs.filter((s) => s.member).length, hs.filter(bounce).length, hs.filter((s) => has(s, CART)).length,
      hs.filter((s) => has(s, CHECKOUT)).length, ds.length, tl(rev),
      bots.filter((s) => dayKey(s.start) === day).length, admins.filter((s) => dayKey(s.start) === day).length,
      d.emails.filter((e) => e.status === "sent" && dayKey(e.t) === day).length, d.errors.filter((e) => dayKey(e.t) === day).length,
      d.botBlocks.filter((b) => dayKey(b.t) === day).length, `${site}/${ords.length - site}`,
      `${avg(nums(pts.map((p) => p.cpu))) ?? "-"}/${max(nums(pts.map((p) => p.cpu))) ?? "-"}`,
      `${avg(nums(pts.map((p) => p.mem))) ?? "-"}/${max(nums(pts.map((p) => p.mem))) ?? "-"}`,
      max(nums(pts.map((p) => p.respSec))) ?? "-", restarts.filter((r) => dayKey(r.t) === day).length].join(" | "));
  }

  // ── 2. Kaynaklar ──
  L.push("", "## 2. KAYNAKLARA GÖRE (gün gün)", "gün | kaynak · kampanya | ziyaret | tek sayfa | ort. adım | sepete | satış");
  for (const day of days) {
    const by = new Map<string, PackSession[]>();
    for (const s of human.filter((x) => dayKey(x.start) === day)) {
      const k = srcKey(s.source, s.campaign); (by.get(k) ?? by.set(k, []).get(k)!).push(s);
    }
    const daySales = sales.filter((x) => dayKey(x.t) === day);
    for (const x of daySales) { const k = srcKey(x.source, x.campaign); if (!by.has(k)) by.set(k, []); }
    for (const [k, ss] of [...by.entries()].sort((a, b) => b[1].length - a[1].length)) {
      L.push([day, k, ss.length, ss.filter(bounce).length, ss.length ? (ss.reduce((a, s) => a + s.events.length, 0) / ss.length).toFixed(1) : "-",
        ss.filter((s) => has(s, CART)).length, daySales.filter((x) => srcKey(x.source, x.campaign) === k).length].join(" | "));
    }
  }

  // ── 3. Saatlik birleşik tablo ──
  L.push("", "## 3. SAAT SAAT (ziyaret ile sunucu yan yana)", "saat | ziyaret | sayfa görüntüleme | sepete | satış | e-posta giden | site hatası | işlemci ort/en (1dk en) | bellek ort/en | site MB en | yanıt en sn | olay");
  const hours = new Set<string>();
  for (const s of human) hours.add(hourKey(s.start));
  for (const p of d.points) hours.add(hourKey(p.t));
  for (const x of sales) hours.add(hourKey(x.t));
  const hourList = [...hours].sort((a, b) => {
    const [da, ha] = a.split(" "), [db, hb] = b.split(" ");
    const [x1, m1] = da.split(".").map(Number), [x2, m2] = db.split(".").map(Number);
    return m1 - m2 || x1 - x2 || Number(ha) - Number(hb);
  });
  const evAll = human.flatMap((s) => s.events);
  for (const h of hourList) {
    const pts = d.points.filter((p) => hourKey(p.t) === h);
    const evs = evAll.filter((e) => hourKey(e.t) === h);
    const olay = [
      ...restarts.filter((r) => hourKey(r.t) === h).map((r) => `yeniden başlama/dağıtım ${hm(r.t)} (${r.why})`),
      ...[...new Set(pts.flatMap((p) => p.issues))].map((i) => `uyarı: ${i.slice(0, 60)}`),
    ];
    L.push([h + ":00", human.filter((s) => hourKey(s.start) === h).length, evs.filter((e) => e.type === "page_view").length,
      evs.filter((e) => CART.has(e.type)).length, sales.filter((x) => hourKey(x.t) === h).length,
      d.emails.filter((e) => e.status === "sent" && hourKey(e.t) === h).length, d.errors.filter((e) => hourKey(e.t) === h).length,
      `${avg(nums(pts.map((p) => p.cpu))) ?? "-"}/${max(nums(pts.map((p) => p.cpu))) ?? "-"} (${max(nums(pts.map((p) => p.cpu1))) ?? "-"})`,
      `${avg(nums(pts.map((p) => p.mem))) ?? "-"}/${max(nums(pts.map((p) => p.mem))) ?? "-"}`,
      max(nums(pts.map((p) => p.appMb))) ?? "-", max(nums(pts.map((p) => p.respSec))) ?? "-", olay.join(" ; ")].join(" | "));
  }

  // ── 4. Olaylar ──
  L.push("", "## 4. OLAYLAR");
  L.push(`Yeniden başlama / dağıtım anları (${restarts.length}):`);
  for (const r of restarts) L.push(`- ${dhm(r.t)} · ${r.why}`);
  L.push(`Site hataları (müşterinin gördüğü, ${d.errors.length}):`);
  for (const e of d.errors.slice(0, 40)) L.push(`- ${dhm(e.t)} · ${ERROR_LABEL[e.kind] || e.kind} · ${shortPath(e.path)} · ${String(e.message || "").replace(/\s+/g, " ").slice(0, 120)}`);
  const mk = new Map<string, Record<string, number>>();
  for (const e of d.emails) { const k = `${dayKey(e.t)} · ${e.kind || "campaign"}`; const r = mk.get(k) ?? mk.set(k, {}).get(k)!; r[e.status] = (r[e.status] || 0) + 1; }
  L.push(`Kuyruk e-postaları (gün · tür → durum):`);
  for (const [k, r] of mk) L.push(`- ${k} → ${Object.entries(r).map(([s, n]) => `${s} ${n}`).join(", ")}`);
  L.push(`Siparişler (${d.orders.length}):`);
  for (const o of d.orders) L.push(`- ${dhm(o.t)} · ${o.number || "—"} · ${o.channel || "site"} · ${o.status || "?"} / ödeme ${o.payment || "?"} · ${tl(o.total)}`);
  const bb = new Map<string, number>();
  for (const b of d.botBlocks) bb.set(`${dayKey(b.t)} · ${b.endpoint}`, (bb.get(`${dayKey(b.t)} · ${b.endpoint}`) || 0) + 1);
  L.push(`Form bot engelleri (gün · form → adet):`);
  for (const [k, n] of bb) L.push(`- ${k} → ${n}`);
  const botIps = new Map<string, number>();
  for (const s of bots) botIps.set(maskIp(s.ip), (botIps.get(maskIp(s.ip)) || 0) + 1);
  L.push(`Bot oturumları (${bots.length}) IP bloğuna göre: ${[...botIps.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15).map(([ip, n]) => `${ip} ×${n}`).join(", ") || "—"}`);

  // Kampanya izni: toplam + dönemde kaynağa göre verilen / geri alınan
  if (d.consent) {
    const c = d.consent, give = new Map<string, number>(), take = new Map<string, number>();
    for (const r of c.log) { const m = r.granted ? give : take; const k = CONSENT_SRC[r.source] || r.source; m.set(k, (m.get(k) || 0) + 1); }
    const fmt = (m: Map<string, number>) => [...m.entries()].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(" · ") || "—";
    L.push(`Kampanya izni: şu an ${c.granted} / ${c.members} üye (%${c.members ? Math.round((c.granted * 100) / c.members) : 0}) · dönemde verilen ${[...give.values()].reduce((a, b) => a + b, 0)} (${fmt(give)}) · geri alınan ${[...take.values()].reduce((a, b) => a + b, 0)} (${fmt(take)})`);
  }

  // ── 5. Ne arandı / nelere bakıldı ──
  const cnt = (f: (e: PackEvent) => string | null) => { const m = new Map<string, number>(); for (const e of evAll) { const k = f(e); if (k) m.set(k, (m.get(k) || 0) + 1); } return [...m.entries()].sort((a, b) => b[1] - a[1]); };
  L.push("", "## 5. İLGİ", `En çok bakılan ürünler: ${cnt((e) => (e.type === "view_item" ? String(e.meta?.name || "").replace(/^Dodura Barefoot /, "") : null)).slice(0, 15).map(([k, n]) => `${k} ×${n}`).join(" · ") || "—"}`);
  L.push(`Sepete eklenen: ${cnt((e) => (CART.has(e.type) ? `${String(e.meta?.name || "").replace(/^Dodura Barefoot /, "")}${e.meta?.size ? " #" + e.meta.size : ""}` : null)).map(([k, n]) => `${k} ×${n}`).join(" · ") || "—"}`);
  L.push(`Kategori tıklamaları: ${cnt((e) => (e.type === "category_click" ? String(e.meta?.category || "?") : null)).map(([k, n]) => `${k} ×${n}`).join(" · ") || "—"}`);
  L.push(`Numara filtresi: ${cnt((e) => (e.type === "size_filter" ? String(e.meta?.size ?? "?") : null)).map(([k, n]) => `${k} ×${n}`).join(" · ") || "—"}`);
  L.push(`Aramalar: ${cnt((e) => (e.type === "search" ? `"${e.meta?.term}" (${e.meta?.results_count ?? "?"} sonuç)` : null)).slice(0, 20).map(([k, n]) => `${k} ×${n}`).join(" · ") || "—"}`);
  L.push(`Giriş sayfaları: ${(() => { const m = new Map<string, number>(); for (const s of human) m.set(shortPath(s.landing), (m.get(shortPath(s.landing)) || 0) + 1); return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, n]) => `${k} ×${n}`).join(" · "); })()}`);

  // ── 6. Sunucu ölçümleri ──
  L.push("", "## 6. SUNUCU ÖLÇÜMLERİ (15 dk'da bir)", "zaman | işlemci % (1dk) | bellek % | takas MB | site MB | yeniden başlama | yanıt sn | disk % | uyarı");
  for (const p of d.points) {
    L.push([dhm(p.t), `${p.cpu ?? "-"} (${p.cpu1 ?? "-"})`, p.mem ?? "-", p.swapMb ?? "-", p.appMb ?? "-", p.restarts ?? "-", p.respSec ?? "-", p.disk ?? "-",
      (p.deploying ? "dağıtım sürüyor; " : "") + p.issues.map((i) => i.slice(0, 70)).join(" ; ")].join(" | "));
  }

  // ── 7. Ziyaretler ──
  L.push("", "## 7. ZİYARETLER (oturum oturum, insan; en yeni üstte)", "başlangıç | kaynak · kampanya | cihaz | kişi | IP bloğu | adım | süre dk | sepet/ödeme/satış | yol (ilk 12 sayfa)");
  for (const s of [...human].sort((a, b) => b.start.localeCompare(a.start))) {
    const ts = s.events.map((e) => new Date(e.t).getTime()).filter(Number.isFinite);
    const dur = ts.length > 1 ? Math.round((Math.max(...ts) - Math.min(...ts)) / 60000) : 0;
    const path: string[] = [];
    for (const e of s.events) {
      if (e.type !== "page_view" && !CART.has(e.type) && e.type !== "purchase") continue;
      const lab = e.type === "page_view" ? shortPath(e.path) : CART.has(e.type) ? "[SEPET]" : "[SATIŞ]";
      if (path[path.length - 1] !== lab) path.push(lab);
    }
    L.push([dhm(s.start), `${s.source}${s.campaign ? " · " + s.campaign : ""}`, s.device || "?", s.member || "anonim", maskIp(s.ip), s.events.length, dur,
      `${has(s, CART) ? "S" : "-"}/${has(s, CHECKOUT) ? "Ö" : "-"}/${buys(s).length ? "✓" : "-"}`,
      path.slice(0, 12).join(" → ") + (path.length > 12 ? ` …(+${path.length - 12})` : "")].join(" | "));
  }
  return L.join("\n");
}

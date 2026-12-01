/* eslint-disable @typescript-eslint/no-explicit-any */
// SUNUCU SAĞLIĞI — dashboard kartı ve uyarı e-postası aynı hesabı kullanır.
// Kaynaklar:
//   * server_health_runs: sunucudaki scripts/server-health.sh (15 dk'da bir) → disk, bellek,
//     konteynerler, site süreçleri, SSL, güncellemeler, SSH girişleri…
//   * backup_runs: gece yedeği (yerel + Drive) ne zaman başarılı oldu
//   * cron_heartbeats: pazaryeri senkronu gibi zamanlanmış işler en son ne zaman çalıştı

export type HealthStatus = "ok" | "warn" | "fail";
export type HealthCheck = { key: string; label: string; status: HealthStatus; value: string; hint: string; alert?: boolean };
export type ServerHealth = { status: HealthStatus; checkedAt: string | null; checks: HealthCheck[] };

const RUN_STALE_MIN = 40;          // sağlık betiği 15 dk'da bir; 40 dk ses yoksa cron durmuş
const BACKUP_STALE_H = 26;         // gece yedeği
const HEARTBEATS: Record<string, { label: string; staleMin: number }> = {
  "marketplace-sync": { label: "Pazaryeri senkronu", staleMin: 15 }, // dakikada bir çalışır
};

const rank: Record<HealthStatus, number> = { ok: 0, warn: 1, fail: 2 };
const ago = (iso: string) => {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  return m < 60 ? `${m} dk önce` : m < 2880 ? `${Math.round(m / 60)} saat önce` : `${Math.round(m / 1440)} gün önce`;
};

export async function getServerHealth(sb: any): Promise<ServerHealth> {
  const checks: HealthCheck[] = [];

  // 1) Sunucu kontrolleri (son çalışma)
  const { data: run } = await sb.from("server_health_runs").select("created_at, checks").order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (!run) {
    checks.push({ key: "health_run", label: "Sağlık kontrolü", status: "warn", value: "henüz çalışmadı", hint: "Sunucuda: bash /opt/yerihisset-app/scripts/server-health.sh --install" });
  } else {
    const ageMin = (Date.now() - new Date(run.created_at).getTime()) / 60000;
    if (ageMin > RUN_STALE_MIN) {
      checks.push({ key: "health_run", label: "Sağlık kontrolü", status: "fail", value: `son çalışma ${ago(run.created_at)}`, hint: "Sunucudaki kontrol durmuş: sunucu kapalı olabilir ya da cron çalışmıyor." });
    }
    // "Evet, bendim" denen yeni-IP SSH girişleri gizli (server_health_acks; panel şeridindeki düğme)
    const { data: acks } = await sb.from("server_health_acks").select("key").like("key", "ssh_new_ip:%");
    const acked = new Set(((acks as any[]) || []).map((a) => a.key));
    for (const c of (run.checks as HealthCheck[]) || []) if (!acked.has(c.key)) checks.push(c);
  }

  // 2) Yedek
  const { data: backup } = await sb.from("backup_runs").select("created_at, offsite_ok").eq("kind", "backup").eq("ok", true)
    .order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (!backup) {
    checks.push({ key: "backup", label: "Yedek", status: "fail", value: "başarılı yedek yok", hint: "Gece yedeği çalışmıyor; Yedekleme kartına bakın." });
  } else if (Date.now() - new Date(backup.created_at).getTime() > BACKUP_STALE_H * 3600_000) {
    checks.push({ key: "backup", label: "Yedek", status: "fail", value: `son başarılı yedek ${ago(backup.created_at)}`, hint: "Gece yedeği aksadı; Yedekleme kartına bakın." });
  } else {
    checks.push({ key: "backup", label: "Yedek", status: "ok", value: `${ago(backup.created_at)}${backup.offsite_ok ? " · Drive kopyası var" : ""}`, hint: "" });
  }

  // 3) Zamanlanmış işler
  const { data: beats } = await sb.from("cron_heartbeats").select("name, last_run_at, ok, message");
  for (const [name, cfg] of Object.entries(HEARTBEATS)) {
    const b = ((beats as any[]) || []).find((x) => x.name === name);
    if (!b) {
      checks.push({ key: `cron:${name}`, label: cfg.label, status: "warn", value: "henüz kayıt yok", hint: "İlk çalışmadan sonra görünür." });
    } else if (Date.now() - new Date(b.last_run_at).getTime() > cfg.staleMin * 60_000) {
      checks.push({ key: `cron:${name}`, label: cfg.label, status: "fail", value: `son çalışma ${ago(b.last_run_at)}`, hint: "Zamanlanmış iş durmuş; stoklar pazaryerlerine gitmiyor olabilir." });
    } else if (!b.ok) {
      checks.push({ key: `cron:${name}`, label: cfg.label, status: "warn", value: `çalışıyor, hata: ${String(b.message || "").slice(0, 120)}`, hint: "Ayarlar › Entegrasyonlar'da ayrıntı görülebilir." });
    } else {
      checks.push({ key: `cron:${name}`, label: cfg.label, status: "ok", value: `son çalışma ${ago(b.last_run_at)}`, hint: "" });
    }
  }

  // 4) Form spam koruması: son 24 saatte engellenen bot denemeleri (src/lib/bot-guard.ts)
  const { count: bots, error: botErr } = await sb.from("bot_blocks").select("id", { count: "exact", head: true })
    .gte("created_at", new Date(Date.now() - 86400_000).toISOString());
  if (!botErr) {
    const n = bots ?? 0;
    checks.push({
      key: "bot_blocks", label: "Form spam koruması",
      status: n > 500 ? "warn" : "ok",
      value: n ? `son 24 saatte ${n} bot denemesi engellendi` : "son 24 saatte bot denemesi yok",
      hint: n > 500 ? "Yoğun bot saldırısı sürüyor; hepsi engellendi. Uzun sürerse Cloudflare Turnstile eklenebilir." : "",
    });
  }

  const status = checks.reduce<HealthStatus>((w, c) => (rank[c.status] > rank[w] ? c.status : w), "ok");
  checks.sort((a, b) => rank[b.status] - rank[a.status]);
  return { status, checkedAt: run?.created_at ?? null, checks };
}

/** E-posta gerektiren sorunlar: kırmızılar + özel olarak işaretli uyarılar (ör. yeni IP'den giriş). */
export function alertKeys(h: ServerHealth): string[] {
  return h.checks.filter((c) => c.status === "fail" || c.alert).map((c) => c.key).sort();
}

// ── SON 24 SAAT (kullanıcı 2026-11-30: "bugün sunucuda ne yaşanmış … farklı günlerde bakıp senden analiz isteyebilirim") ──
// server_health_runs (15 dk'da bir) → saat saat işlemci / bellek / disk + gün içindeki uyarılar; client_errors → müşterinin
// gördüğü site hataları. Pano › Ayarlar › Sistem › Sunucu Sağlığı kartında grafik + "Analiz için kopyala".
// Analiz paketi (2026-12-01) için ek ölçümler — eski kayıtlarda yoksa null: 1 dk yükü, takas, site süreçlerinin belleği,
// toplam yeniden başlama (artış = süreç 1 GB sınırına çarptı ya da dağıtım), ana sayfanın açılma süresi (sn), dağıtım sürüyor mu
export type HistoryPoint = {
  t: string; status: HealthStatus; cpu: number | null; mem: number | null; disk: number | null; issues: string[];
  cpu1?: number | null; swapMb?: number | null; appMb?: number | null; restarts?: number | null; respSec?: number | null; deploying?: boolean;
};
export type ServerHistory = {
  points: HistoryPoint[];
  siteErrors: { total: number; byKind: { kind: string; label: string; count: number }[]; recent: { t: string; label: string; path: string }[] };
};

const SITE_ERROR_LABELS: Record<string, string> = {
  checkout: "Ödeme başlatılamadı", payment_failed: "Kart ödemesi başarısız", payment_unmatched: "Ödeme alındı, sipariş bulunamadı",
  crash: "Sayfa çöktü", server: "Sunucu hatası", stock: "Stok", after_sale: "İade / değişim", other: "Diğer",
};

/** "%45 (0.9 / 2 çekirdek)" → 45 (saf — regresyon) */
export function pctOf(value: unknown): number | null {
  const m = String(value ?? "").match(/%\s?(\d{1,4})/);
  return m ? Number(m[1]) : null;
}

/** Bir sağlık çalışmasını grafik noktasına çevir (saf — regresyon) */
export function historyPoint(run: { created_at: string; status?: string | null; checks?: unknown }): HistoryPoint {
  const checks = (Array.isArray(run.checks) ? run.checks : []) as HealthCheck[];
  const v = (k: string) => pctOf(checks.find((c) => c?.key === k)?.value);
  const raw = (k: string) => String(checks.find((c) => c?.key === k)?.value ?? "");
  const num = (s: string, re: RegExp) => { const m = s.match(re); return m ? Number(m[1].replace(",", ".")) : null; };
  const app = raw("app"), site = raw("site:yerihisset.com");
  return {
    t: run.created_at,
    status: (["ok", "warn", "fail"].includes(String(run.status)) ? run.status : "ok") as HealthStatus,
    cpu: v("load"), mem: v("memory"), disk: v("disk"),
    issues: checks.filter((c) => c && c.status !== "ok").map((c) => `${c.label}: ${String(c.value || "").slice(0, 90)}`),
    cpu1: num(raw("load"), /1 dk %(\d+)/), swapMb: num(raw("memory"), /(?:takas|swap) (\d+) MB/),
    appMb: num(app, /· (\d+) MB/), restarts: num(app, /(\d+) yeniden başlama/), respSec: num(site, /([\d.,]+) sn/),
    deploying: checks.some((c) => /dağıtım sürüyor/.test(String(c?.value ?? ""))),
  };
}

export async function getServerHistory(sb: any, hours = 24): Promise<ServerHistory> {
  const since = new Date(Date.now() - hours * 3600_000).toISOString();
  const [{ data: runs }, { data: errs }] = await Promise.all([
    sb.from("server_health_runs").select("created_at, status, checks").gte("created_at", since).order("created_at").limit(400),
    sb.from("client_errors").select("kind, created_at, path, message").gte("created_at", since).order("created_at", { ascending: false }).limit(500),
  ]);
  // Regresyon testinin bilerek ürettiği hatalar sayılmaz
  const real = ((errs as any[]) || []).filter((e) => !/REGRESYON/i.test(String(e.message || "")));
  const byKind = new Map<string, number>();
  for (const e of real) byKind.set(e.kind, (byKind.get(e.kind) || 0) + 1);
  return {
    points: ((runs as any[]) || []).map(historyPoint),
    siteErrors: {
      total: real.length,
      byKind: [...byKind.entries()].sort((a, b) => b[1] - a[1]).map(([kind, count]) => ({ kind, label: SITE_ERROR_LABELS[kind] || kind, count })),
      recent: real.slice(0, 5).map((e) => ({ t: e.created_at, label: SITE_ERROR_LABELS[e.kind] || e.kind, path: String(e.path || "").slice(0, 80) })),
    },
  };
}

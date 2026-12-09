"use client";

/* eslint-disable @typescript-eslint/no-explicit-any */
// Admin dashboard — SUNUCU SAĞLIĞI. Sunucudaki scripts/server-health.sh 15 dakikada bir
// disk, bellek, konteynerler, site süreçleri, SSL, güncellemeler ve SSH girişlerini
// kontrol eder; yedek ve pazaryeri senkronu da eklenir (src/lib/server-health.ts).
// Kırmızı / "yeni IP'den giriş" olunca yöneticiye ayrıca e-posta gider.
import { useEffect, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { supabase } from "@/lib/supabase";
import { ServerCog, CheckCircle2, AlertTriangle, XCircle, Loader2, ChevronDown, ChevronUp, Copy, Check as CheckIcon, LifeBuoy, History as HistoryIcon, Download } from "lucide-react";

type Check = { key: string; label: string; status: "ok" | "warn" | "fail"; value: string; hint: string; alert?: boolean };

function ago(iso: string): string {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 60) return `${m} dk önce`;
  const h = Math.round(m / 60);
  return h < 48 ? `${h} saat önce` : `${Math.round(h / 24)} gün önce`;
}

const ICON = {
  ok: <CheckCircle2 size={14} className="text-emerald-600 shrink-0 mt-0.5" />,
  warn: <AlertTriangle size={14} className="text-amber-500 shrink-0 mt-0.5" />,
  fail: <XCircle size={14} className="text-red-600 shrink-0 mt-0.5" />,
};

// "NE YAPMALIYIM?" — sarı / kırmızı kontrolün altında adım adım yol (kullanıcı 2026-11-05: Claude'a sormadan).
// Komutlar sunucuda SSH ile (root) çalıştırılır; komut çıktının sonunda tek bir SONUÇ satırı verir
// (scripts/server-update.sh). Hazır yolu olmayan uyarıda: çıktıyı / ekran görüntüsünü Claude'a gönder.
type Step = { t: string; cmd?: string };
const APP = "/opt/yerihisset-app";
const ASK = "Çıktının tamamını kopyalayıp Claude'a gönder (silme / yeniden başlatma kararını birlikte veririz).";
function runbook(c: Check): Step[] {
  const k = c.key;
  // Yalnız yeniden başlatma kaldıysa doğrudan --reboot; bekleyen güvenlik güncellemesi de varsa önce yükleme (aşağıdaki yol)
  // Gece otomatik güncelleme (2026-12-09): yeniden başlatma işi / 7 gündür bekleyen yeniden başlatma
  if (k === "task:reboot" || (k === "updates" && /yeniden başlatma \d+ gündür/.test(c.value))) return [
    { t: "Sakin bir saat seç — site 2-3 dakika kapanır. Sunucuya SSH ile bağlan ve çalıştır:", cmd: `bash ${APP}/scripts/server-update.sh --reboot` },
    { t: "Önce her şeyin açılışta kendiliğinden kalkacağını denetler; hazırsa 10 saniye sonra yeniden başlatır (SSH bağlantın kopar, bu normal)." },
    { t: "5 dakika sonra panoyu yenile (Ctrl+Shift+R); 15 dakika içinde iş listeden düşer." },
    { t: "Çıktıda “SONUÇ: ✗ HATA” yazarsa yeniden başlatılmaz — " + ASK },
  ];
  // Gece güncellemesi hata verdi / güvenlik güncellemesi yüklenemedi → elle çalıştır, sonucu gör
  if (k === "task:update_failed" || (k === "updates" && /yüklenemedi/.test(c.value))) return [
    { t: "Sunucuya SSH ile bağlan ve güncellemeyi elle çalıştır (birkaç dakika sürer, site açık kalır):", cmd: `bash ${APP}/scripts/server-update.sh` },
    { t: "“✓ TAMAM” → iş 15 dakika içinde düşer. “↻ YENİDEN BAŞLATMA GEREKİYOR” → panoda “Sunucuyu yeniden başlat” işi çıkar." },
    { t: "“✗ HATA” → " + ASK },
  ];
  if (k === "updates" && /yeniden başlatma/.test(c.value) && Number(c.value.match(/güvenlik: (\d+)/)?.[1] || 0) === 0) return [
    { t: "Sakin bir saat seç — site 2-3 dakika kapanır. Sunucuya SSH ile bağlan ve çalıştır:", cmd: `bash ${APP}/scripts/server-update.sh --reboot` },
    { t: "Önce her şeyin açılışta kendiliğinden kalkacağını denetler; hazırsa 10 saniye sonra yeniden başlatır (SSH bağlantın kopar, bu normal)." },
    { t: "5 dakika sonra bu sayfayı yenile (Ctrl+Shift+R). 15 dakika içindeki kontrolde kart yeşile dönmeli." },
    { t: "Çıktıda “SONUÇ: ✗ HATA” yazarsa yeniden başlatılmaz — " + ASK },
  ];
  if (k === "updates") return [
    { t: "Sunucuya SSH ile bağlan ve çalıştır (birkaç dakika sürer, site açık kalır):", cmd: `bash ${APP}/scripts/server-update.sh` },
    { t: "Çıktının sonundaki SONUÇ satırına bak:" },
    { t: "“✓ TAMAM” → bu sayfayı yenile (Ctrl+Shift+R); uyarı kalkar. İş bitti." },
    { t: "“↻ YENİDEN BAŞLATMA GEREKİYOR” → sakin bir saatte (site 2-3 dk kapanır) şunu çalıştır:", cmd: `bash ${APP}/scripts/server-update.sh --reboot` },
    { t: "“✗ HATA” → " + ASK },
    { t: "Docker güncellemesi varsa betik önce sorar (veritabanı ~1 dk kesilir): “e” ile devam et ya da sakin saate bırak." },
  ];
  if (k === "disk") return [
    { t: "Neyin yer kapladığını gör:", cmd: "df -h / && du -xh /var /opt /root 2>/dev/null | sort -rh | head -20" },
    { t: ASK },
  ];
  if (k === "memory" || k === "load") return [
    { t: "Neyin bellek / işlemci kullandığını gör:", cmd: "free -h && uptime && ps aux --sort=-%cpu | head -8 && docker stats --no-stream" },
    { t: ASK },
  ];
  if (k === "app") return [
    { t: "Site süreçlerinin durumu ve son kayıtlar:", cmd: "pm2 status && pm2 logs yerihisset --lines 40 --nostream" },
    { t: "Süreç “stopped / errored” ise yeniden başlat:", cmd: "pm2 restart yerihisset" },
    { t: "Düzelmezse ilk komutun çıktısını Claude'a gönder." },
  ];
  if (k === "containers") return [
    { t: "Konteynerlerin durumu:", cmd: "docker ps -a --format 'table {{.Names}}	{{.Status}}'" },
    { t: ASK },
  ];
  if (k === "clock") return [
    { t: "Saat durumu:", cmd: "timedatectl" },
    { t: ASK },
  ];
  return [{ t: "Bu uyarı için hazır adım yok — bu kartın ekran görüntüsünü Claude'a gönder." }];
}

function CopyCmd({ cmd }: { cmd: string }) {
  const [done, setDone] = useState(false);
  return (
    <div className="mt-1 flex items-stretch gap-1">
      <code className="flex-1 min-w-0 overflow-x-auto whitespace-nowrap rounded-md bg-slate-900 px-2 py-1.5 font-mono text-[11px] text-slate-100">{cmd}</code>
      <button
        type="button"
        title="Kopyala"
        onClick={() => { navigator.clipboard?.writeText(cmd).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); }).catch(() => {}); }}
        className="shrink-0 rounded-md border bg-white px-2 text-slate-600 hover:bg-slate-50"
      >
        {done ? <CheckIcon size={13} className="text-emerald-600" /> : <Copy size={13} />}
      </button>
    </div>
  );
}

function Guide({ c }: { c: Check }) {
  const [open, setOpen] = useState(c.key === "updates" || c.key.startsWith("task:"));
  const steps = runbook(c);
  return (
    <div className="mt-2 pl-6">
      <button type="button" onClick={() => setOpen((v) => !v)} className="flex items-center gap-1 text-xs font-semibold text-slate-700 hover:text-slate-900">
        <LifeBuoy size={13} /> Ne yapmalıyım? {open ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
      </button>
      {open && (
        <ol className="mt-1.5 space-y-1.5 list-decimal pl-5 text-xs text-slate-700">
          {steps.map((s, i) => (
            <li key={i}>{s.t}{s.cmd && <CopyCmd cmd={s.cmd} />}</li>
          ))}
        </ol>
      )}
    </div>
  );
}

// ── SON 24 SAAT (kullanıcı 2026-11-30: "farklı günlerde bakıp senden analiz isteyebilirim") ──
// 15 dakikalık ölçümler: işlemci ve bellek için tek seriden çubuk grafik (tek eksen, %0–100), gün içindeki uyarılar,
// müşterinin gördüğü site hataları ve "Analiz için kopyala" (Claude'a yapıştırılacak düz metin). src/lib/server-health.ts
type HPoint = { t: string; status: "ok" | "warn" | "fail"; cpu: number | null; mem: number | null; disk: number | null; issues: string[] };
type History = { points: HPoint[]; siteErrors: { total: number; byKind: { kind: string; label: string; count: number }[]; recent: { t: string; label: string; path: string }[] } };
const hm = (iso: string) => new Date(iso).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Istanbul" });
const dt = (iso: string) => new Date(iso).toLocaleString("tr-TR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Istanbul" });

/** Aynı uyarının art arda gelen ölçümlerini tek satırda topla: "05:15–08:45 · Güncellemeler: …" */
function issueSpans(points: HPoint[]): { from: string; to: string; text: string; n: number }[] {
  const out: { from: string; to: string; text: string; n: number }[] = [];
  const open = new Map<string, { from: string; to: string; text: string; n: number }>();
  for (const p of points) {
    const now = new Set(p.issues);
    for (const [k, v] of open) if (!now.has(k)) { out.push(v); open.delete(k); }
    for (const i of p.issues) { const o = open.get(i); if (o) { o.to = p.t; o.n++; } else open.set(i, { from: p.t, to: p.t, text: i, n: 1 }); }
  }
  for (const v of open.values()) out.push(v);
  return out.sort((a, b) => a.from.localeCompare(b.from));
}

function historyText(h: History): string {
  const L: string[] = [`Sunucu — son 24 saat (${h.points.length} ölçüm, 15 dk'da bir; saat TR)`, "saat | işlemci % | bellek % | disk % | uyarı"];
  for (const p of h.points) L.push(`${hm(p.t)} | ${p.cpu ?? "-"} | ${p.mem ?? "-"} | ${p.disk ?? "-"} | ${p.issues.join(" ; ")}`);
  L.push("", `Site hataları (müşteri): ${h.siteErrors.total}`);
  for (const k of h.siteErrors.byKind) L.push(`- ${k.label}: ${k.count}`);
  for (const r of h.siteErrors.recent) L.push(`  ${dt(r.t)} ${r.label} ${r.path}`);
  return L.join("\n");
}

function Bars({ points, pick, label }: { points: HPoint[]; pick: (p: HPoint) => number | null; label: string }) {
  const vals = points.map(pick);
  const nums = vals.filter((v): v is number => v !== null);
  const max = nums.length ? Math.max(...nums) : null;
  const maxAt = max !== null ? points[vals.indexOf(max)] : null;
  const avg = nums.length ? Math.round(nums.reduce((a, b) => a + b, 0) / nums.length) : null;
  return (
    <div>
      <div className="flex items-baseline justify-between text-[11px] text-slate-500 mb-1">
        <span className="font-semibold text-slate-700">{label}</span>
        <span>ort. %{avg ?? "-"} · en yüksek %{max ?? "-"}{maxAt ? ` (${hm(maxAt.t)})` : ""}</span>
      </div>
      <div className="relative h-14 rounded-md bg-slate-50 border border-slate-100 overflow-hidden" role="img" aria-label={`${label}: ortalama %${avg ?? "-"}, en yüksek %${max ?? "-"}`}>
        {/* %90 uyarı çizgisi */}
        <div className="absolute inset-x-0 border-t border-dashed border-amber-300" style={{ top: "10%" }} />
        <div className="absolute inset-0 flex items-end gap-px px-px">
          {points.map((p, i) => {
            const v = vals[i];
            const tone = v === null ? "bg-slate-200" : v >= 90 ? "bg-red-500" : v >= 70 ? "bg-amber-400" : "bg-emerald-500/70";
            return (
              <div key={p.t} className="group relative flex-1 h-full flex items-end" title={`${hm(p.t)} · %${v ?? "-"}`}>
                <div className={`w-full rounded-t-[2px] ${tone} group-hover:opacity-70`} style={{ height: `${Math.max(2, Math.min(100, v ?? 0))}%` }} />
              </div>
            );
          })}
        </div>
      </div>
      {points.length > 0 && (
        <div className="flex justify-between text-[10px] text-slate-400 mt-0.5"><span>{hm(points[0].t)}</span><span>{hm(points[points.length - 1].t)}</span></div>
      )}
    </div>
  );
}

function Last24({ h }: { h: History }) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const spans = issueSpans(h.points);
  const cpus = h.points.map((p) => p.cpu).filter((v): v is number => v !== null);
  const mems = h.points.map((p) => p.mem).filter((v): v is number => v !== null);
  return (
    <div className="rounded-xl border border-slate-100 p-2.5" data-server-history>
      <button type="button" onClick={() => setOpen((v) => !v)} className="w-full flex items-center justify-between gap-2 text-xs text-slate-600 hover:text-slate-800">
        <span className="flex items-center gap-1.5 font-semibold"><HistoryIcon size={13} /> Son 24 saat</span>
        <span className="flex items-center gap-2 text-[11px] text-slate-500 text-right">
          işlemci en çok %{cpus.length ? Math.max(...cpus) : "-"} · bellek en çok %{mems.length ? Math.max(...mems) : "-"} · {spans.length} uyarı · {h.siteErrors.total} site hatası
          {open ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        </span>
      </button>
      {open && (
        <div className="mt-2.5 space-y-3">
          {h.points.length === 0 ? <p className="text-xs text-slate-500">Son 24 saatte ölçüm yok.</p> : (
            <>
              <Bars points={h.points} pick={(p) => p.cpu} label="İşlemci" />
              <Bars points={h.points} pick={(p) => p.mem} label="Bellek" />
            </>
          )}
          <div>
            <p className="text-[11px] font-semibold text-slate-700 mb-1">Uyarılar</p>
            {spans.length === 0 ? <p className="text-xs text-slate-500">Yok — gün boyu sağlıklı.</p> : (
              <ul className="space-y-1">
                {spans.map((x, i) => (
                  <li key={i} className="flex gap-2 text-xs"><AlertTriangle size={13} className="text-amber-500 shrink-0 mt-0.5" />
                    <span><b className="text-slate-700">{hm(x.from)}{x.to !== x.from ? `–${hm(x.to)}` : ""}</b> <span className="text-slate-600">{x.text}</span></span></li>
                ))}
              </ul>
            )}
          </div>
          <div>
            <p className="text-[11px] font-semibold text-slate-700 mb-1">Müşterinin gördüğü site hataları</p>
            {h.siteErrors.total === 0 ? <p className="text-xs text-slate-500">Yok.</p> : (
              <ul className="space-y-0.5 text-xs text-slate-600">
                {h.siteErrors.byKind.map((k) => <li key={k.kind}>{k.label}: <b>{k.count}</b></li>)}
                {h.siteErrors.recent.map((r, i) => <li key={`r${i}`} className="text-[11px] text-slate-400">{dt(r.t)} · {r.label}{r.path ? ` · ${r.path}` : ""}</li>)}
              </ul>
            )}
          </div>
          <button type="button" onClick={() => { navigator.clipboard?.writeText(historyText(h)).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }).catch(() => {}); }}
            className="flex items-center gap-1.5 rounded-md border bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50" data-history-copy>
            {copied ? <><CheckIcon size={13} className="text-emerald-600" /> Kopyalandı</> : <><Copy size={13} /> Analiz için kopyala</>}
          </button>
          <p className="text-[10px] text-slate-400">Kopyalanan metni Claude&apos;a yapıştırıp “bunu analiz et” demen yeterli.</p>
        </div>
      )}
    </div>
  );
}

// ── ANALİZ PAKETİ (kullanıcı 2026-12-01: "3 günlük ziyaretçi verisi ve 3 günlük sistem verisini bir kerede çek") ──
// Ziyaretçi + sunucu + site hatası + e-posta + sipariş, saat saat yan yana tek düz metin (src/lib/analysis-pack.ts).
// Kopyala → Claude'a yapıştır; uzunsa İndir (.txt) → dosyayı Claude'a ekle.
function AnalysisPack() {
  const [days, setDays] = useState("3");
  const [busy, setBusy] = useState<"" | "copy" | "dl">("");
  const [msg, setMsg] = useState("");
  async function fetchPack(): Promise<string> {
    const { data: { session } } = await supabase.auth.getSession();
    const r = await fetch(`/api/admin/analysis-pack?days=${days}`, { headers: session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}, cache: "no-store" });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `HTTP ${r.status}`);
    return r.text();
  }
  async function run(kind: "copy" | "dl") {
    setBusy(kind); setMsg("");
    try {
      const text = await fetchPack();
      if (kind === "copy") { await navigator.clipboard.writeText(text); setMsg(`Kopyalandı (${Math.round(text.length / 1000)} bin karakter) — Claude'a yapıştır.`); }
      else {
        const a = document.createElement("a");
        a.href = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
        a.download = `analiz_${new Date().toISOString().slice(0, 10)}_${days}gun.txt`;
        a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
        setMsg("İndirildi — dosyayı Claude'a ekle.");
      }
    } catch (e: any) { setMsg(`Alınamadı: ${e?.message || "hata"}`); }
    finally { setBusy(""); }
  }
  return (
    <div className="rounded-xl border border-slate-100 p-2.5 space-y-1.5" data-analysis-pack>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="font-semibold text-slate-700">Analiz paketi (ziyaretçi + sunucu)</span>
        <select value={days} onChange={(e) => setDays(e.target.value)} className="h-7 rounded-md border bg-white px-1.5 text-xs" aria-label="Kaç gün">
          <option value="1">son 1 gün</option><option value="3">son 3 gün</option><option value="7">son 7 gün</option>
        </select>
        <button type="button" disabled={!!busy} onClick={() => run("copy")} className="flex items-center gap-1 rounded-md border bg-white px-2 py-1 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50" data-pack-copy>
          {busy === "copy" ? <Loader2 size={13} className="animate-spin" /> : <Copy size={13} />} Kopyala
        </button>
        <button type="button" disabled={!!busy} onClick={() => run("dl")} className="flex items-center gap-1 rounded-md border bg-white px-2 py-1 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50" data-pack-download>
          {busy === "dl" ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />} İndir (.txt)
        </button>
      </div>
      <p className="text-[10px] text-slate-400">{msg || "Saat saat ziyaret, işlemci, bellek, site açılma süresi, hatalar, e-postalar ve siparişler tek metinde. Claude'a “bunu analiz et” demen yeterli."}</p>
    </div>
  );
}

export default function ServerHealthCard() {
  const [d, setD] = useState<{ status: "ok" | "warn" | "fail"; checkedAt: string | null; checks: Check[]; history?: History | null } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [showOk, setShowOk] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        const r = await fetch("/api/admin/server-health", {
          headers: session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {},
          cache: "no-store",
        });
        const j = await r.json();
        if (!r.ok || !j.ok) throw new Error(j.error || "okunamadı");
        setD(j);
      } catch (e: any) {
        setErr(e?.message || "okunamadı");
      }
    })();
  }, []);

  // "task:" kontrolleri (yeniden başlat / gece güncellemesi hata) yeşil sayılır ama yol tarifiyle üstte gösterilir
  const isTask = (c: Check) => c.key.startsWith("task:");
  const problems = d?.checks.filter((c) => c.status !== "ok" || isTask(c)) ?? [];
  const oks = d?.checks.filter((c) => c.status === "ok" && !isTask(c)) ?? [];
  const border = !d ? "border-l-slate-300" : d.status === "fail" ? "border-l-red-500" : d.status === "warn" ? "border-l-amber-400" : "border-l-emerald-500";

  return (
    <Card className={`shadow-sm border-l-4 ${border}`}>
      <CardHeader className="flex flex-row items-center justify-between pb-3">
        <CardTitle className="flex items-center gap-2">
          <ServerCog size={18} className={d?.status === "fail" ? "text-red-500" : d?.status === "warn" ? "text-amber-500" : "text-emerald-600"} />
          Sunucu Sağlığı
        </CardTitle>
        {d && (
          d.status === "ok"
            ? <span className="flex items-center gap-1 text-xs font-bold text-emerald-600"><CheckCircle2 size={13} /> Sağlıklı</span>
            : d.status === "warn"
              ? <span className="flex items-center gap-1 text-xs font-bold text-amber-600"><AlertTriangle size={13} /> Dikkat</span>
              : <span className="flex items-center gap-1 text-xs font-bold text-red-600"><XCircle size={13} /> Sorun var</span>
        )}
      </CardHeader>
      <CardContent className="pt-0 space-y-2 text-sm">
        {err ? (
          <p className="text-xs text-muted-foreground">Durum okunamadı ({err}). Migration 20261010000001 çalıştırıldı mı?</p>
        ) : !d ? (
          <div className="flex items-center gap-2 text-muted-foreground py-2"><Loader2 size={14} className="animate-spin" /> Yükleniyor…</div>
        ) : (
          <>
            {problems.map((c) => (
              <div key={c.key} className={`rounded-xl p-2.5 ${c.status === "fail" ? "bg-red-50" : c.alert ? "bg-orange-50" : isTask(c) ? "bg-slate-50" : "bg-amber-50"}`}>
                <div className="flex gap-2">
                  {ICON[c.status]}
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-800 text-[13px]">{c.label}: <span className="font-normal">{c.value}</span></p>
                    {c.hint && <p className="text-xs text-slate-600 mt-0.5">→ {c.hint}</p>}
                  </div>
                </div>
                <Guide c={c} />
              </div>
            ))}
            <button onClick={() => setShowOk((v) => !v)} className="w-full flex items-center justify-between text-xs text-slate-500 hover:text-slate-700 py-1">
              <span className="flex items-center gap-1.5"><CheckCircle2 size={13} className="text-emerald-600" /> {oks.length} kontrol sağlıklı</span>
              {showOk ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            </button>
            {showOk && (
              <div className="space-y-1.5 pl-1">
                {oks.map((c) => (
                  <div key={c.key} className="flex gap-2 text-xs">
                    {ICON.ok}
                    <span><b className="text-slate-700">{c.label}:</b> <span className="text-slate-500">{c.value}</span></span>
                  </div>
                ))}
              </div>
            )}
            {d.history && <Last24 h={d.history} />}
            <AnalysisPack />
            <p className="text-[11px] text-slate-400">
              {d.checkedAt
                ? `Son kontrol: ${new Date(d.checkedAt).toLocaleString("tr-TR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" })} (${ago(d.checkedAt)}) · 15 dakikada bir`
                : "Sunucu kontrolü henüz kurulmadı"} · 40 dakikadan eskiyse kart kırmızıya döner ve e-posta gelir
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}

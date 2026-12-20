// SAYFA ÇÖKMESİ (kullanıcı 2026-11-15, canlıya geçiş): error.tsx / global-error.tsx müşteriye "bir şeyler ters gitti"
// gösterdiğinde bunu /api/client-error'a "crash" olarak yaz → panoda "Hata alan müşteriler" + Telegram "Site hatası".
// Supabase istemcisine DOKUNMAZ (çökme oradan da gelmiş olabilir). Aynı hata aynı sekmede bir kez. Asla hata fırlatmaz.
// Not: canlıda sunucu bileşeni hatasının metni gizlenir (yalnız "iz" / digest gelir) — asıl metin sunucu tarafında
// src/instrumentation.ts ile aynı tabloya düşer.
const sent = new Set<string>();

// DEPLOY SONRASI ESKİ SAYFA (kullanıcı 2026-11-18: "Failed to load chunk … from module …"): deploy'dan önce açılmış sekme,
// yeni sürümde artık olmayan bir parçayı (chunk) ister → sayfa çöker. Bu bir hata değil, sayfanın eskimesi: bir kez
// kendiliğinden yenilenir (yeni sürüm gelir), çökme olarak kaydedilmez. 60 sn içinde yeniden olursa döngüye girmesin diye
// normal çökme gibi davranılır (gerçekten eksik bir dosya varsa görünür). Asıl önlem: deploy.sh NEXT_DEPLOYMENT_ID —
// sürüm farkında gezinme zaten tam sayfa yenilemeye döner; bu, ondan kaçanlar için.
// "(0, G.needsSizeUp) is not a function" (2026-12-09 / 10, ürün sayfası, analiz paketi): yeni sayfa parçası tarayıcıda
// önbellekte kalan ESKİ ortak parçadan yeni eklenen bir fonksiyonu arıyor (Instagram uygulama içi tarayıcı önbelleği,
// deploy'dan hemen sonra açık sekme). Derlenmiş içe aktarma kalıbı yalnız bu karışımda görülür → bir kez yenile.
const STALE_RE = /Failed to load chunk|ChunkLoadError|Loading chunk [\w-]+ failed|Loading CSS chunk|Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|\(0\s*,\s*[\w$]+\.[\w$]+\) is not a function/i;
export function isStaleBuildError(error: { message?: string; name?: string } | null | undefined): boolean {
  return STALE_RE.test(`${error?.name || ""} ${error?.message || ""}`);
}
// Son yenileme zamanı: sessionStorage; kapalıysa (bazı uygulama içi tarayıcılar / gizli mod hata fırlatır) window.name —
// eskiden sessionStorage hata verince hiç yenilenmeden çökme ekranı çıkıyordu.
const KEY = "yh-stale-reload";
function lastReload(): number {
  try { return Number(sessionStorage.getItem(KEY) || 0); } catch { /* kapalı */ }
  const m = /(?:^|;)yh-stale=(\d+)/.exec(window.name || "");
  return m ? Number(m[1]) : 0;
}
function markReload() {
  const now = String(Date.now());
  try { sessionStorage.setItem(KEY, now); return; } catch { /* kapalı */ }
  try { window.name = `${(window.name || "").replace(/(?:^|;)yh-stale=\d+/, "")};yh-stale=${now}`; } catch { /* yok */ }
}
export function reloadIfStaleBuild(error: { message?: string; name?: string } | null | undefined): boolean {
  try {
    if (!isStaleBuildError(error)) return false;
    if (Date.now() - lastReload() < 60_000) return false; // az önce yenilendi → döngü olmasın, çökme olarak kaydet
    markReload();
    window.location.reload();
    return true;
  } catch { return false; }
}

export function reportCrash(error: { message?: string; digest?: string } | null | undefined, where: "page" | "root") {
  try {
    // Parça (chunk) yenilemeye rağmen inmediyse kod hatası değil, çoğunlukla müşterinin bağlantısı (2026-12-19 23:03
    // attipas-marine: dosya sunucuda vardı) → panoda ayrı adla, gerçek çökmelerle karışmasın
    const head = isStaleBuildError(error as any) ? "Sayfa yüklenemedi (bağlantı / eski sürüm)" : where === "root" ? "Site tamamen çöktü" : "Sayfa çöktü";
    const msg = `${head}: ${String(error?.message || "bilinmeyen hata").replace(/\s+/g, " ").slice(0, 200)}${error?.digest ? ` (iz ${error.digest})` : ""}`;
    if (sent.has(msg)) return;
    sent.add(msg);
    void fetch("/api/client-error", {
      method: "POST",
      keepalive: true,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "crash", message: msg, path: window.location.pathname }),
    }).catch(() => { /* kayıt kritik değil */ });
  } catch { /* kayıt kritik değil */ }
}

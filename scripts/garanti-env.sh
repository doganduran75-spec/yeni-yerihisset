#!/usr/bin/env bash
# GARANTİ SANAL POS BİLGİLERİ → .env.local (kullanıcı 2026-12-16). Şifreler ekrana YAZILMAZ, sohbete / git'e gitmez.
# Sorar: iş yeri no, terminal no, PROVAUT / PROVOOS / PROVRFN şifreleri, 3D Secure anahtarı (48 hex).
# Sonra para çekmeden Garanti'ye sorar: PROVAUT ve PROVRFN şifreleri doğru mu (var olmayan siparişi sorgular / iade eder →
# "işlem bulunamadı" = şifre doğru, "Kimlik doğrulama başarısız" = yanlış). PROVOOS + 3D anahtarı ancak ödeme sayfası
# açılınca doğrulanır (1 TL'lik deneme). Ardından site yeniden başlar (pm2 reload). Yedek alır.
# Kullanım:  bash scripts/garanti-env.sh          (yalnız kontrol: bash scripts/garanti-env.sh --check)
set -euo pipefail
cd "$(dirname "$0")/.."
F=.env.local
[ -f "$F" ] || { echo "✗ $F bulunamadı"; exit 1; }

check() {
  node - <<'EOF'
const { loadEnvConfig } = require("@next/env");
loadEnvConfig(process.cwd(), false, { info() {}, error() {} });
const crypto = require("crypto");
const E = process.env;
const T = String(E.GARANTI_TERMINAL_ID || ""), M = String(E.GARANTI_MERCHANT_ID || "");
const prod = String(E.GARANTI_MODE || "TEST").toUpperCase() === "PROD";
const api = E.GARANTI_API_URL || (prod ? "https://sanalposprov.garanti.com.tr/VPServlet" : "https://sanalposprovtest.garantibbva.com.tr/VPServlet");
const H = (a, s) => crypto.createHash(a).update(Buffer.from(s, "latin1")).digest("hex").toUpperCase();
const tag = (x, n) => ((x.match(new RegExp(`<${n}>([\\s\\S]*?)</${n}>`)) || [])[1] || "").trim();
async function probe(type, user, pass) {
  if (!pass) return `✗ ${user} şifresi boş`;
  const oid = "YHKONTROL" + Date.now();
  const hash = H("sha512", oid + T + "" + "100" + "949" + H("sha1", pass + T.padStart(9, "0")));
  const extra = type === "orderinq" ? "<ListPageNum>0</ListPageNum>" : "";
  const xml = `<?xml version="1.0" encoding="UTF-8"?><GVPSRequest><Mode>${prod ? "PROD" : "TEST"}</Mode><Version>512</Version><Terminal><ProvUserID>${user}</ProvUserID><HashData>${hash}</HashData><UserID>${user}</UserID><ID>${T}</ID><MerchantID>${M}</MerchantID></Terminal><Customer><IPAddress>127.0.0.1</IPAddress><EmailAddress></EmailAddress></Customer><Order><OrderID>${oid}</OrderID><GroupID></GroupID></Order><Transaction><Type>${type}</Type>${extra}<Amount>100</Amount><CurrencyCode>949</CurrencyCode><CardholderPresentCode>0</CardholderPresentCode><MotoInd>N</MotoInd></Transaction></GVPSRequest>`;
  try {
    const r = await fetch(api, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: "data=" + encodeURIComponent(xml), signal: AbortSignal.timeout(20000) });
    const resp = tag(tag(await r.text(), "Transaction"), "Response");
    const msg = tag(resp, "ErrorMsg") || tag(resp, "SysErrMsg") || tag(resp, "Message");
    const rc = tag(resp, "ReasonCode");
    if (rc === "0651" || /kimlik|şifre/i.test(msg)) return `✗ ${user}: şifre YANLIŞ (Garanti: ${msg})`;
    if (/bulunamad/i.test(msg)) return `✓ ${user}: şifre doğru`;
    return `? ${user}: beklenmeyen cevap — ${tag(resp, "Code")} ${rc} ${msg}`;
  } catch (e) { return `✗ ${user}: Garanti'ye bağlanılamadı (${e.message})`; }
}
(async () => {
  console.log(`▸ Garanti (${prod ? "CANLI" : "TEST"}) — iş yeri ${M || "?"}, terminal ${T || "?"}`);
  const sk = String(E.GARANTI_STORE_KEY || "");
  console.log(/^[0-9A-Fa-f]{48}$/.test(sk) ? "✓ 3D anahtarı 48 hex karakter" : `✗ 3D anahtarı 48 hex karakter değil (${sk.length} karakter)`);
  console.log(E.GARANTI_PROVOOS_PASSWORD ? "✓ PROVOOS şifresi girili (ödeme sayfası 1 TL'lik denemede doğrulanır)" : "✗ PROVOOS şifresi boş");
  console.log(await probe("orderinq", "PROVAUT", E.GARANTI_PROVAUT_PASSWORD));
  console.log(await probe("refund", "PROVRFN", E.GARANTI_PROVRFN_PASSWORD));
})();
EOF
}

if [ "${1:-}" = "--check" ]; then check; exit 0; fi

ask() { local v; read -rp "$1: " v; echo "$v"; }
asks() { local v; read -rsp "$1 (ekranda görünmez): " v; echo >&2; echo "$v"; }
bad() { case "$1" in *"'"*|*"\\"*|*" "*|"") return 0;; *) return 1;; esac; }

MID=$(ask "İş yeri no (panel üstünde 'İş Yeri')")
TID=$(ask "Terminal no (panel üstünde 'Terminal')")
P_AUT=$(asks "PROVAUT şifresi")
P_OOS=$(asks "PROVOOS şifresi")
P_RFN=$(asks "PROVRFN şifresi")
SKEY=$(asks "3D Secure anahtarı (48 karakter)")
for x in "$MID" "$TID"; do [[ "$x" =~ ^[0-9]+$ ]] || { echo "✗ İş yeri / terminal no yalnız rakam olmalı"; exit 1; }; done
for x in "$P_AUT" "$P_OOS" "$P_RFN" "$SKEY"; do bad "$x" && { echo "✗ Şifrelerden biri boş ya da tırnak ( ' ), ters bölü ( \\ ) veya boşluk içeriyor — panelden değiştirip yeniden çalıştır"; exit 1; }; done

cp "$F" "$F.bak-$(date +%Y%m%d-%H%M%S)"
# Değer tek tırnakta; $ işareti \$ (Next .env'de $'ı değişken sanar)
setv() {
  local val="${2//\$/\\\$}"
  grep -v "^$1=" "$F" > "$F.tmp" || true
  printf "%s='%s'\n" "$1" "$val" >> "$F.tmp"
  mv "$F.tmp" "$F"
}
setv GARANTI_MODE PROD
setv GARANTI_MERCHANT_ID "$MID"
setv GARANTI_TERMINAL_ID "$TID"
setv GARANTI_PROVAUT_PASSWORD "$P_AUT"
setv GARANTI_PROVOOS_PASSWORD "$P_OOS"
setv GARANTI_PROVRFN_PASSWORD "$P_RFN"
setv GARANTI_STORE_KEY "$SKEY"
chmod 600 "$F"
echo "✓ .env.local güncellendi (yedek: $F.bak-…)"
check
pm2 reload ecosystem.config.js --update-env >/dev/null && echo "✓ Site yeniden başlatıldı"

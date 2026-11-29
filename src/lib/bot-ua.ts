// Eski / sahte tarayıcı kimliği (kullanıcı 2026-11-29: gmx.de bülten kaydı "Linux i686 … BonEcho/2.0" = 2007 Firefox
// deneme sürümüyle geldi — /iletisim'i doğrudan açıp 4 sn'de kayıt). Gerçek bir ziyaretçinin bugün böyle bir tarayıcıyla
// gelmesi mümkün değil; yalnız çok eski sürümler (kesin bot), yeni sürümlere dokunulmaz. Saf fonksiyon (regresyon dener).
export function looksFakeBrowser(ua: string | null | undefined): boolean {
  const u = String(ua ?? "");
  if (!u) return true;
  if (/BonEcho|GranParadiso|Minefield|Shiretoko|Namoroka/i.test(u)) return true; // Firefox 2–3.6 geliştirme adları
  if (/MSIE [1-9]\./.test(u)) return true;                                   // Internet Explorer 9 ve öncesi
  const ff = u.match(/Firefox\/(\d+)\./), cr = u.match(/Chrome\/(\d+)\./);
  if (ff && Number(ff[1]) < 60) return true;                                  // 2018 öncesi Firefox
  if (cr && Number(cr[1]) < 70) return true;                                  // 2019 öncesi Chrome
  if (/rv:1\.[0-9]\.[0-9]/.test(u) && /Gecko\/20(0\d|1[0-2])/.test(u)) return true;
  return false;
}

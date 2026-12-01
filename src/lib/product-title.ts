// ÜRÜN KARTI BAŞLIĞI (kullanıcı 2026-12-01: "DODURA BAREFOOT BOT - PREMİUM DERİ (SİYAH-SİYAH)" kartta 3 satır büyük harf
// eğik yazıyordu, kartlar birbirine benziyordu). Ürün adı DEĞİŞMEZ (pazaryeri / fatura / Google aynı); yalnız kartta
// parçalara ayrılıp gösterilir: marka (yeşil) + model, renk noktaları + renk adı, malzeme (küçük gri).
//   "Dodura Barefoot Bot - Premium Deri (Siyah-Siyah)" → marka Dodura, model "Barefoot Bot", malzeme "Premium Deri", renk "Siyah-Siyah"
//   "Attipas Robot Ayakkabı (Gri-Mavi)"                → marka Attipas, model "Robot Ayakkabı", renk "Gri-Mavi"
//   "YeriHisset Denge Barı"                            → marka YeriHisset, model "Denge Barı"
// Kalıba uymayan ad olduğu gibi gösterilir. Beğenilmezse geri alınabilir (kullanıcı: "deneyip olmaz ise geri alabiliriz").

export type TitleParts = { brand: string | null; model: string; material: string | null; color: string | null; colors: string[] };

const COLOR_HEX: Record<string, string> = {
  "siyah": "#1f1f1f", "beyaz": "#f7f7f2", "gri": "#9ca3af", "koyu gri": "#4b5563", "füme": "#4b5563",
  "yeşil": "#4d9a4a", "koyu yeşil": "#2f4a33", "haki": "#6b6b3a", "mavi": "#3b6fb6", "koyu mavi": "#1f3a68", "lacivert": "#1f2f55",
  "kahve": "#7a5230", "koyu kahve": "#4a3020", "kahverengi": "#7a5230", "koyu kahverengi": "#4a3020", "taba": "#a0663a", "natürel": "#d9b98c", "krep": "#e6d3a8", "bej": "#e8dcc4",
  "mercan": "#ef7d7b", "turuncu": "#f28a1a", "kırmızı": "#d23a3a", "koyu kırmızı": "#7a1f25", "bordo": "#6d1a2a",
  "pembe": "#f2a2bd", "fuşya": "#d4237a", "sarı": "#f2c94c", "çelik": "#7d8790", "mor": "#7a4fa0", "lila": "#b9a2d8",
};

/** Renk adı → nokta rengi (bilinmeyen renk → null, nokta çizilmez) */
export function colorHex(name: string): string | null {
  return COLOR_HEX[name.trim().toLocaleLowerCase("tr-TR")] ?? null;
}

export function splitTitle(title: string, brandName?: string | null): TitleParts {
  const t = String(title || "").trim();
  const m = t.match(/^(.*?)\s*\(([^()]+)\)\s*$/);
  let head = m ? m[1].trim() : t;
  const color = m ? m[2].trim() : null;
  let material: string | null = null;
  const dash = head.match(/^(.*?)\s+[-–]\s+(.+)$/);
  if (dash) { head = dash[1].trim(); material = dash[2].trim(); }
  let brand: string | null = null;
  const b = String(brandName || "").trim();
  if (b && head.toLocaleLowerCase("tr-TR").startsWith(b.toLocaleLowerCase("tr-TR") + " ")) {
    brand = head.slice(0, b.length);
    head = head.slice(b.length).trim();
  }
  const colors = color ? color.split(/\s*-\s*/).filter(Boolean) : [];
  return { brand, model: head, material, color, colors };
}

// Alt menüdeki "Hangi mağaza?" paneli için mağaza kartı görselleri (kullanıcı 2026-12-06: seçim görselli olsun —
// Yetişkin'de yetişkin ayakkabısı, İlkadım'da ilkadım ayakkabısı). Herkese açık görsel adresleri; 60 sn önbellek.
import { segmentImages } from "@/lib/segment-covers";

export const dynamic = "force-static";
export const revalidate = 60;

export async function GET() {
  try {
    return Response.json(await segmentImages());
  } catch {
    return Response.json({});
  }
}

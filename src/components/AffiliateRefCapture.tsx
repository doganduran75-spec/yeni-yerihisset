"use client";

import { useEffect } from "react";
import { setCampaign } from "@/lib/track";
import { useCartStore } from "@/store/useCartStore";

// Satış ortaklığı takibinin İLK halkası: ?ref=KOD ile gelen ziyaretçiyi yakalar.
//  1) affiliate_ref çerezini yazar (30 gün) — checkout bunu okuyup siparişi
//     ilgili affiliate'e bağlar (komisyon). KURAL: İLK TIKLAMA KAZANIR — geçerli
//     bir ref çerezi varken başka bir ref linkiyle gelinirse çerez DEĞİŞMEZ ve
//     süresi de uzamaz (30 gün ilk tıklamadan sayılır). Geçersiz/pasif kod
//     çerezde kalmaz (tıklama API'si reddederse çerez silinir).
//  2) /api/affiliate/click çağrısıyla tıklamayı kaydeder (istatistik).
//  3) URL'den ref'i temizler (paylaşımda kod sızmasın, adres temiz kalsın).
// Kök layout'a bir kez mount edilir; yalnız landing'deki ilk URL'yi okur.

const doneCodes = new Set<string>(); // aynı sekmede tekrar tetiklenmesin

export default function AffiliateRefCapture() {
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const code = params.get("ref");
      if (!code) return;

      // 30 gün geçerli çerez (checkout siparişte okur) — yalnız henüz yoksa (ilk tıklama kazanır)
      const existing = document.cookie.match(/(?:^|; )affiliate_ref=([^;]+)/)?.[1];
      const isNew = !existing;
      if (isNew) {
        document.cookie = `affiliate_ref=${encodeURIComponent(code)}; path=/; max-age=${60 * 60 * 24 * 30}; SameSite=Lax`;
      }

      // İstatistik (first-party analitik) → kaynak tablosunda "satış ortağı · KOD"
      // satırı olarak görünsün (ziyaret/sepet/satın alma/ciro). Ziyaret, komisyonu
      // alacak KAZANAN ref'e yazılır (çerezdeki ilk kod) — sonradan başka ref
      // linkiyle gelinse de ayrı bir "satış ortağı" ziyareti açılıp satış ona
      // görünmesin; istatistik ile komisyon aynı ortağı göstersin.
      let winner = code;
      if (existing) { try { winner = decodeURIComponent(existing); } catch { winner = existing; } }
      setCampaign("satış ortağı", winner);

      // Tıklamayı bir kez kaydet (oturum + sekme bazında koru)
      const guardKey = `yh:affClick:${code}`;
      let already = false;
      try { already = sessionStorage.getItem(guardKey) === "1"; } catch { /* özel mod */ }
      if (!already && !doneCodes.has(code)) {
        doneCodes.add(code);
        try { sessionStorage.setItem(guardKey, "1"); } catch { /* yut */ }
        fetch("/api/affiliate/click", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ code, path: window.location.pathname }),
          keepalive: true,
        }).then(async (r) => {
          // Kod geçersiz/pasif → az önce yazdığımız çerezi geri al (sonraki geçerli ref'i engellemesin)
          if (r.status === 404 && isNew) document.cookie = "affiliate_ref=; path=/; max-age=0; SameSite=Lax";
          // Ortağın kuponu sepete kendiliğinden (kullanıcı 2026-12-10) — sepette diğer kuponlarla birleşir, sepette denetlenir
          const j = await r.json().catch(() => null);
          if (j?.coupon) useCartStore.getState().addCouponCode(String(j.coupon));
        }).catch(() => { /* takip kritik değil */ });
      }

      // URL'den ref'i çıkar; diğer parametreleri koru
      params.delete("ref");
      const qs = params.toString();
      const newUrl = window.location.pathname + (qs ? `?${qs}` : "") + window.location.hash;
      window.history.replaceState(null, "", newUrl);
    } catch {
      /* takip kritik değil, sayfayı bozma */
    }
  }, []);

  return null;
}

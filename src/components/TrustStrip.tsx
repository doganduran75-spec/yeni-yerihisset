import { Truck, RefreshCcw, Smile } from "lucide-react";

// MAĞAZA GÜVEN ŞERİDİ (kullanıcı 2026-12-01): her kartta tekrar eden "ÜCRETSİZ KARGO" etiketi yerine başlığın altında tek,
// ince şerit — ürün sayfasındaki "Sepete Ekle" altı kutularının küçük hâli; ürünleri aşağı itmesin diye tek satır.
// Her ürün ücretsiz kargolu değilse ilk kutu eşiği söyler (ör. "₺1.500 üzeri ücretsiz kargo") ve kart etiketleri kalır.
export default function TrustStrip({ freeLabel = "Ücretsiz Kargo" }: { freeLabel?: string }) {
  const items = [
    { icon: Truck, label: freeLabel },
    { icon: RefreshCcw, label: "Kolay İade-Değişim" },
    { icon: Smile, label: "%100 Müşteri Memnuniyeti" },
  ];
  return (
    <div data-trust-strip className="grid grid-cols-3 gap-2 md:max-w-2xl mb-4 md:mb-6">
      {items.map(({ icon: Icon, label }) => (
        <div key={label} className="flex items-center gap-1 md:gap-2 rounded-xl bg-white border border-olive-200 px-1.5 py-1.5 md:px-3 md:py-2">
          <Icon size={16} className="text-olive-600 shrink-0" aria-hidden />
          <span className="text-[11px] md:text-xs font-bold leading-tight text-slate-800">{label}</span>
        </div>
      ))}
    </div>
  );
}

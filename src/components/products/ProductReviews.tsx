"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { Star, MessageSquare, Loader2, User } from "lucide-react";
import { reviewOriginBadge } from "@/config/review-origins";
import ReadMore from "@/components/ReadMore";

interface Review {
  id: string;
  user_name: string;
  origin: string;   // "Trendyol müşterisi", "Instagram'dan"… (elle eklenen yorum; boşsa yok)
  rating: number;
  comment: string;
  created_at: string;
  images: string[];
  reply: string;    // mağaza yanıtı (MIG 20261231; boşsa yok)
}

export default function ProductReviews({ productId, categoryId }: { productId: string; categoryId?: string | null }) {
  const [reviews, setReviews] = useState<Review[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchReviews();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [productId, categoryId]);

  async function fetchReviews() {
    setLoading(true);

    // Ayar açık: AYNI KATEGORİDEKİ ürünlerin yorumları (bota gelen yorum tüm botlarda; Attipas'ta görünmez —
    // kullanıcı 2026-11-21, eskiden tüm ürünlerin yorumları her yerdeydi). Kapalı: yalnız bu ürününkiler.
    const { data: settingRow } = await (supabase as any)
      .from("settings")
      .select("product_reviews_show_all")
      .limit(1)
      .maybeSingle();
    const showAll = settingRow?.product_reviews_show_all ?? true;

    let query = (supabase as any)
      .from("order_reviews")
      .select(
        "id, user_id, author_name, origin, comment, store_reply, rating_overall, rating_shipping, rating_quality, rating_communication, images, created_at, products!inner(category_id)"
      )
      .eq("is_approved", true)
      .order("created_at", { ascending: false });

    query = showAll && categoryId ? query.eq("products.category_id", categoryId) : query.eq("product_id", productId);

    const { data } = await query;

    // Yorumcu adı: profiller herkese kapalı (KVKK) → güvenli fonksiyon "Ad S." döner
    const ids = [...new Set(((data as any[]) ?? []).map((r) => r.user_id).filter(Boolean))];
    const nameById = new Map<string, string>();
    if (ids.length) {
      const { data: names } = await (supabase as any).rpc("review_author_names", { p_user_ids: ids });
      for (const n of (names as any[]) ?? []) if (n.display_name) nameById.set(n.user_id, n.display_name);
    }

    const formatted: Review[] = ((data as any[]) ?? []).map((r) => {
      const nums = [r.rating_shipping, r.rating_quality, r.rating_communication].filter(
        (x) => typeof x === "number"
      ) as number[];
      const avg = typeof r.rating_overall === "number" ? r.rating_overall // yeni biçim: genel puan
        : nums.length ? Math.round(nums.reduce((a, b) => a + b, 0) / nums.length) : 5;
      const name = r.author_name || nameById.get(r.user_id) || "Müşteri"; // elle eklenen yorum: panelde yazılan ad
      return {
        id: r.id,
        user_name: name,
        origin: reviewOriginBadge(r.origin),
        rating: avg,
        comment: r.comment || "",
        created_at: r.created_at || new Date().toISOString(),
        images: Array.isArray(r.images) ? r.images : [],
        reply: (r.store_reply || "").trim(),
      };
    });

    setReviews(formatted);
    setLoading(false);
  }

  const averageRating =
    reviews.length > 0
      ? reviews.reduce((acc, curr) => acc + curr.rating, 0) / reviews.length
      : 0;

  return (
    <div className="space-y-8 mt-16 pt-16 border-t border-slate-100">
      <div className="space-y-2">
        <h3 className="text-2xl font-black text-slate-900">Müşteri Yorumları</h3>
        {/* Yorum yokken boş yıldız + "0.0 (0 Değerlendirme)" yazmasın; aşağıda "Henüz yorum yapılmamış" yeter (kullanıcı 2026-11-29) */}
        {reviews.length > 0 && (
        <div className="flex items-center gap-3" data-review-summary>
          <div className="flex items-center text-yellow-500">
            {[1, 2, 3, 4, 5].map((s) => (
              <Star
                key={s}
                size={20}
                fill={s <= Math.round(averageRating) ? "currentColor" : "none"}
                className={s <= Math.round(averageRating) ? "text-yellow-500" : "text-slate-200"}
              />
            ))}
          </div>
          <span className="text-lg font-bold">{averageRating.toFixed(1)}</span>
          <span className="text-slate-400">({reviews.length} Değerlendirme)</span>
        </div>
        )}
      </div>

      <div className="space-y-6">
        {loading ? (
          <div className="flex flex-col items-center justify-center py-16 text-slate-400 space-y-4">
            <Loader2 className="animate-spin" size={32} />
            <p>Yorumlar yükleniyor...</p>
          </div>
        ) : reviews.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 bg-slate-50 rounded-3xl border-2 border-dashed text-slate-400 space-y-4">
            <MessageSquare size={48} className="opacity-20" />
            <p className="font-medium">Henüz yorum yapılmamış.</p>
          </div>
        ) : (
          <div className="grid gap-6">
            {reviews.map((review) => (
              <div
                key={review.id}
                className="bg-white p-6 rounded-3xl border border-slate-100 shadow-sm space-y-4"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 bg-olive-50 text-olive-600 rounded-full flex items-center justify-center">
                      <User size={20} />
                    </div>
                    <div>
                      <h5 className="font-bold text-slate-900">
                        {review.user_name}
                        {review.origin && <span className="ml-2 align-middle text-[11px] font-semibold text-olive-700 bg-olive-50 px-2 py-0.5 rounded-full">{review.origin}</span>}
                      </h5>
                      <p className="text-[10px] text-slate-400 font-bold uppercase">
                        {new Date(review.created_at).toLocaleDateString("tr-TR")}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center text-yellow-500 gap-0.5">
                    {[1, 2, 3, 4, 5].map((s) => (
                      <Star
                        key={s}
                        size={14}
                        fill={s <= review.rating ? "currentColor" : "none"}
                        className={s <= review.rating ? "text-yellow-500" : "text-slate-100"}
                      />
                    ))}
                  </div>
                </div>

                {review.comment && (
                  // Uzun yorum 7 satırda kesilir, "Devamını oku" ile açılır (kullanıcı 2026-11-19)
                  <ReadMore lines={7}>
                    <p className="text-slate-600 leading-relaxed italic whitespace-pre-line">&quot;{review.comment}&quot;</p>
                  </ReadMore>
                )}

                {review.images.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {review.images.map((img, i) => (
                      <Image
                        key={i}
                        src={img}
                        alt={`Yorum görseli ${i + 1}`}
                        width={80}
                        height={80}
                        className="w-20 h-20 object-cover rounded-xl border border-slate-100"
                      />
                    ))}
                  </div>
                )}

                {review.reply && (
                  <div className="ml-3 border-l-2 border-olive-300 bg-olive-50/60 rounded-r-xl px-4 py-3">
                    <p className="text-xs font-semibold text-olive-800 mb-1">YeriHisset yanıtı</p>
                    <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-line">{review.reply}</p>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

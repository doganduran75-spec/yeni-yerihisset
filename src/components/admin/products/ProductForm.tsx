"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import RichTextEditor from "@/components/admin/RichTextEditor";
import { isPlainText, plainToHtml } from "@/lib/safe-html";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { supabase } from "@/lib/supabase";
import { shrinkImage, fileExt } from "@/lib/image-shrink";
import { Loader2, Upload, X, ChevronLeft, Save, Copy, ImagePlus, GripVertical, Trash2, Plus } from "lucide-react";
import { siteAlert, siteConfirm } from "@/components/ui/site-dialog";
import Link from "next/link";
import { cn } from "@/lib/utils";
import { sortByVariantValue } from "@/lib/variant-sort";
import ImageInfo from "@/components/admin/products/ImageInfo";

interface ProductFormProps {
  productId?: string;
  initialData?: any;
}

export default function ProductForm({ productId, initialData }: ProductFormProps) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);

  const [categories, setCategories] = useState<any[]>([]);
  const [brands, setBrands] = useState<any[]>([]);
  const [models, setModels] = useState<any[]>([]); // kategorinin alt kırılımı (yalnız panel)
  const [variantGroups, setVariantGroups] = useState<any[]>([]);

  const [formData, setFormData] = useState({
    title: "",
    price: "",
    stock: "",
    category_id: "",
    model_id: "",
    brand_id: "",
    short_description: "",
    description: "",
    images: [] as string[],
    google_image: "", // Google Alışveriş / Meta kataloğunda ana görsel (boş = kapak)
    tags: [] as string[],
    has_variants: false,
    selected_group_id: "",
    variants: [] as any[],
    variants_have_images: false, // Her varyasyon için ayrı foto?
    is_active: true,
    taban_option_id: "", // ürün seviyesinde Taban (variant_options id)
    saya_option_id: "",  // ürün seviyesinde Saya  (variant_options id)
  });
  const [uploadingVariantIdx, setUploadingVariantIdx] = useState<number | null>(null);

  const [tagInput, setTagInput] = useState("");
  const [dragIndex, setDragIndex] = useState<number | null>(null);

  useEffect(() => {
    fetchMetadata();
    if (initialData) {
      setFormData({
        ...initialData,
        price: initialData.price?.toString() || "",
        stock: initialData.stock?.toString() || "",
        category_id: initialData.category_id || "",
        model_id: initialData.model_id || "",
        brand_id: initialData.brand_id || "",
        short_description: initialData.short_description || "",
        google_image: initialData.google_image || "",
        tags: initialData.tags || [],
        variants: sortByVariantValue(
          initialData.product_variants?.map((v: any) => ({
            ...v,
            price: v.price?.toString() || "",
            compare_at_price: v.compare_at_price?.toString() || "",
            stock: v.stock?.toString() || "",
            barcode: v.barcode || "",
            trendyol_psf: v.trendyol_psf?.toString() || "",
            trendyol_price: v.trendyol_price?.toString() || "",
            value: v.variant_options?.value,
            image_url: v.image_url || "",
          })) || [],
          (v) => v.value
        ),
        taban_option_id: initialData.taban_option_id || "",
        saya_option_id: initialData.saya_option_id || "",
        variants_have_images:
          initialData.product_variants?.some((v: any) => v.image_url) || false,
      });
    }
  }, [initialData]);

  const handleTagKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault();
      const tag = tagInput.trim().replace(",", "");
      if (tag && !formData.tags.includes(tag)) {
        setFormData({ ...formData, tags: [...formData.tags, tag] });
      }
      setTagInput("");
    }
  };

  const removeTag = (tagToRemove: string) => {
    setFormData({ ...formData, tags: formData.tags.filter((t) => t !== tagToRemove) });
  };

  function handleImageDragOver(e: React.DragEvent, toIdx: number) {
    e.preventDefault();
    if (dragIndex === null || dragIndex === toIdx) return;
    const imgs = [...formData.images];
    const [moved] = imgs.splice(dragIndex, 1);
    imgs.splice(toIdx, 0, moved);
    setFormData((p) => ({ ...p, images: imgs }));
    setDragIndex(toIdx);
  }

  async function fetchMetadata() {
    const [cats, brnds, vgrps, mdls] = await Promise.all([
      supabase.from("categories").select("id, name"),
      supabase.from("brands").select("id, name"),
      supabase.from("variant_groups").select("id, name, variant_options(id, value)"),
      (supabase as any).from("product_models").select("id, category_id, code, name").order("code"),
    ]);
    setCategories(cats.data || []);
    setBrands(brnds.data || []);
    setVariantGroups(vgrps.data || []);
    setModels(mdls.data || []);
  }

  const turkishToSlug = (text: string) => {
    return text
      .toString()
      .toLowerCase()
      .trim()
      .replace(/\s+/g, "-")
      .replace(/[ğĞ]/g, "g")
      .replace(/[üÜ]/g, "u")
      .replace(/[şŞ]/g, "s")
      .replace(/[ıİ]/g, "i")
      .replace(/[öÖ]/g, "o")
      .replace(/[çÇ]/g, "c")
      .replace(/[^\w-]+/g, "")
      .replace(/--+/g, "-");
  };

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    setUploading(true);
    try {
      const newImages = [...formData.images];
      for (const raw of Array.from(files)) {
        const file = await shrinkImage(raw); // en çok 1600 px WebP (ilk hazırlama yavaşlığı — 2026-11-23)
        const fileName = `${Math.random().toString(36).substring(2)}.${fileExt(file)}`;
        const filePath = `products/${fileName}`;

        const { error: uploadError } = await supabase.storage.from("product-images").upload(filePath, file, { contentType: file.type });
        if (uploadError) throw uploadError;

        const { data: { publicUrl } } = supabase.storage.from("product-images").getPublicUrl(filePath);
        newImages.push(publicUrl);
      }
      setFormData((prev) => ({ ...prev, images: newImages }));
    } catch (error) {
      console.error("Error uploading image:", error);
      alert("Görsel yüklenirken hata oluştu.");
    } finally {
      setUploading(false);
    }
  }

  async function handleVariantImageUpload(idx: number, e: React.ChangeEvent<HTMLInputElement>) {
    const raw = e.target.files?.[0];
    if (!raw) return;
    setUploadingVariantIdx(idx);
    try {
      const file = await shrinkImage(raw);
      const filePath = `products/variants/${Date.now()}-${Math.random().toString(36).slice(2)}.${fileExt(file)}`;
      const { error } = await supabase.storage.from("product-images").upload(filePath, file, { contentType: file.type });
      if (error) throw error;
      const { data: { publicUrl } } = supabase.storage.from("product-images").getPublicUrl(filePath);
      handleVariantChange(idx, "image_url", publicUrl);
    } catch {
      alert("Görsel yüklenirken hata oluştu.");
    } finally {
      setUploadingVariantIdx(null);
    }
  }

  function handleVariantChange(index: number, field: string, value: any) {
    const newVariants = [...formData.variants];
    newVariants[index] = { ...newVariants[index], [field]: value };
    setFormData((prev) => ({ ...prev, variants: newVariants }));
  }

  // Bu renk kombinasyonunda üretilmeyen numarayı kaldır (Kaydet'te silinir: fiyat / stok listelerinden, pazaryeri
  // eşleşmesinden çıkar). Siparişi olan numara silinmez (sipariş geçmişi ürüne bağlı kalmalı) → pasif bırakılır.
  async function removeVariantRow(idx: number) {
    const v: any = formData.variants[idx];
    if (!v) return;
    if (v.id) {
      const sb = supabase as any;
      const [{ count: orders }, { count: waiting }] = await Promise.all([
        sb.from("order_items").select("id", { count: "exact", head: true }).eq("variant_id", v.id),
        sb.from("stock_notifications").select("id", { count: "exact", head: true }).eq("variant_id", v.id).eq("status", "pending"),
      ]);
      if (orders) {
        siteAlert({ title: "Silinemez", message: `${v.value} numaranın ${orders} siparişi var. Sipariş geçmişi bozulmasın diye silinmez — “Aktif” işaretini kaldırıp pasif bırak.`, tone: "danger" });
        return;
      }
      const notes = [
        Number(v.stock) > 0 ? `Stokta ${v.stock} adet görünüyor.` : "",
        waiting ? `${waiting} kişi bu numara için “stoğa girince haber ver” bekliyor; talepleri boşa düşer.` : "",
      ].filter(Boolean).join(" ");
      if (!(await siteConfirm({ title: `${v.value} numara kaldırılsın mı?`, message: `Kaydedince bu numara silinir; fiyat ve stok listelerinden, pazaryeri eşleşmesinden çıkar.${notes ? " " + notes : ""} Kaydetmeden çıkarsan hiçbir şey değişmez.`, confirmText: "Kaldır", tone: "danger" }))) return;
    }
    setFormData((prev) => ({ ...prev, variants: prev.variants.filter((_, i) => i !== idx) }));
  }

  // Ürünün numara grubu: seçilen grup; kayıtlı üründe numaralardan bulunur
  const currentGroup = variantGroups.find((g) => g.id === formData.selected_group_id)
    || variantGroups.find((g) => (g.variant_options || []).some((o: any) => formData.variants.some((v: any) => v.variant_option_id === o.id)));

  // Sonradan üretilen numarayı ekle (grubu yeniden seçmek bütün numaraları sıfırlar — bunu kullan)
  function addVariantOption(optionId: string) {
    const group = currentGroup;
    const opt = group?.variant_options?.find((o: any) => o.id === optionId);
    if (!opt) return;
    const row = {
      variant_option_id: opt.id, value: opt.value, sku: "", barcode: "", price: formData.price || "0", compare_at_price: "",
      stock: "0", trendyol_psf: "", trendyol_price: "", is_active: true, image_url: "",
    };
    setFormData((prev) => ({ ...prev, variants: sortByVariantValue([...prev.variants, row as any], (x: any) => x.value) }));
  }

  function handleGroupSelect(groupId: string) {
    const group = variantGroups.find((g) => g.id === groupId);
    if (!group) return;

    const initialVariants = sortByVariantValue(group.variant_options, (o: any) => o.value).map((opt: any) => ({
      variant_option_id: opt.id,
      value: opt.value,
      sku: "",
      barcode: "",
      price: formData.price || "0",
      compare_at_price: "",
      stock: "0",
      trendyol_psf: "",
      trendyol_price: "",
      is_active: true,
      image_url: "",
    }));

    setFormData((prev) => ({ ...prev, selected_group_id: groupId, variants: initialVariants }));
  }

  async function handleClone() {
    if (!confirm("Bu ürün kopyalansın mı? Kopyada stok 0 olur; barkod ve stok kodu boş gelir, yeni ürüne girilir.")) return;

    setLoading(true);
    try {
      const baseTitle = `${formData.title} (Kopya)`;
      const baseSlug = `${turkishToSlug(formData.title)}-kopya-${Math.random().toString(36).substring(2, 7)}`;

      const payload = {
        title: baseTitle,
        slug: baseSlug,
        price: parseFloat(formData.price) || 0,
        stock: 0, // kopyada stok yok — stok gerçek mal sayısı; kopyalanırsa sayılmamış ürün satılır
        category_id: formData.category_id || null,
        model_id: formData.model_id || null,
        brand_id: formData.brand_id || null,
        short_description: formData.short_description,
        description: formData.description,
        images: formData.images,
        tags: formData.tags,
        is_active: false,
        has_variants: formData.has_variants,
      };

      const { data, error } = await supabase.from("products").insert(payload).select().single();
      if (error) throw error;

      const newProductId = data.id;

      if (formData.has_variants && newProductId) {
        const variantsPayload = formData.variants.map((v) => ({
          product_id: newProductId,
          variant_option_id: v.variant_option_id,
          // Barkod ve stok kodu kopyalanmaz (aynı barkod iki üründe olamaz — pazaryeri karışır); yeni ürüne girilir
          sku: null,
          barcode: null,
          price: parseFloat(v.price) || 0,
          compare_at_price: v.compare_at_price !== "" ? parseFloat(v.compare_at_price) : null,
          stock: 0, // stok kopyalanmaz (varyantlar aynı olsa da)
          trendyol_psf: v.trendyol_psf !== "" ? parseFloat(v.trendyol_psf) : null,
          trendyol_price: v.trendyol_price !== "" ? parseFloat(v.trendyol_price) : null,
          is_active: v.is_active,
          image_url: formData.variants_have_images ? (v.image_url || null) : null,
        }));

        const { data: savedVariants, error: variantError } = await supabase.from("product_variants").insert(variantsPayload).select();
        if (variantError) throw variantError;
      }

      alert("Ürün başarıyla kopyalandı. Yeni ürüne yönlendiriliyorsunuz.");
      router.push(`/admin/products/${newProductId}`);
      router.refresh();
    } catch (error: any) {
      alert("Kopyalama sırasında hata oluştu: " + error.message);
    } finally {
      setLoading(false);
    }
  }

  // Barkod / SKU tekrar kontrolü — KAYDETMEDEN önce (yarım kayıt olmasın). Veritabanı kuralı da reddeder (20261130);
  // bu ön kontrol hangi kodun nerede kullanıldığını tek mesajda söyler. Pasif ürünler dahil.
  async function codeProblems(): Promise<string | null> {
    if (!formData.has_variants) return null;
    const norm = (x: string) => (x || "").trim().toUpperCase();
    const dupIn = (key: "barcode" | "sku") => {
      const seen = new Map<string, string>();
      const out: string[] = [];
      for (const v of formData.variants) {
        const k = norm(v[key]);
        if (!k) continue;
        if (seen.has(k)) out.push(`${key === "barcode" ? "Barkod" : "SKU"} ${v[key].trim()}: bu üründe hem ${seen.get(k)} hem ${v.value} numarasında`);
        else seen.set(k, v.value);
      }
      return out;
    };
    const own = [...dupIn("barcode"), ...dupIn("sku")];
    if (own.length) return own.join("\n");
    const { data, error } = await (supabase as any).rpc("variant_code_conflicts", {
      p_product: productId || null,
      p_barcodes: formData.variants.map((v) => v.barcode).filter((x) => x && x.trim()),
      p_skus: formData.variants.map((v) => v.sku).filter((x) => x && x.trim()),
    });
    if (error) return null; // ön kontrol çalışmazsa veritabanı kuralı yine korur
    const rows = (data as any[]) || [];
    return rows.length
      ? rows.map((r) => `${r.kind} ${r.code} başka bir üründe kayıtlı: ${r.product_title || "ürün"}${r.size ? ` — ${r.size}` : ""}`).join("\n")
      : null;
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);

    try {
      const problems = await codeProblems();
      if (problems) {
        alert(`Kaydedilmedi — aynı kod iki yerde olamaz:\n\n${problems}\n\nKodu düzelt ya da boşalt, sonra tekrar kaydet.`);
        return;
      }
      const slug = turkishToSlug(formData.title);
      // Fiyat bu sayfada YOK (Fiyatlar sayfası); stok yalnız YENİ üründe ilk değer olarak girilir,
      // sonra Stok Yönetimi'nden değişir — form açıkken pazaryeri siparişiyle değişen stok ezilmesin.
      const payload: Record<string, unknown> = {
        title: formData.title,
        slug: slug,
        category_id: formData.category_id || null,
        model_id: formData.model_id || null,
        brand_id: formData.brand_id || null,
        short_description: formData.short_description,
        description: formData.description,
        images: formData.images,
        google_image: formData.google_image && formData.images.includes(formData.google_image) ? formData.google_image : null,
        tags: formData.tags,
        is_active: formData.is_active,
        has_variants: formData.has_variants,
        taban_option_id: formData.taban_option_id || null,
        saya_option_id: formData.saya_option_id || null,
      };

      let finalId = productId;
      let createdInactive = false;

      if (productId) {
        // Yayına alma EN SONDA (numaralar kaydedildikten sonra): fiyat kuralı (require_price_to_activate) aktif numaraya
        // bakar — numaralar o an veritabanında kapalıysa formda açılmış olsalar da "fiyat yok" diye reddediliyordu (2026-11-03)
        const rest = { ...payload };
        delete rest.is_active;
        const { error } = await supabase.from("products").update(rest as any).eq("id", productId);
        if (error) throw error;
      } else {
        // Yeni ürün PASİF oluşturulur: fiyatı girilmeden yayına alınamaz (Fiyatlar sayfası)
        createdInactive = formData.is_active;
        const { data, error } = await supabase.from("products")
          .insert({ ...payload, is_active: false, price: 0, stock: parseInt(formData.stock) || 0 } as any)
          .select().single();
        if (error) throw error;
        finalId = data.id;
      }

      if (formData.has_variants && finalId) {
        // YIKICI OLMAYAN kaydetme: mevcut varyantların ID'lerini KORU.
        // (Eskiden hepsi silinip yeniden eklenirdi → variant_id'ye ON DELETE
        // CASCADE bağlı stok_bildirimleri/sipariş kalemleri de silinirdi.)
        const { data: existing } = await supabase
          .from("product_variants")
          .select("id, variant_option_id")
          .eq("product_id", finalId);
        const existingByOption = new Map(
          ((existing as any[]) || []).map((e) => [e.variant_option_id, e.id])
        );
        const formOptionIds = new Set(formData.variants.map((v) => v.variant_option_id));

        // Yalnızca formdan KALDIRILAN bedenleri sil (gerçekten yok edilenler)
        const toDelete = ((existing as any[]) || [])
          .filter((e) => !formOptionIds.has(e.variant_option_id))
          .map((e) => e.id);
        if (toDelete.length) {
          await supabase.from("product_variants").delete().in("id", toDelete);
        }

        // Yeni eklenen numaraya başlangıç fiyatı: üründeki mevcut satış fiyatı (yoksa 0 →
        // Fiyatlar sayfasından girilene kadar satılamaz). Fiyatlar burada DÜZENLENMEZ.
        const { data: priced } = await supabase.from("product_variants")
          .select("price, compare_at_price").eq("product_id", finalId).gt("price", 0).limit(1);
        const basePrice = Number((priced as any[])?.[0]?.price ?? 0);
        const baseList = (priced as any[])?.[0]?.compare_at_price ?? null;

        // Var olanı GÜNCELLE (id korunur; fiyat ve stok dokunulmaz), yeni olanı EKLE
        for (const v of formData.variants) {
          const row = {
            product_id: finalId,
            variant_option_id: v.variant_option_id,
            sku: v.sku?.trim() || null, // boşsa boş kalır (eskiden "Dod-40" gibi uydurulurdu → ürünler arası tekrar; SKU artık tekil)
            barcode: v.barcode || null,
            is_active: v.is_active,
            image_url: formData.variants_have_images ? (v.image_url || null) : null,
          };
          const existingId = existingByOption.get(v.variant_option_id);
          if (existingId) {
            const { error: upErr } = await supabase.from("product_variants").update(row).eq("id", existingId);
            if (upErr) throw upErr;
          } else {
            const { error: insErr } = await supabase.from("product_variants")
              .insert({ ...row, price: basePrice, compare_at_price: baseList, stock: parseInt(v.stock) || 0 });
            if (insErr) throw insErr;
          }
        }
      }

      if (productId) {
        const { error } = await supabase.from("products").update({ is_active: formData.is_active } as any).eq("id", productId);
        if (error) throw error;
      }

      // Stok değiştiyse pazaryerlerine (Trendyol) hemen gönderilsin — kuyruğu
      // veritabanı tetikleyicisi doldurdu; burada yalnız işleyiciyi dürtüyoruz.
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (session?.access_token) {
          fetch("/api/admin/integrations/trendyol", {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` },
            body: JSON.stringify({ action: "kick" }),
            keepalive: true,
          }).catch(() => {});
        }
      } catch { /* kritik değil: dakikalık cron zaten gönderir */ }

      if (createdInactive) {
        alert("Ürün PASİF olarak oluşturuldu. Fiyatlar sayfasından satış fiyatını girip ürünü yayına alabilirsin.");
      }
      router.push("/admin/products");
      router.refresh();
    } catch (error: any) {
      const msg = String(error?.message || "");
      const noOpenSize = formData.has_variants && !formData.variants.some((v) => v.is_active);
      alert(!msg.includes("PRICE_REQUIRED_TO_ACTIVATE") ? "Hata: " + msg
        : noOpenSize ? "Hiçbir numara açık değil — ürün yayına alınamaz. Varyantlar bölümünde en az bir numaranın Aktif kutusunu işaretle."
        : "Açık numaraların satış fiyatı yok — fiyatsız ürün yayına alınamaz. Önce Admin › Fiyatlar sayfasından fiyat gir.");
    } finally {
      setLoading(false);
    }
  }

  // Taban/Saya: adı "Taban"/"Saya" olan varyasyon gruplarının seçenekleri.
  const groupNameEq = (g: any, name: string) =>
    (g.name || "").trim().toLocaleLowerCase("tr-TR") === name;
  const tabanOptions: any[] = variantGroups.find((g) => groupNameEq(g, "taban"))?.variant_options ?? [];
  const sayaOptions: any[] = variantGroups.find((g) => groupNameEq(g, "saya"))?.variant_options ?? [];
  // Stok varyant grubu seçicisinde Taban/Saya gruplarını gösterme (bunlar
  // numara-stok değil, ürün niteliğidir).
  const stockGroups = variantGroups.filter((g) => !groupNameEq(g, "taban") && !groupNameEq(g, "saya"));

  return (
    <form onSubmit={handleSubmit} className="space-y-10 pb-20">
      {/* ── Sticky Header ── */}
      <div className="flex items-center justify-between sticky top-0 z-20 bg-white/80 backdrop-blur-md py-4 border-b">
        <div className="flex items-center gap-4">
          <Link href="/admin/products" className="p-2 hover:bg-slate-100 rounded-full transition-colors">
            <ChevronLeft size={24} />
          </Link>
          <div>
            <h1 className="text-2xl font-black tracking-tight">{productId ? "Ürünü Düzenle" : "Yeni Ürün Ekle"}</h1>
            <p className="text-sm text-muted-foreground">{formData.title || "Ürün Detayları"}</p>
          </div>
        </div>
        <div className="flex gap-3">
          <Button type="button" variant="outline" onClick={() => router.back()}>Vazgeç</Button>
          {productId && (
            <Button type="button" variant="secondary" onClick={handleClone} className="font-bold gap-2 px-6" disabled={loading}>
              <Copy size={16} /> Ürünü Kopyala
            </Button>
          )}
          <Button type="submit" disabled={loading || uploading} className="bg-blue-600 hover:bg-blue-700 font-bold px-8">
            {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
            {productId ? "Değişiklikleri Kaydet" : "Ürünü Oluştur"}
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[1fr_200px] gap-6">
        {/* ── Left column ── */}
        <div className="space-y-6">
          {/* Temel Bilgiler */}
          <section className="bg-white p-6 rounded-3xl border shadow-sm space-y-6">
            <h3 className="text-lg font-bold flex items-center gap-2">
              <span className="w-1.5 h-6 bg-blue-600 rounded-full" />
              Temel Bilgiler
            </h3>
            <div className="space-y-4">
              <div className="space-y-2">
                <label className="text-sm font-medium">Ürün Adı</label>
                <Input
                  required
                  className="h-12 text-lg font-medium"
                  placeholder="Ürün adını girin..."
                  value={formData.title}
                  onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium">Kısa Açıklama</label>
                <textarea
                  className="flex min-h-[110px] w-full rounded-2xl border-2 border-slate-100 bg-slate-50/30 px-4 py-3 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 transition-all font-medium"
                  placeholder="Ürünün üst kısmında görünecek kısa tanıtım..."
                  value={formData.short_description}
                  onChange={(e) => setFormData({ ...formData, short_description: e.target.value })}
                />
                <p className="text-xs text-slate-400">Ürün sayfasında başlığın altında, varyasyon/sepet bölümünden önce görünür.</p>
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium">Detaylı Açıklama</label>
                {/* Görselli / biçimli açıklama. Eski düz metin açıklamalar editöre paragraf olarak gelir. */}
                <RichTextEditor
                  value={isPlainText(formData.description) ? plainToHtml(formData.description) : formData.description}
                  onChange={(html) => setFormData((f) => ({ ...f, description: html === "<p></p>" ? "" : html }))}
                  placeholder="Ürünün detaylı açıklaması (sayfanın en altında görünür)…"
                />
                <p className="text-xs text-slate-400">Müşteri yorumlarının altında görünür. Görsel: 1080–1200 px genişlik, 300 KB altı; görselin içine yazı koyma (telefonda okunmaz). Markaya ait ortak içerik için Ayarlar › Markalar › Sayfa metni › “Marka hakkında”.</p>
              </div>
            </div>
          </section>

          {/* Yapı — Taban & Saya (ürün seviyesinde tek seçim) */}
          <section className="bg-white p-6 rounded-3xl border shadow-sm space-y-4">
            <h3 className="text-lg font-bold flex items-center gap-2">
              <span className="w-1.5 h-6 bg-olive-600 rounded-full" />
              Yapı
            </h3>
            <p className="text-xs text-slate-400 -mt-2">
              Taban ve saya modelin tüm numaralarında aynıdır. Değerler{" "}
              <b>&quot;Taban&quot;</b> ve <b>&quot;Saya&quot;</b> adlı varyasyon gruplarından gelir
              (Ayarlar → Varyasyonlar).
            </p>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <label className="text-sm font-medium">Taban</label>
                <select
                  className="flex h-12 w-full rounded-xl border border-input bg-slate-50/50 px-3 py-2 text-sm disabled:opacity-60"
                  value={formData.taban_option_id}
                  onChange={(e) => setFormData({ ...formData, taban_option_id: e.target.value })}
                  disabled={tabanOptions.length === 0}
                >
                  <option value="">{tabanOptions.length ? "Taban seçin..." : "Önce \"Taban\" grubu tanımlayın"}</option>
                  {tabanOptions.map((o) => (
                    <option key={o.id} value={o.id}>{o.value}</option>
                  ))}
                </select>
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium">Saya</label>
                <select
                  className="flex h-12 w-full rounded-xl border border-input bg-slate-50/50 px-3 py-2 text-sm disabled:opacity-60"
                  value={formData.saya_option_id}
                  onChange={(e) => setFormData({ ...formData, saya_option_id: e.target.value })}
                  disabled={sayaOptions.length === 0}
                >
                  <option value="">{sayaOptions.length ? "Saya seçin..." : "Önce \"Saya\" grubu tanımlayın"}</option>
                  {sayaOptions.map((o) => (
                    <option key={o.id} value={o.id}>{o.value}</option>
                  ))}
                </select>
              </div>
            </div>
          </section>

          {/* Varyasyonlar */}
          <section className="bg-white p-6 rounded-3xl border shadow-sm space-y-6">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold flex items-center gap-2">
                <span className="w-1.5 h-6 bg-blue-600 rounded-full" />
                Varyasyonlar
              </h3>
              <div className="flex items-center gap-2 bg-slate-100 px-3 py-1.5 rounded-full">
                <input
                  type="checkbox"
                  id="has_variants_check"
                  className="h-4 w-4 rounded pointer-events-auto"
                  checked={formData.has_variants}
                  onChange={(e) => setFormData({ ...formData, has_variants: e.target.checked })}
                />
                <label htmlFor="has_variants_check" className="text-xs font-bold select-none cursor-pointer">
                  Varyasyonlu Ürün
                </label>
              </div>
            </div>

            {formData.has_variants ? (
              <div className="space-y-6 animate-in fade-in slide-in-from-top-2">
                <div className="space-y-2">
                  <label className="text-sm font-medium">Varyasyon Grubu</label>
                  <select
                    className="flex h-12 w-full rounded-xl border border-input bg-slate-50/50 px-3 py-2 text-sm"
                    value={formData.selected_group_id}
                    onChange={(e) => handleGroupSelect(e.target.value)}
                  >
                    <option value="">Grup Seçin...</option>
                    {stockGroups.map((g) => (
                      <option key={g.id} value={g.id}>{g.name}</option>
                    ))}
                  </select>
                </div>

                {formData.variants.length > 0 && (
                  <>
                    <div className="border rounded-2xl overflow-x-auto shadow-sm">
                      <Table className="table-fixed w-full text-sm">
                        <TableHeader className="bg-slate-50">
                          <TableRow>
                            <TableHead className="w-14 text-center">Değer</TableHead>
                            <TableHead className="w-20">Stok</TableHead>
                            <TableHead className="w-40">SKU</TableHead>
                            <TableHead className="w-40">Barkod</TableHead>
                            <TableHead className="w-10 text-center">Aktif</TableHead>
                            <TableHead className="w-10 text-center" title="Bu renkte üretilmeyen numarayı kaldır">Sil</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {formData.variants.map((v, idx) => (
                            <TableRow key={v.id || idx}>
                              <TableCell className="font-black text-blue-600 text-center">{v.value}</TableCell>
                              <TableCell>
                                {v.id ? (
                                  <span className="text-sm font-semibold text-slate-600 px-2" title="Stok, Stok Yönetimi sayfasından değişir">{v.stock || 0}</span>
                                ) : (
                                  <Input type="number" className="h-8 w-full px-2 text-sm" value={v.stock} onChange={(e) => handleVariantChange(idx, "stock", e.target.value)} title="Yeni numaranın başlangıç stoğu" />
                                )}
                              </TableCell>
                              <TableCell>
                                <Input className="h-8 w-full px-2 text-sm" value={v.sku} onChange={(e) => handleVariantChange(idx, "sku", e.target.value)} />
                              </TableCell>
                              <TableCell>
                                <Input className="h-8 w-full px-2 text-sm" value={v.barcode} onChange={(e) => handleVariantChange(idx, "barcode", e.target.value)} />
                              </TableCell>
                              <TableCell className="text-center">
                                <input type="checkbox" checked={v.is_active} onChange={(e) => handleVariantChange(idx, "is_active", e.target.checked)} className="h-4 w-4" />
                              </TableCell>
                              <TableCell className="text-center">
                                <button type="button" onClick={() => removeVariantRow(idx)} title="Bu renkte üretilmiyor — kaldır (Kaydet'te silinir)" className="text-slate-300 hover:text-red-600">
                                  <Trash2 size={15} />
                                </button>
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>

                    {(() => {
                      // Gruptaki ama bu üründe olmayan numaralar (kaldırılmış ya da sonradan üretilen)
                      const group = currentGroup;
                      const have = new Set(formData.variants.map((v: any) => v.variant_option_id));
                      const missing = sortByVariantValue((group?.variant_options || []).filter((o: any) => !have.has(o.id)), (o: any) => o.value);
                      return missing.length ? (
                        <div className="flex flex-wrap items-center gap-2 px-1">
                          <Plus size={14} className="text-slate-400" />
                          <select value="" onChange={(e) => e.target.value && addVariantOption(e.target.value)} className="h-8 rounded-lg border px-2 text-sm bg-white">
                            <option value="">Numara ekle…</option>
                            {missing.map((o: any) => <option key={o.id} value={o.id}>{o.value}</option>)}
                          </select>
                          <span className="text-xs text-muted-foreground">Bu üründe olmayan: {missing.map((o: any) => o.value).join(", ")}</span>
                        </div>
                      ) : null;
                    })()}
                    <p className="text-xs text-muted-foreground px-1">
                      <b>Aktif</b> işaretsiz = sitede satılmaz ama listelerde kalır (pazaryerinde satılabilir). <b>Sil</b> = bu renkte üretilmiyor; Kaydet’te silinir, hiçbir listede görünmez.{" "}
                      Fiyatlar <a href="/admin/prices" className="text-blue-600 hover:underline font-semibold">Fiyatlar</a> sayfasından,
                      stok <a href="/admin/stock" className="text-blue-600 hover:underline font-semibold">Stok Yönetimi</a>'nden değişir.
                      Yeni eklenen numaranın başlangıç stoğunu burada girebilirsin.
                    </p>

                    {/* ── Varyasyon görseli sorusu ── */}
                    <div className="flex flex-col sm:flex-row sm:items-center gap-3 p-4 bg-slate-50 rounded-2xl border">
                      <span className="text-sm font-medium shrink-0">Her varyasyon için farklı fotoğraf var mı?</span>
                      <div className="flex gap-4">
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="radio"
                            name="variants_have_images"
                            checked={!formData.variants_have_images}
                            onChange={() => setFormData({ ...formData, variants_have_images: false })}
                            className="h-4 w-4"
                          />
                          <span className="text-sm text-slate-600">Hayır — aynı fotoğrafı kullanır</span>
                        </label>
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="radio"
                            name="variants_have_images"
                            checked={formData.variants_have_images}
                            onChange={() => setFormData({ ...formData, variants_have_images: true })}
                            className="h-4 w-4"
                          />
                          <span className="text-sm text-slate-600">Evet — her varyasyonun ayrı fotoğrafı var</span>
                        </label>
                      </div>
                    </div>

                    {/* ── Per-variant image grid ── */}
                    {formData.variants_have_images && (
                      <div className="space-y-3 animate-in fade-in slide-in-from-top-2">
                        <p className="text-sm font-medium text-slate-700">Varyasyon Fotoğrafları</p>
                        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
                          {formData.variants.map((v, idx) => (
                            <div key={v.id || idx} className="space-y-2">
                              <p className="text-xs font-bold text-blue-600 text-center truncate">{v.value}</p>
                              <div className="relative aspect-square rounded-2xl border-2 border-dashed border-slate-200 overflow-hidden group hover:border-blue-400 transition-colors">
                                {v.image_url ? (
                                  <>
                                    <img src={v.image_url} alt={v.value} className="w-full h-full object-cover" />
                                    <ImageInfo url={v.image_url} className="z-10" />
                                    <button
                                      type="button"
                                      onClick={() => handleVariantChange(idx, "image_url", "")}
                                      className="absolute top-1.5 right-1.5 p-1 bg-red-500 text-white rounded-full opacity-0 group-hover:opacity-100 transition-all shadow"
                                    >
                                      <X size={10} />
                                    </button>
                                  </>
                                ) : (
                                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 text-slate-400 group-hover:text-blue-500 transition-colors">
                                    {uploadingVariantIdx === idx ? (
                                      <Loader2 size={20} className="animate-spin" />
                                    ) : (
                                      <>
                                        <ImagePlus size={20} />
                                        <span className="text-[10px] font-bold">Fotoğraf Ekle</span>
                                      </>
                                    )}
                                  </div>
                                )}
                                {uploadingVariantIdx !== idx && (
                                  <input
                                    type="file"
                                    accept="image/*"
                                    className="absolute inset-0 opacity-0 cursor-pointer"
                                    onChange={(e) => handleVariantImageUpload(idx, e)}
                                    disabled={uploadingVariantIdx !== null}
                                  />
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>
            ) : (
              <div className="space-y-3 animate-in fade-in">
                {productId ? (
                  <p className="text-sm text-slate-600">
                    Stok: <b>{formData.stock || 0}</b> — <a href="/admin/stock" className="text-blue-600 hover:underline">Stok Yönetimi</a>'nden değişir.
                  </p>
                ) : (
                  <div className="space-y-2 max-w-xs">
                    <label className="text-sm font-medium">Başlangıç stoğu</label>
                    <Input type="number" className="h-12" value={formData.stock} onChange={(e) => setFormData({ ...formData, stock: e.target.value })} />
                  </div>
                )}
                <p className="text-xs text-muted-foreground">
                  Fiyat <a href="/admin/prices" className="text-blue-600 hover:underline font-semibold">Fiyatlar</a> sayfasından girilir; fiyatsız ürün yayına alınamaz.
                </p>
              </div>
            )}
          </section>
        </div>

        {/* ── Right sidebar ── */}
        <div className="space-y-4">
          {/* Yayınlama */}
          <section className="bg-white p-6 rounded-3xl border shadow-sm space-y-6">
            <h3 className="text-lg font-bold flex items-center gap-2">
              <span className="w-1.5 h-6 bg-blue-600 rounded-full" />
              Yayınlama
            </h3>
            <div className="space-y-4">
              <div className={`p-4 rounded-2xl border-2 transition-all flex items-center justify-between ${formData.is_active ? "border-green-100 bg-green-50" : "border-slate-100 bg-slate-50"}`}>
                <span className={`text-sm font-bold ${formData.is_active ? "text-green-700" : "text-slate-500"}`}>
                  {formData.is_active ? "SATIŞA AÇIK" : "TASLAK / GİZLİ"}
                </span>
                <input
                  type="checkbox"
                  className="h-6 w-6 rounded-full"
                  checked={formData.is_active}
                  onChange={(e) => setFormData({ ...formData, is_active: e.target.checked })}
                />
              </div>
              <div className="space-y-2 pt-2 text-xs text-slate-500 italic p-2 bg-blue-50 rounded-xl">
                * Ürün yayınlandığında mağazada görünecektir.
              </div>
            </div>
          </section>

          {/* Organizasyon */}
          <section className="bg-white p-6 rounded-3xl border shadow-sm space-y-6">
            <h3 className="text-lg font-bold flex items-center gap-2">
              <span className="w-1.5 h-6 bg-blue-600 rounded-full" />
              Organizasyon
            </h3>
            <div className="space-y-4">
              <div className="space-y-2">
                <label className="text-sm font-medium">Kategori</label>
                <select
                  className="flex h-11 w-full rounded-xl border border-input bg-slate-50/50 px-3 py-2 text-sm"
                  value={formData.category_id}
                  onChange={(e) => setFormData({ ...formData, category_id: e.target.value, model_id: "" })}
                >
                  <option value="">Kategori Seçin</option>
                  {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
              {/* Model: kategorinin alt kırılımı — aynı modelin renklerini gruplar (yalnız panel; müşteriye gösterilmez) */}
              {formData.category_id && models.some((m) => m.category_id === formData.category_id) && (
                <div className="space-y-2">
                  <label className="text-sm font-medium">Model</label>
                  <select
                    className="flex h-11 w-full rounded-xl border border-input bg-slate-50/50 px-3 py-2 text-sm"
                    value={formData.model_id}
                    onChange={(e) => setFormData({ ...formData, model_id: e.target.value })}
                  >
                    <option value="">Model yok</option>
                    {models.filter((m) => m.category_id === formData.category_id).map((m) => (
                      <option key={m.id} value={m.id}>{m.code}{m.name ? ` · ${m.name}` : ""}</option>
                    ))}
                  </select>
                  <p className="text-[11px] text-slate-400">Yalnız panelde gruplama için (Stok Yönetimi). Modeller: Ayarlar › Varyasyonlar.</p>
                </div>
              )}
              <div className="space-y-2">
                <label className="text-sm font-medium">Marka</label>
                <select
                  className="flex h-11 w-full rounded-xl border border-input bg-slate-50/50 px-3 py-2 text-sm"
                  value={formData.brand_id}
                  onChange={(e) => setFormData({ ...formData, brand_id: e.target.value })}
                >
                  <option value="">Marka Seçin</option>
                  {brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
              </div>
            </div>
          </section>

          {/* Görseller */}
          <section className="bg-white p-6 rounded-3xl border shadow-sm space-y-4">
            <h3 className="text-lg font-bold flex items-center gap-2">
              <span className="w-1.5 h-6 bg-blue-600 rounded-full" />
              Görseller
            </h3>
            <p className="text-[11px] text-slate-400">Sürükle-bırak ile sıralayın. İlk görsel kapak fotoğrafı olur. Resmin üstündeki “G” düğmesi: Google Alışveriş ve Instagram kataloğunda ana görsel o olur (sitedeki sıra değişmez; seçilmezse kapak gider).</p>
            <div className="grid grid-cols-2 gap-3">
              {/* Yükleme butonu */}
              <div className="relative aspect-square border-2 border-dashed rounded-2xl flex flex-col items-center justify-center gap-2 hover:bg-slate-50 transition-colors cursor-pointer group">
                {uploading ? <Loader2 size={24} className="animate-spin text-blue-600" /> : <Upload size={24} className="text-slate-400 group-hover:text-blue-600 transition-colors" />}
                <span className="text-[10px] font-bold text-slate-500 text-center px-2">Görsel Yükle</span>
                <input type="file" multiple accept="image/*" className="absolute inset-0 opacity-0 cursor-pointer" onChange={handleFileUpload} disabled={uploading} />
              </div>

              {/* Görseller — sürükle/bırak sırala */}
              {formData.images.map((url, idx) => (
                <div
                  key={url}
                  draggable
                  onDragStart={() => setDragIndex(idx)}
                  onDragOver={(e) => handleImageDragOver(e, idx)}
                  onDragEnd={() => setDragIndex(null)}
                  className={cn(
                    "relative aspect-square rounded-2xl overflow-hidden border group shadow-sm cursor-grab active:cursor-grabbing transition-all",
                    dragIndex === idx ? "opacity-40 scale-95 border-blue-400 border-2" : "hover:scale-[1.02]"
                  )}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={url} alt="" className="w-full h-full object-cover pointer-events-none" />
                  <ImageInfo url={url} />

                  {/* Kapak rozeti */}
                  {idx === 0 && (
                    <span className="absolute bottom-1.5 left-1.5 text-[9px] font-black bg-blue-600 text-white px-1.5 py-0.5 rounded-full shadow">
                      KAPAK
                    </span>
                  )}

                  {/* Google görseli: Google Alışveriş / Meta kataloğunda ana görsel (data-google-image) */}
                  {(formData.google_image ? formData.google_image === url : idx === 0) && (
                    <span className="absolute bottom-1.5 right-1.5 text-[9px] font-black bg-emerald-600 text-white px-1.5 py-0.5 rounded-full shadow" data-google-image>
                      GOOGLE
                    </span>
                  )}
                  <button
                    type="button"
                    title={formData.google_image === url ? "Google seçimini kaldır (kapak gider)" : "Google'da bu görsel görünsün"}
                    onClick={() => setFormData((p) => ({ ...p, google_image: p.google_image === url ? "" : url }))}
                    className={cn("absolute top-1.5 right-14 w-5 h-5 rounded-full text-[10px] font-black shadow transition-all",
                      formData.google_image === url ? "bg-emerald-600 text-white" : "bg-white/90 text-slate-700 opacity-0 group-hover:opacity-100")}
                  >G</button>

                  {/* Sıra numarası */}
                  <span className="absolute top-1.5 left-1.5 text-[9px] font-black bg-black/40 text-white w-4 h-4 rounded-full flex items-center justify-center">
                    {idx + 1}
                  </span>

                  {/* Drag handle */}
                  <div className="absolute top-1.5 right-7 p-0.5 bg-black/30 text-white rounded opacity-0 group-hover:opacity-100 transition-all">
                    <GripVertical size={11} />
                  </div>

                  {/* Sil butonu */}
                  <button
                    type="button"
                    onClick={() => setFormData((p) => ({ ...p, images: p.images.filter((_, i) => i !== idx) }))}
                    className="absolute top-1.5 right-1.5 p-1 bg-red-500 text-white rounded-full opacity-0 group-hover:opacity-100 transition-all shadow-lg"
                  >
                    <X size={10} />
                  </button>
                </div>
              ))}
            </div>
          </section>

          {/* Etiketler (SEO/arama) */}
          <section className="bg-white p-6 rounded-3xl border shadow-sm space-y-6">
            <h3 className="text-lg font-bold flex items-center gap-2">
              <span className="w-1.5 h-6 bg-blue-600 rounded-full" />
              Etiketler
            </h3>
            <div className="space-y-4">
              <div className="flex flex-wrap gap-2 min-h-[40px] p-2 rounded-2xl border-2 border-slate-100 bg-slate-50/30">
                {formData.tags.map((tag, idx) => (
                  <span key={idx} className="inline-flex items-center gap-1 px-2.5 py-0.5 bg-blue-100 text-blue-700 rounded-full text-[11px] font-bold">
                    {tag}
                    <button type="button" onClick={() => removeTag(tag)} className="hover:text-blue-900 transition-colors">
                      <X size={12} />
                    </button>
                  </span>
                ))}
                {formData.tags.length === 0 && <span className="text-[11px] text-slate-400 italic">Etiket yok...</span>}
              </div>
              <div className="space-y-2">
                <Input
                  placeholder="Etiket ekle..."
                  value={tagInput}
                  onChange={(e) => setTagInput(e.target.value)}
                  onKeyDown={handleTagKeyDown}
                  className="h-10 rounded-xl text-sm"
                />
              </div>
            </div>
          </section>

        </div>
      </div>
    </form>
  );
}

/* eslint-disable @typescript-eslint/no-explicit-any */
// Misafir (guest) checkout: verilen bilgiden ŞİFRESİZ bir üye bulur/oluşturur ve
// sipariş için adres snapshot'ı üretir. E-posta ŞİFRELİ bir üyeye aitse hata döner
// (kullanıcıdan giriş istenir). Hesap HENÜZ ŞİFRESİZSE (önceki misafir siparişi ya da
// eski siteden aktarılan müşteri) sipariş o hesaba bağlanır: siparişi veren kişi
// hesabın içini göremez (giriş için şifre belirlemek gerekir), yalnız kendi siparişinin
// sonucunu görür. Sipariş her zaman bir user_id'ye bağlanır (orphan olmaz).
// Mevcut hesapta profil değiştirilmez ve kampanya izni verilmez (created:false) — e-posta doğrulanmadı.

import type { createAdminClient } from "@/lib/supabase-admin";
import { cleanAddressNote } from "@/lib/address-note";

type AdminClient = ReturnType<typeof createAdminClient>;

export type GuestInput = {
  email?: string; firstName?: string; lastName?: string; phone?: string;
  city?: string; district?: string; addressDetail?: string; addressNote?: string;
};

export type GuestAddress = {
  first_name: string; last_name: string; phone: string;
  address_detail: string; district: string; city: string; delivery_note?: string | null;
};

export async function resolveGuest(
  supabase: AdminClient,
  g: GuestInput,
  opts: { attachPasswordless?: boolean } = {}
): Promise<{ ok: true; userId: string; email: string; address: GuestAddress; created: boolean } | { ok: false; error: string; code: number }> {
  const email = (g.email || "").trim().toLowerCase();
  const first = (g.firstName || "").trim();
  const last = (g.lastName || "").trim();
  const phone = (g.phone || "").replace(/\D/g, "");
  const city = (g.city || "").trim();
  const district = (g.district || "").trim();
  const addressDetail = (g.addressDetail || "").trim();

  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { ok: false, error: "Geçerli bir e-posta girin.", code: 400 };
  if (!first || !last) return { ok: false, error: "Ad ve soyad zorunlu.", code: 400 };
  if (phone.length !== 10) return { ok: false, error: "Telefon 10 haneli olmalı.", code: 400 };
  if (!city || !district || !addressDetail) return { ok: false, error: "Teslimat adresi bilgileri eksik.", code: 400 };

  const address = { first_name: first, last_name: last, phone, address_detail: addressDetail, district, city, delivery_note: cleanAddressNote(g.addressNote) };

  // Bu e-posta zaten kayıtlı mı? Şifreli üye → giriş iste; şifresiz hesap → o hesaba bağla
  const { data: existing } = await (supabase as any).from("profiles").select("id, first_name, last_name, phone").eq("email", email).maybeSingle();
  if (existing?.id) {
    const { data: state } = opts.attachPasswordless === false
      ? { data: null }
      : await (supabase as any).rpc("account_password_state", { p_email: email });
    if (state !== "passwordless") {
      return { ok: false, error: "Bu e-posta zaten kayıtlı. Lütfen giriş yapıp devam edin (şifreni unuttuysan sıfırlayabilirsin).", code: 409 };
    }
    // Mevcut hesabın profiline DOKUNULMAZ (2026-11-12): e-postayı yazan kişi hesabın sahibi olmayabilir (doğrulanmadı) —
    // ad / telefon yalnız siparişin adres kaydında kalır. (Eskiden boş alanlar siparişi verenin bilgisiyle dolduruluyordu.)
    return { ok: true, userId: existing.id, email, address, created: false };
  }

  // Şifresiz kullanıcı oluştur
  const { data: created, error: cErr } = await (supabase as any).auth.admin.createUser({
    email, email_confirm: true, user_metadata: { first_name: first, last_name: last },
  });
  if (cErr || !created?.user?.id) {
    const { data: again } = await (supabase as any).from("profiles").select("id").eq("email", email).maybeSingle();
    if (again?.id) return { ok: false, error: "Bu e-posta zaten kayıtlı. Lütfen giriş yapın.", code: 409 };
    return { ok: false, error: "Misafir kaydı oluşturulamadı.", code: 500 };
  }
  const userId = created.user.id;
  // Supabase Auth şifresiz açılan hesaba rastgele şifre koyar → sil (yoksa hesap "şifreli üye" sanılır)
  await (supabase as any).rpc("mark_account_passwordless", { p_user: userId });

  // Profil satırını garanti et (auth trigger'ı profil oluşturmuyorsa)
  await (supabase as any).from("profiles").upsert(
    { id: userId, email, first_name: first, last_name: last, phone },
    { onConflict: "id" }
  );

  return { ok: true, userId, email, address, created: true };
}

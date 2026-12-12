"use client";

/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/lib/supabase";
import { siteAlert, siteConfirm } from "@/components/ui/site-dialog";
import { Search, Mail, Phone, AtSign, Loader2, UserCog, Tags, X, Plus, UserPlus, Trash2, Link2, Activity } from "lucide-react";
import { cn } from "@/lib/utils";
import MemberJourney from "@/components/admin/MemberJourney";

// Sayfa TÜM üyeleri çekmez (aktarımla ~900+): boş açılır; arama/filtre ile sunucudan
// 50'şer satır gelir (admin_search_members). Kişiler (henüz üye olmayan) ayrı sekmede.
const PAGE = 50;
/** Alışveriş seviyeleri, yüksekten alçağa (Guru > Tutkun > Meraklı) — listede yalnız en yükseği görünür */
const TIER_ORDER = ["guru", "mudavim", "musteri"];
/** Panodaki "Kişiler" kartının grupları (people_tiers / profile_tier — MIG 20261216): her kişi tek grupta, en üstteki geçerli */
const GROUPS: [string, string][] = [
  ["yonetici", "Yönetici"], ["guru", "Barefoot Gurusu"], ["affiliate", "Satış Ortağı"], ["mudavim", "Barefoot Tutkunu"],
  ["musteri", "Barefoot Meraklısı"], ["uye", "Üye"], ["kisi", "Kişi (hesabı var, üye değil)"],
];

/* -- Tipler ------------------------------------------- */
type Role = { id: string; name: string; slug: string };
type TagOption = { id: string; value: string; group_id: string };
type TagGroup = { id: string; name: string; options: TagOption[] };

// "3 gün önce" gibi göreli zaman
function relativeTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.floor(diff / 60000);
  if (m < 1) return "az önce";
  if (m < 60) return `${m} dk önce`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} sa önce`;
  const d = Math.floor(h / 24);
  if (d < 30) return `${d} gün önce`;
  const mo = Math.floor(d / 30);
  return `${mo} ay önce`;
}

type Member = {
  id: string;
  email: string | null;
  first_name: string | null;
  last_name: string | null;
  phone: string | null;
  city: string | null;
  created_at: string;
  email_verified: boolean | null;
  last_active_at: string | null;
  import_source?: string | null;
  order_count?: number;
  account_state?: "guest" | "unverified" | "member" | "none" | null; // hesap durumu (20261028000001)
  marketing_consent?: boolean; // kampanya e-postası izni (20261029000001)
  roleIds: string[];
  tagOptionIds: string[];
};

type Contact = {
  id: string;
  full_name: string | null;
  email: string | null;
  phone: string | null;
  instagram_handle: string | null;
  shoe_size: string | null;
  source_channel: string;
  status: string;
  note: string | null;
  created_at: string;
};

const SOURCE_LABELS: Record<string, string> = {
  email: "E-posta", instagram: "Instagram", whatsapp: "WhatsApp", phone: "Telefon",
  in_person: "Yüz yüze", lead_magnet: "Kampanya", stock_notify: "Stok bildirimi", other: "Diğer",
};

const ROLE_COLORS: Record<string, string> = {
  admin:     "bg-purple-100 text-purple-700 border-purple-200",
  uye:       "bg-slate-100 text-slate-700 border-slate-200",
  musteri:   "bg-green-100 text-green-700 border-green-200",
  mudavim:   "bg-emerald-100 text-emerald-800 border-emerald-300",
  guru:      "bg-olive-100 text-olive-800 border-olive-300",
  affiliate: "bg-blue-100 text-blue-700 border-blue-200",
};
function roleColor(slug: string) {
  return ROLE_COLORS[slug] ?? "bg-amber-100 text-amber-700 border-amber-200";
}

const EMPTY_CONTACT = {
  full_name: "", email: "", phone: "", instagram_handle: "", shoe_size: "",
  source_channel: "instagram", status: "lead", note: "",
};

export default function MembersPage() {
  const router = useRouter();
  const [members, setMembers]     = useState<Member[]>([]);
  const [contacts, setContacts]   = useState<Contact[]>([]);
  const [allRoles, setAllRoles]   = useState<Role[]>([]);
  const [tagGroups, setTagGroups] = useState<TagGroup[]>([]);
  const [loading, setLoading]     = useState(false);
  const [search, setSearch]       = useState("");
  const [kind, setKind]           = useState<"member" | "contact">("member");
  // Sunucu tarafı arama: boş açılır, "Listele" / Enter / filtre değişince gelir
  // Rol süzgeci yerine panodaki grup (kullanıcı 2026-12-01: "panodaki rakamlar ile üyeler sayfası denk gelmedi")
  const [tierFilter, setTierFilter]     = useState("");
  const [autoRun, setAutoRun]           = useState(false); // panodan ?grup= ile gelince liste kendiliğinden açılır
  const [tagFilter, setTagFilter]       = useState("");
  const [sourceFilter, setSourceFilter] = useState("");
  const [stateFilter, setStateFilter]   = useState("");   // guest | unverified | member
  const [ordersFilter, setOrdersFilter] = useState("");   // none | some
  const [sel, setSel]                   = useState<Set<string>>(new Set());
  const [deleting, setDeleting]         = useState(false);
  const [page, setPage]                 = useState(0);
  const [total, setTotal]               = useState(0);
  const [searched, setSearched]         = useState(false);
  const [counts, setCounts]             = useState<{ members: number; contacts: number } | null>(null);

  // Üye rol/etiket dialog
  const [editing, setEditing]   = useState<Member | null>(null);
  const [saving, setSaving]     = useState(false);
  const [draftRoleIds, setDraftRoleIds]           = useState<string[]>([]);
  const [draftTagOptionIds, setDraftTagOptionIds] = useState<string[]>([]);
  const [tagSearch, setTagSearch]                 = useState("");

  // Kişi ekle/düzenle dialog
  const [contactOpen, setContactOpen] = useState(false);
  const [contactId, setContactId]     = useState<string | null>(null);
  const [cForm, setCForm]             = useState({ ...EMPTY_CONTACT });
  const [cSaving, setCSaving]         = useState(false);
  const [contactMatch, setContactMatch] = useState<{ id: string; name: string } | null>(null); // eşleşen üye
  const [merging, setMerging]         = useState(false);

  useEffect(() => { loadMeta(); }, []);
  // Pano › Kişiler satırı → /admin/members?grup=musteri
  useEffect(() => {
    const g = new URLSearchParams(window.location.search).get("grup");
    if (g && GROUPS.some(([k]) => k === g)) { setTierFilter(g); setAutoRun(true); } // eslint-disable-line react-hooks/set-state-in-effect
  }, []);
  useEffect(() => { if (autoRun) { setAutoRun(false); runSearch(0, "member"); } }, [autoRun]); // eslint-disable-line react-hooks/exhaustive-deps, react-hooks/set-state-in-effect

  // Roller, etiket grupları ve toplam sayılar (küçük sorgular) — liste değil
  async function loadMeta() {
    const [rolesRes, tagGroupsRes, memberCount, contactCount] = await Promise.all([
      supabase.from("roles").select("id, name, slug").order("name"),
      supabase.from("member_tag_groups").select("id, name, member_tag_options(id, group_id, value)").order("created_at"),
      supabase.from("profiles").select("id", { count: "exact", head: true }),
      (supabase as any).from("contacts").select("id", { count: "exact", head: true }).is("linked_user_id", null),
    ]);
    setAllRoles((rolesRes.data as Role[]) || []);
    setTagGroups(((tagGroupsRes.data as any[]) || []).map((g: any) => ({ id: g.id, name: g.name, options: g.member_tag_options || [] })));
    setCounts({ members: memberCount.count ?? 0, contacts: contactCount.count ?? 0 });
  }

  // Arama + filtre → sunucudan bir sayfa
  // Seçili hesapları sil (admin_delete_members): siparişi olan / yönetici hesaplar atlanır
  async function deleteSelected() {
    const ids = [...sel];
    if (!ids.length) return;
    const ok = await siteConfirm({
      title: `${ids.length} hesap silinsin mi?`,
      message: "Hesap, profil, adresler ve bağlı kişi kaydı kalıcı olarak silinir; geri alınamaz. Siparişi olan ve yönetici hesaplar silinmez.",
      confirmText: "Kalıcı olarak sil", tone: "danger",
    });
    if (!ok) return;
    setDeleting(true);
    try {
      const { data, error } = await (supabase as any).rpc("admin_delete_members", { p_ids: ids });
      if (error) throw error;
      let sk = ((data?.skipped as any[]) || []);
      // Siparişi olan hesap sert silinmez (sipariş / fatura saklanır) → kapatma önerilir (kullanıcı 2026-12-12):
      // müşterinin "hesabımı sil"iyle aynı — kişisel bilgiler silinir, siparişler kalır, e-posta gitmez (/api/admin/members/close)
      const withOrders = sk.filter((x) => x.reason === "siparişi var");
      let closed = 0;
      if (withOrders.length) {
        const close = await siteConfirm({
          title: `Siparişi olan ${withOrders.length} hesap kapatılsın mı?`,
          message: `${withOrders.slice(0, 5).map((x) => x.email).join(", ")}${withOrders.length > 5 ? " …" : ""}\n\nSiparişi olan hesap silinemez (sipariş ve fatura kayıtları saklanır). Kapatınca: ad, telefon, e-posta ve adresler silinir, giriş kapanır, bir daha e-posta gitmez; siparişler kalır. Geri alınamaz.`,
          confirmText: "Hesabı kapat", tone: "danger",
        });
        if (close) {
          // Seçilenlerin hepsi gönderilir: silinenler artık yok, yönetici hesabını uç kendisi atlar → kalan = siparişi olanlar
          const closeIds = ids;
          const { data: { session } } = await supabase.auth.getSession();
          const res = await fetch("/api/admin/members/close", {
            method: "POST",
            headers: { "Content-Type": "application/json", ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}) },
            body: JSON.stringify({ ids: closeIds }),
          });
          const cj = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(cj?.error || "Hesap kapatılamadı");
          closed = Number(cj?.closed || 0);
          sk = [...sk.filter((x) => x.reason !== "siparişi var"), ...((cj?.skipped as any[]) || []).filter((x: any) => x.reason !== "yönetici hesabı")];
        }
      }
      siteAlert({
        title: "Silme tamam",
        message: `${data?.deleted ?? 0} hesap silindi.${closed ? ` ${closed} hesap kapatıldı (siparişleri duruyor).` : ""}${sk.length ? `\nSilinmeyen ${sk.length}: ${sk.slice(0, 5).map((x) => `${x.email} (${x.reason})`).join(", ")}` : ""}`,
        tone: sk.length ? "danger" : "success",
      });
      setSel(new Set());
      fetchAll();
    } catch (e: any) {
      siteAlert({ title: "Silinemedi", message: e?.message ?? "hata", tone: "danger" });
    } finally {
      setDeleting(false);
    }
  }

  async function runSearch(p = 0, k: "member" | "contact" = kind) {
    setLoading(true);
    setSearched(true);
    setPage(p);
    try {
      if (k === "member") {
        const { data, error } = await (supabase as any).rpc("admin_search_members", {
          p_q: search.trim() || null, p_tier: tierFilter || null, p_tag: tagFilter || null,
          p_source: sourceFilter || null, p_limit: PAGE, p_offset: p * PAGE,
          p_state: stateFilter || null, p_orders: ordersFilter || null,
        });
        setSel(new Set());
        if (error) throw error;
        const rows = (data as any[]) || [];
        const ids = rows.map((r) => r.id);
        const [ur, ut, mc] = ids.length ? await Promise.all([
          supabase.from("user_roles").select("user_id, role_id").in("user_id", ids),
          supabase.from("user_tags").select("user_id, tag_option_id").in("user_id", ids),
          (supabase as any).from("profiles").select("id, marketing_consent").in("id", ids),
        ]) : [{ data: [] }, { data: [] }, { data: [] }];
        const consent = new Set(((mc.data as any[]) || []).filter((r) => r.marketing_consent).map((r) => r.id));
        const roleMap = new Map<string, string[]>();
        const tagMap  = new Map<string, string[]>();
        ((ur.data as any[]) || []).forEach((r) => roleMap.set(r.user_id, [...(roleMap.get(r.user_id) || []), r.role_id]));
        ((ut.data as any[]) || []).forEach((t) => tagMap.set(t.user_id, [...(tagMap.get(t.user_id) || []), t.tag_option_id]));
        setMembers(rows.map((r) => ({ ...r, order_count: Number(r.order_count), roleIds: roleMap.get(r.id) || [], tagOptionIds: tagMap.get(r.id) || [], marketing_consent: consent.has(r.id) })));
        setTotal(rows.length ? Number(rows[0].total) : 0);
      } else {
        let qy = (supabase as any).from("contacts").select("*", { count: "exact" }).is("linked_user_id", null)
          .order("created_at", { ascending: false }).range(p * PAGE, p * PAGE + PAGE - 1);
        const term = search.trim().replace(/[,()*%\\]/g, " ").trim();
        if (term) qy = qy.or(["full_name", "email", "phone", "instagram_handle"].map((c) => `${c}.ilike.%${term}%`).join(","));
        const { data, count, error } = await qy;
        if (error) throw error;
        setContacts((data as Contact[]) || []);
        setTotal(count ?? 0);
      }
    } catch (e: any) {
      alert("Liste alınamadı: " + (e?.message ?? "hata"));
    } finally {
      setLoading(false);
    }
  }

  // Kayıt/düzenleme sonrası: sayıları ve (liste açıksa) aynı sayfayı yenile
  function fetchAll() {
    loadMeta();
    if (searched) runSearch(page);
  }

  /* -- Üye rol/etiket dialog --------------------------- */
  function openEdit(member: Member) {
    setEditing(member);
    setDraftRoleIds([...member.roleIds]);
    setDraftTagOptionIds([...member.tagOptionIds]);
    setTagSearch("");
  }

  async function handleSave() {
    if (!editing) return;
    setSaving(true);
    const toAddRoles    = draftRoleIds.filter(id => !editing.roleIds.includes(id));
    const toRemoveRoles = editing.roleIds.filter(id => !draftRoleIds.includes(id));
    const toAddTags    = draftTagOptionIds.filter(id => !editing.tagOptionIds.includes(id));
    const toRemoveTags = editing.tagOptionIds.filter(id => !draftTagOptionIds.includes(id));
    await Promise.all([
      ...toAddRoles.map(rid => supabase.from("user_roles").upsert({ user_id: editing.id, role_id: rid }, { onConflict: "user_id,role_id", ignoreDuplicates: true })),
      ...toRemoveRoles.map(rid => supabase.from("user_roles").delete().eq("user_id", editing.id).eq("role_id", rid)),
      ...toAddTags.map(tid => supabase.from("user_tags").upsert({ user_id: editing.id, tag_option_id: tid }, { onConflict: "user_id,tag_option_id", ignoreDuplicates: true })),
      ...toRemoveTags.map(tid => supabase.from("user_tags").delete().eq("user_id", editing.id).eq("tag_option_id", tid)),
    ]);
    setSaving(false);
    setEditing(null);
    fetchAll();
  }

  function toggleRole(id: string) { setDraftRoleIds(prev => prev.includes(id) ? prev.filter(r => r !== id) : [...prev, id]); }
  function toggleTag(id: string)  { setDraftTagOptionIds(prev => prev.includes(id) ? prev.filter(t => t !== id) : [...prev, id]); }

  /* -- Kişi ekle/düzenle ------------------------------- */
  function openNewContact() {
    setContactId(null);
    setCForm({ ...EMPTY_CONTACT });
    setContactMatch(null);
    setContactOpen(true);
  }
  async function openEditContact(c: Contact) {
    setContactId(c.id);
    setCForm({
      full_name: c.full_name ?? "", email: c.email ?? "", phone: c.phone ?? "",
      instagram_handle: c.instagram_handle ?? "", shoe_size: c.shoe_size ?? "",
      source_channel: c.source_channel, status: c.status, note: c.note ?? "",
    });
    setContactMatch(null);
    setContactOpen(true);
    // Aynı e-postalı bir ÜYE var mı? → "Üyeyle Birleştir" öner
    if (c.email) {
      const { data } = await (supabase as any).from("profiles")
        .select("id, first_name, last_name, email").ilike("email", c.email).maybeSingle();
      if (data) setContactMatch({ id: data.id, name: [data.first_name, data.last_name].filter(Boolean).join(" ") || data.email });
    }
  }

  // Kişiyi eşleşen üyeye bağla (stok bildirimleri üyeye taşınır, kişi listeden düşer)
  async function mergeContactWithMember() {
    if (!contactId || !contactMatch) return;
    if (!confirm(`Bu kişi "${contactMatch.name}" üyesiyle birleştirilsin mi?\nKişi listeden kalkar, stok bildirimleri üyeye taşınır.`)) return;
    setMerging(true);
    try {
      const { error } = await (supabase as any).rpc("admin_link_contact_to_member", { p_contact: contactId, p_user: contactMatch.id });
      if (error) throw error;
      setContactOpen(false);
      fetchAll();
    } catch (e: any) {
      alert("Birleştirilemedi: " + (e?.message ?? "hata"));
    } finally { setMerging(false); }
  }

  async function saveContact() {
    const hasIdentity = cForm.full_name.trim() || cForm.email.trim() || cForm.phone.trim() || cForm.instagram_handle.trim();
    if (!hasIdentity) { alert("En az bir bilgi girin (isim, e-posta, telefon veya Instagram)."); return; }
    setCSaving(true);
    try {
      const payload: any = {
        full_name: cForm.full_name.trim() || null,
        email: cForm.email.trim().toLowerCase() || null,
        phone: cForm.phone.trim() || null,
        instagram_handle: cForm.instagram_handle.trim().replace(/^@/, "") || null,
        shoe_size: cForm.shoe_size.trim() || null,
        source_channel: cForm.source_channel,
        status: cForm.status,
        note: cForm.note.trim() || null,
      };

      // Yeni kayıtta mükerrer uyarısı (e-posta / instagram / telefon)
      if (!contactId) {
        if (payload.email) {
          const { data: dupP } = await supabase.from("profiles").select("id").eq("email", payload.email).maybeSingle();
          if (dupP) { alert("Bu e-posta kayıtlı bir ÜYE'ye ait — kişi eklemek yerine Üyeler'de o üyeyi kullan."); setCSaving(false); return; }
          const { data: dupC } = await (supabase as any).from("contacts").select("id").eq("email", payload.email).maybeSingle();
          if (dupC) { alert("Bu e-posta ile zaten bir kişi var — Kişiler sekmesinde arayıp mevcut kaydı düzenle."); setCSaving(false); return; }
        }
        if (payload.instagram_handle) {
          const { data: dupI } = await (supabase as any).from("contacts").select("id").ilike("instagram_handle", payload.instagram_handle).maybeSingle();
          if (dupI) { if (!confirm("Bu Instagram ile zaten bir kişi var. Yine de yeni kişi eklensin mi?")) { setCSaving(false); return; } }
        }
        if (payload.phone) {
          const { data: dupPh } = await (supabase as any).from("contacts").select("id").eq("phone", payload.phone).maybeSingle();
          if (dupPh) { if (!confirm("Bu telefon ile zaten bir kişi var. Yine de yeni kişi eklensin mi?")) { setCSaving(false); return; } }
        }
      }

      if (contactId) {
        const { error } = await (supabase as any).from("contacts").update(payload).eq("id", contactId);
        if (error) throw error;
      } else {
        const { data: { user } } = await supabase.auth.getUser();
        const { error } = await (supabase as any).from("contacts").insert({ ...payload, created_by: user?.id ?? null });
        if (error) throw error;
      }
      setContactOpen(false);
      fetchAll();
    } catch (e: any) {
      alert("Kaydedilemedi: " + (e?.message ?? "hata"));
    } finally {
      setCSaving(false);
    }
  }

  async function deleteContact() {
    if (!contactId) return;
    if (!confirm("Bu kişi kaydını silmek istediğinize emin misiniz?")) return;
    await (supabase as any).from("contacts").delete().eq("id", contactId);
    setContactOpen(false);
    fetchAll();
  }

  /* -- Birleşik liste ----------------------------------- */
  const allOptionsById = useMemo(() => {
    const m = new Map<string, TagOption & { groupName: string }>();
    tagGroups.forEach(g => g.options.forEach(o => m.set(o.id, { ...o, groupName: g.name })));
    return m;
  }, [tagGroups]);

  type Row =
    | { kind: "member"; created_at: string; member: Member }
    | { kind: "contact"; created_at: string; contact: Contact };

  // Sunucudan gelen sayfa (sıralama/filtre sunucuda)
  const filtered: Row[] = useMemo(() => (
    kind === "member"
      ? members.map(m => ({ kind: "member" as const, created_at: m.created_at, member: m }))
      : contacts.map(c => ({ kind: "contact" as const, created_at: c.created_at, contact: c }))
  ), [members, contacts, kind]);
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const selCls = "h-9 rounded-lg border border-input bg-background px-2 text-xs font-medium";

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h2 className="text-3xl font-bold tracking-tight">Üyeler &amp; Kişiler</h2>
          <p className="text-muted-foreground">Markayla temas etmiş herkes tek yerde — üye olsun olmasın.</p>
        </div>
        <div className="flex items-center gap-2">
          <Button onClick={openNewContact} className="gap-2">
            <UserPlus size={16} /> Kişi Ekle
          </Button>
        </div>
      </div>

      {/* Filtre + arama */}
      <div className="flex items-center gap-3 flex-wrap">
        <div className="flex gap-1 bg-slate-100 rounded-xl p-1">
          {([["member", `Üyeler${counts ? ` (${counts.members})` : ""}`], ["contact", `Kişiler${counts ? ` (${counts.contacts})` : ""}`]] as const).map(([k, label]) => (
            <button
              key={k}
              onClick={() => { setKind(k); setTotal(0); if (searched) runSearch(0, k); }}
              className={cn("px-3 py-1.5 rounded-lg text-xs font-bold transition-colors",
                kind === k ? "bg-white shadow-sm text-slate-900" : "text-slate-500 hover:text-slate-700")}
            >
              {label}
            </button>
          ))}
        </div>
        <form onSubmit={(e) => { e.preventDefault(); runSearch(0); }} className="relative max-w-sm flex-1 min-w-[200px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" size={16} />
          <Input placeholder={kind === "member" ? "Ad soyad / e-posta / telefon — Enter" : "İsim / e-posta / telefon / Instagram — Enter"} className="pl-9" value={search} onChange={e => setSearch(e.target.value)} />
        </form>
        {kind === "member" && (
          <>
            <select value={tierFilter} onChange={(e) => setTierFilter(e.target.value)} className={selCls} data-tier-filter title="Panodaki Kişiler kartıyla aynı: her kişi tek grupta (en üstteki)">
              <option value="">Grup: tümü</option>
              {GROUPS.map(([k, n]) => <option key={k} value={k}>Grup: {n}</option>)}
            </select>
            <select value={tagFilter} onChange={(e) => setTagFilter(e.target.value)} className={selCls}>
              <option value="">Etiket: tümü</option>
              {tagGroups.flatMap((g) => g.options.map((o) => <option key={o.id} value={o.id}>{g.name}: {o.value}</option>))}
            </select>
            <select value={sourceFilter} onChange={(e) => setSourceFilter(e.target.value)} className={selCls}>
              <option value="">Kaynak: tümü</option>
              <option value="new">Yeni sitede üye olan</option>
              <option value="legacy">Eski siteden aktarılan</option>
              <option value="woo_yerihisset">Eski YeriHisset</option>
              <option value="woo_attipas">Attipas</option>
            </select>
            <select value={stateFilter} onChange={(e) => setStateFilter(e.target.value)} className={selCls}>
              <option value="">Durum: tümü</option>
              <option value="guest">Misafir (şifresiz)</option>
              <option value="unverified">Doğrulanmamış</option>
              <option value="member">Üye</option>
            </select>
            <select value={ordersFilter} onChange={(e) => setOrdersFilter(e.target.value)} className={selCls}>
              <option value="">Sipariş: tümü</option>
              <option value="none">Siparişi yok</option>
              <option value="some">Siparişi var</option>
            </select>
          </>
        )}
        <Button onClick={() => runSearch(0)} disabled={loading} className="gap-2 h-9">
          {loading ? <Loader2 size={14} className="animate-spin" /> : <Search size={14} />} Listele
        </Button>
      </div>

      <Card className="shadow-sm border-muted">
        <CardHeader className="pb-3">
          <CardTitle>Liste</CardTitle>
          <CardDescription>
            {!searched
              ? "Aramak ya da filtrelemek için yukarıdan seç, sonra Listele. Boş arama + Listele = en yeni kayıtlar."
              : `${total} sonuç · sayfa ${page + 1} / ${pages}`}
            {searched && kind === "member" && tierFilter === "kisi" && counts && (
              <span className="block text-xs mt-1" data-kisi-hint>
                Panodaki “Kişi” sayısına hesabı olmayan {counts.contacts} kişi kaydı da dahil — onlar Kişiler sekmesinde.
              </span>
            )}
          </CardDescription>
          {kind === "member" && sel.size > 0 && (
            <div className="flex flex-wrap items-center gap-2 pt-2">
              <span className="text-sm font-medium">{sel.size} hesap seçili</span>
              <Button size="sm" variant="outline" className="gap-1.5 text-red-700 border-red-200 hover:bg-red-50" disabled={deleting} onClick={deleteSelected}>
                {deleting ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />} Seçilenleri sil
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setSel(new Set())}>Seçimi kaldır</Button>
            </div>
          )}
        </CardHeader>
        <CardContent className="p-0">
          {loading ? (
            <div className="flex h-48 items-center justify-center"><Loader2 className="h-7 w-7 animate-spin text-muted-foreground" /></div>
          ) : !searched ? (
            <div className="py-12 text-center text-muted-foreground border-t text-sm">Henüz liste yok — ara ya da Listele&apos;ye bas.</div>
          ) : filtered.length === 0 ? (
            <div className="py-12 text-center text-muted-foreground border-t text-sm">Kayıt bulunamadı.</div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow className="bg-slate-50/50">
                  {kind === "member" && (
                    <TableHead className="w-8">
                      <input type="checkbox" title="Bu sayfadakileri seç (siparişi olanlar hariç)"
                        checked={members.some((m) => !m.order_count) && members.filter((m) => !m.order_count).every((m) => sel.has(m.id))}
                        onChange={(e) => setSel(e.target.checked ? new Set(members.filter((m) => !m.order_count).map((m) => m.id)) : new Set())} />
                    </TableHead>
                  )}
                  <TableHead>Ad / İletişim</TableHead>
                  <TableHead>Tür & Roller</TableHead>
                  <TableHead>Etiket / Beden</TableHead>
                  <TableHead>Tarih</TableHead>
                  <TableHead className="w-12"></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map(row => {
                  if (row.kind === "member") {
                    const member = row.member;
                    // Seviyeler üst üste eklenir (Tutkun Meraklı'yı da taşır); listede yalnız en yükseği (kullanıcı 2026-12-01)
                    const owned = allRoles.filter(r => r.slug !== "uye" && member.roleIds.includes(r.id)); // "Üye" hesap durumu rozetinde
                    const topTier = TIER_ORDER.find(s => owned.some(r => r.slug === s));
                    const memberRoles = owned.filter(r => !TIER_ORDER.includes(r.slug) || r.slug === topTier);
                    const memberTags  = member.tagOptionIds.map(id => allOptionsById.get(id)).filter(Boolean);
                    return (
                      <TableRow key={"m" + member.id} className="group cursor-pointer hover:bg-slate-50/60" onClick={() => router.push(`/admin/members/${member.id}`)}>
                        <TableCell onClick={(e) => e.stopPropagation()}>
                          {!member.order_count && (
                            <input type="checkbox" checked={sel.has(member.id)} title="Silmek için seç"
                              onChange={(e) => setSel((x) => { const n = new Set(x); if (e.target.checked) n.add(member.id); else n.delete(member.id); return n; })} />
                          )}
                        </TableCell>
                        <TableCell>
                          <div className="font-medium text-sm leading-tight">{member.first_name} {member.last_name}</div>
                          <div className="flex items-center gap-1 text-xs text-muted-foreground mt-0.5"><Mail size={11} /> {member.email ?? "—"}</div>
                          {member.phone && <div className="flex items-center gap-1 text-xs text-muted-foreground mt-0.5"><Phone size={11} /> {member.phone}</div>}
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-wrap gap-1">
                            {/* Hesap durumu: Misafir (şifresiz) · Doğrulanmamış · Üye — alışveriş seviyesi (Meraklı / Tutkun / Guru) roller olarak yanında */}
                            {member.account_state === "guest" ? (
                              <Badge className="text-[10px] font-semibold border px-1.5 py-0 bg-slate-100 text-slate-600 border-slate-200" title="Şifresiz hesap (misafir siparişi / eski siteden aktarım) — şifre belirleyince Üye olur">Misafir</Badge>
                            ) : member.account_state === "unverified" ? (
                              <Badge className="text-[10px] font-semibold border px-1.5 py-0 bg-amber-100 text-amber-800 border-amber-200" title="Şifresi var ama e-postasını doğrulamadı — ayrıcalıklar (kupon, Fırsatlar, iş ortaklığı) kapalı">Doğrulanmamış</Badge>
                            ) : (
                              <Badge className="text-[10px] font-semibold border px-1.5 py-0 bg-green-50 text-green-700 border-green-200">Üye</Badge>
                            )}
                            {/* "Eski site" rozeti listede gösterilmez (kullanıcı 2026-12-01); veri + Kaynak süzgeci duruyor */}
                            {member.marketing_consent && (
                              <Badge className="text-[10px] font-semibold border px-1.5 py-0 bg-sky-50 text-sky-700 border-sky-200" title="Kampanya e-postası almaya izin verdi">Kampanya izni</Badge>
                            )}
                            {memberRoles.map(r => (
                              <Badge key={r.id} className={cn("text-[10px] font-semibold border px-1.5 py-0", roleColor(r.slug))}>{r.name}</Badge>
                            ))}
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-wrap gap-1">
                            {memberTags.length ? memberTags.map(t => t && (
                              <Badge key={t.id} className="text-[10px] border bg-indigo-50 text-indigo-700 border-indigo-200 px-1.5 py-0">{t.groupName}: {t.value}</Badge>
                            )) : <span className="text-xs text-muted-foreground">—</span>}
                          </div>
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground whitespace-nowrap">
                          <div>{new Date(member.created_at).toLocaleDateString("tr-TR")}</div>
                          <div className="text-[10px] text-slate-500 mt-0.5">{member.order_count ? `${member.order_count} sipariş` : "sipariş yok"}</div>
                          {member.last_active_at && (
                            <div className="text-[10px] text-slate-400 mt-0.5" title={new Date(member.last_active_at).toLocaleString("tr-TR")}>
                              Son görülme: {relativeTime(member.last_active_at)}
                            </div>
                          )}
                        </TableCell>
                        <TableCell>
                          <Button variant="ghost" size="icon" className="h-8 w-8 opacity-0 group-hover:opacity-100 transition-opacity"
                            onClick={(e) => { e.stopPropagation(); openEdit(member); }} title="Rol ve Etiket Düzenle">
                            <UserCog size={15} />
                          </Button>
                        </TableCell>
                      </TableRow>
                    );
                  }
                  // contact
                  const c = row.contact;
                  return (
                    <TableRow key={"c" + c.id} className="group cursor-pointer hover:bg-amber-50/40" onClick={() => openEditContact(c)}>
                      <TableCell>
                        <div className="font-medium text-sm leading-tight">{c.full_name || <span className="text-slate-400 italic">İsimsiz</span>}</div>
                        {c.email && <div className="flex items-center gap-1 text-xs text-muted-foreground mt-0.5"><Mail size={11} /> {c.email}</div>}
                        {c.instagram_handle && <div className="flex items-center gap-1 text-xs text-muted-foreground mt-0.5"><AtSign size={11} /> @{c.instagram_handle}</div>}
                        {c.phone && <div className="flex items-center gap-1 text-xs text-muted-foreground mt-0.5"><Phone size={11} /> {c.phone}</div>}
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap gap-1">
                          <Badge className="text-[10px] font-semibold border px-1.5 py-0 bg-amber-100 text-amber-800 border-amber-200">Henüz Üye değil</Badge>
                          <Badge className="text-[10px] border px-1.5 py-0 bg-slate-50 text-slate-600 border-slate-200">{SOURCE_LABELS[c.source_channel] ?? c.source_channel}</Badge>
                        </div>
                      </TableCell>
                      <TableCell>
                        {c.shoe_size
                          ? <Badge className="text-[10px] border bg-indigo-50 text-indigo-700 border-indigo-200 px-1.5 py-0">Beden: {c.shoe_size}</Badge>
                          : <span className="text-xs text-muted-foreground">—</span>}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground whitespace-nowrap">{new Date(c.created_at).toLocaleDateString("tr-TR")}</TableCell>
                      <TableCell>
                        <Button variant="ghost" size="icon" className="h-8 w-8 opacity-0 group-hover:opacity-100 transition-opacity"
                          onClick={(e) => { e.stopPropagation(); openEditContact(c); }} title="Kişiyi Düzenle">
                          <UserCog size={15} />
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
          {searched && pages > 1 && (
            <div className="flex items-center justify-end gap-2 border-t px-4 py-3 text-sm">
              <Button variant="outline" size="sm" disabled={loading || page === 0} onClick={() => runSearch(page - 1)}>‹ Önceki</Button>
              <span className="text-muted-foreground">{page + 1} / {pages}</span>
              <Button variant="outline" size="sm" disabled={loading || page + 1 >= pages} onClick={() => runSearch(page + 1)}>Sonraki ›</Button>
            </div>
          )}
        </CardContent>
      </Card>

      {/* -- Üye rol/etiket dialog ----------------------- */}
      <Dialog open={!!editing} onOpenChange={open => !open && setEditing(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <UserCog size={18} />
              {editing?.first_name} {editing?.last_name}
              <span className="text-sm font-normal text-muted-foreground ml-1">{editing?.email}</span>
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-6 py-2">
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold"><UserCog size={15} className="text-blue-600" /> Roller</div>
              <div className="flex flex-wrap gap-2">
                {allRoles.map(role => {
                  const active = draftRoleIds.includes(role.id);
                  return (
                    <button key={role.id} onClick={() => toggleRole(role.id)}
                      className={cn("px-3 py-1.5 rounded-lg text-xs font-semibold border transition-all",
                        active ? cn(roleColor(role.slug), "shadow-sm") : "bg-slate-50 text-slate-400 border-slate-200 hover:border-slate-300")}>
                      {active ? "✓ " : ""}{role.name}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold"><Tags size={15} className="text-indigo-600" /> Etiketler</div>
              <div className="min-h-[36px] flex flex-wrap gap-1.5 p-2.5 rounded-xl border-2 border-slate-100 bg-slate-50/50">
                {draftTagOptionIds.length === 0 && <span className="text-xs text-muted-foreground italic self-center">Etiket yok</span>}
                {draftTagOptionIds.map(id => {
                  const opt = allOptionsById.get(id);
                  if (!opt) return null;
                  return (
                    <span key={id} className="inline-flex items-center gap-1 px-2 py-0.5 bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-md text-[11px] font-semibold">
                      <span className="text-indigo-400">{opt.groupName}:</span> {opt.value}
                      <button type="button" onClick={() => toggleTag(id)} className="ml-0.5 hover:text-red-500 transition-colors"><X size={10} /></button>
                    </span>
                  );
                })}
              </div>
              <div className="space-y-1.5">
                <div className="relative">
                  <Search size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
                  <input type="text" placeholder="Etiket ara ve ekle..." value={tagSearch} onChange={e => setTagSearch(e.target.value)}
                    className="w-full pl-7 pr-3 h-8 text-xs rounded-lg border border-input bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400" />
                </div>
                {tagSearch.trim().length > 0 && (
                  <div className="max-h-40 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-sm divide-y divide-slate-50">
                    {(() => {
                      const q = tagSearch.toLowerCase();
                      const results = tagGroups.flatMap(g =>
                        g.options.filter(o => !draftTagOptionIds.includes(o.id) && (o.value.toLowerCase().includes(q) || g.name.toLowerCase().includes(q)))
                          .map(o => ({ ...o, groupName: g.name })));
                      if (results.length === 0) return <div className="px-3 py-2 text-xs text-muted-foreground italic">Sonuç yok.</div>;
                      return results.map(o => (
                        <button key={o.id} type="button" onClick={() => { toggleTag(o.id); setTagSearch(""); }}
                          className="w-full flex items-center gap-2 px-3 py-2 text-xs hover:bg-indigo-50 transition-colors text-left">
                          <Plus size={11} className="text-indigo-400 shrink-0" />
                          <span className="text-muted-foreground">{o.groupName}:</span>
                          <span className="font-medium">{o.value}</span>
                        </button>
                      ));
                    })()}
                  </div>
                )}
              </div>
            </div>
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold"><Activity size={15} className="text-olive-600" /> Ziyaret Geçmişi</div>
              {editing?.id && <MemberJourney userId={editing.id} />}
            </div>
          </div>
          <div className="flex justify-end gap-3 pt-2 border-t">
            <Button variant="outline" onClick={() => setEditing(null)}>İptal</Button>
            <Button onClick={handleSave} disabled={saving} className="bg-blue-600 hover:bg-blue-700">
              {saving ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null} Kaydet
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* -- Kişi ekle/düzenle dialog -------------------- */}
      <Dialog open={contactOpen} onOpenChange={setContactOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <UserPlus size={18} /> {contactId ? "Kişiyi Düzenle" : "Yeni Kişi"}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3 pt-2">
            <p className="text-xs text-muted-foreground">Bilgilerin hepsi opsiyonel — elinde ne varsa gir (sadece Instagram bile olur).</p>

            {/* Üyeyle Birleştir — aynı e-postalı bir üye bulunduysa */}
            {contactMatch && (
              <div className="flex items-center justify-between gap-3 rounded-xl border border-blue-200 bg-blue-50 px-3 py-2.5">
                <div className="text-xs text-blue-900">
                  Bu kişi <b>{contactMatch.name}</b> üyesiyle eşleşiyor. Birleştirirsen kişi listeden kalkar, geçmişi üyeye taşınır.
                </div>
                <Button size="sm" onClick={mergeContactWithMember} disabled={merging} className="gap-1.5 bg-blue-600 hover:bg-blue-700 shrink-0">
                  {merging ? <Loader2 size={14} className="animate-spin" /> : <Link2 size={14} />} Üyeyle Birleştir
                </Button>
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1 col-span-2">
                <label className="text-xs font-semibold">Ad Soyad</label>
                <Input value={cForm.full_name} onChange={e => setCForm(f => ({ ...f, full_name: e.target.value }))} placeholder="Ör. Ayşe Yılmaz" />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold">E-posta</label>
                <Input type="email" value={cForm.email} onChange={e => setCForm(f => ({ ...f, email: e.target.value }))} placeholder="ornek@mail.com" />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold">Telefon</label>
                <Input value={cForm.phone} onChange={e => setCForm(f => ({ ...f, phone: e.target.value }))} placeholder="05xx..." />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold">Instagram</label>
                <Input value={cForm.instagram_handle} onChange={e => setCForm(f => ({ ...f, instagram_handle: e.target.value }))} placeholder="kullanici_adi" />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold">Ayakkabı No</label>
                <Input value={cForm.shoe_size} onChange={e => setCForm(f => ({ ...f, shoe_size: e.target.value }))} placeholder="38" />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold">Kaynak</label>
                <select value={cForm.source_channel} onChange={e => setCForm(f => ({ ...f, source_channel: e.target.value }))}
                  className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm">
                  {Object.entries(SOURCE_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold">Durum</label>
                <select value={cForm.status} onChange={e => setCForm(f => ({ ...f, status: e.target.value }))}
                  className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm">
                  <option value="lead">İlgili</option>
                  <option value="contacted">Görüşüldü</option>
                  <option value="converted">Üyeye döndü</option>
                </select>
              </div>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold">Not</label>
              <textarea value={cForm.note} onChange={e => setCForm(f => ({ ...f, note: e.target.value }))}
                placeholder="Ne konuşuldu, ne istiyor..." className="w-full min-h-[70px] rounded-xl border-2 border-slate-100 px-3 py-2 text-sm focus:outline-none focus:border-olive-400" />
            </div>
          </div>
          <div className="flex justify-between gap-3 pt-3 border-t mt-3">
            {contactId ? (
              <Button variant="ghost" onClick={deleteContact} className="text-red-600 hover:bg-red-50 gap-1.5"><Trash2 size={14} /> Sil</Button>
            ) : <span />}
            <div className="flex gap-3">
              <Button variant="outline" onClick={() => setContactOpen(false)}>İptal</Button>
              <Button onClick={saveContact} disabled={cSaving} className="gap-2">
                {cSaving && <Loader2 size={14} className="animate-spin" />} Kaydet
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

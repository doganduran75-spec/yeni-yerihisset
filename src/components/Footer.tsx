"use client";

import Link from "next/link";
import CookiePreferencesLink from "@/components/CookiePreferencesLink";
import { useSectionFlags } from "@/lib/section-flags-client";
import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { useBotTrap } from "@/components/BotTrap";
import { solvePow } from "@/lib/pow-client";
import { SOCIAL_LINKS } from "@/config/social";

// Marka simgeleri satır içi SVG (lucide marka ikonlarını kaldırdı)
function SocialIcon({ name }: { name: string }) {
  if (name === "instagram") return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="3" width="18" height="18" rx="5" /><circle cx="12" cy="12" r="4" /><circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none" />
    </svg>
  );
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M13.5 21v-7.5h2.5l.4-3h-2.9V8.6c0-.9.3-1.5 1.5-1.5h1.5V4.4c-.3 0-1.2-.1-2.2-.1-2.2 0-3.7 1.3-3.7 3.8v2.4H8v3h2.6V21h2.9z" />
    </svg>
  );
}

// Bülten kaydı (ana sayfadaki DesktopFooter ile aynı uç: /api/newsletter + bot tuzağı)
function NewsletterForm() {
  const bot = useBotTrap();
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"idle" | "loading" | "ok" | "err">("idle");
  const [msg, setMsg] = useState("");
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (state === "loading") return;
    setState("loading");
    try {
      const res = await fetch("/api/newsletter", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, ...bot.fields(), _s: e.nativeEvent.isTrusted ? 1 : 0, pow: await solvePow(email) }),
      });
      const d = await res.json().catch(() => ({}));
      if (res.ok) { setState("ok"); setMsg(d.message || "Teşekkürler! Kaydınız alındı."); setEmail(""); }
      else { setState("err"); setMsg(d.error || "Bir sorun oluştu."); }
    } catch {
      setState("err"); setMsg("Bağlantı hatası, tekrar deneyin.");
    }
  }
  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      {bot.trap}
      <Input type="email" required value={email} onChange={(e) => { setEmail(e.target.value); setState("idle"); }}
        placeholder="E-posta adresiniz" className="h-14 rounded-2xl bg-white border-slate-200 font-bold italic" />
      <Button type="submit" disabled={state === "loading"} className="h-14 rounded-2xl bg-olive-700 hover:bg-olive-600 text-white font-black tracking-widest uppercase transition-all shadow-xl shadow-slate-100">
        {state === "loading" ? "…" : "ABONE OL"}
      </Button>
      {msg && <p className={`text-xs font-bold ${state === "ok" ? "text-olive-700" : "text-red-600"}`}>{msg}</p>}
    </form>
  );
}

export default function Footer() {
  const flags = useSectionFlags(); // Fırsatlar / Bilgi Bankası kapalıysa bağlantı yok (2026-11-15)
  return (
    <footer className="py-24 border-t bg-cream">
      <div className="container mx-auto px-4 grid grid-cols-1 md:grid-cols-4 gap-16">
        <div className="space-y-8">
          <Link href="/" className="text-3xl font-black tracking-tighter text-olive-600">
            Yeri<span className="text-slate-900">Hisset</span>
          </Link>
          <p className="text-sm font-medium text-slate-500 leading-bold">
            Doğal ayak anatomisini koruyan, sıfır düşüş ve geniş burun tasarımlı barefoot ayakkabılarla yeri hissedin.
          </p>
          <div className="flex gap-4">
            {SOCIAL_LINKS.map((s) => (
              <a key={s.key} href={s.url} target="_blank" rel="noopener noreferrer" aria-label={s.label} title={s.label} data-footer-social={s.key}
                className="w-10 h-10 rounded-xl bg-slate-200 text-slate-700 hover:bg-olive-600 hover:text-white transition-all flex items-center justify-center">
                <SocialIcon name={s.key} />
              </a>
            ))}
          </div>
        </div>
        
        <div className="space-y-8">
          <h5 className="text-xs font-black uppercase tracking-[0.2em] text-slate-900">Kurumsal</h5>
          <ul className="space-y-4 text-sm font-bold text-slate-500 italic">
            <li><Link href="/barefoot-nedir" className="hover:text-olive-600 transition-colors uppercase">Barefoot Nedir?</Link></li>
            <li><Link href="/hakkimizda" className="hover:text-olive-600 transition-colors uppercase">Hakkımızda</Link></li>
            <li><Link href="/iletisim" className="hover:text-olive-600 transition-colors uppercase">İletişim</Link></li>
            {flags.kb && <li><Link href="/bilgi-bankasi" className="hover:text-olive-600 transition-colors uppercase">Bilgi Bankası</Link></li>}
            {flags.deals && <li><Link href="/firsatlar" className="hover:text-olive-600 transition-colors uppercase">Fırsatlar</Link></li>}
          </ul>
        </div>
        
        <div className="space-y-8">
          <h5 className="text-xs font-black uppercase tracking-[0.2em] text-slate-900">Yardım & Destek</h5>
          <ul className="space-y-4 text-sm font-bold text-slate-500 italic">
            <li><Link href="/account?tab=orders" className="hover:text-olive-600 transition-colors uppercase">Sipariş Takibi</Link></li>
            <li><Link href="/iade-degisim" className="hover:text-olive-600 transition-colors uppercase">İade ve Değişim</Link></li>
            <li><Link href="/iade-degisim" className="hover:text-olive-600 transition-colors uppercase">Kargo Bilgileri</Link></li>
            {flags.kb && <li><Link href="/bilgi-bankasi" className="hover:text-olive-600 transition-colors uppercase">Sıkça Sorulan Sorular</Link></li>}
          </ul>
        </div>
        
        <div className="space-y-8">
          <h5 className="text-xs font-black uppercase tracking-[0.2em] text-slate-900">Haber Bülteni</h5>
          <p className="text-sm font-medium text-slate-500 italic leading-relaxed">Yeni koleksiyonlar ve özel indirimlerden ilk siz haberdar olun.</p>
          <NewsletterForm />
        </div>
      </div>
      
      <div className="container mx-auto px-4 mt-24 pt-12 border-t border-slate-200 flex flex-col md:flex-row justify-between items-center gap-8">
        <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest italic">
          © {new Date().getFullYear()} YeriHisset. TÜM HAKLARI SAKLIDIR.
        </p>
        <div className="flex flex-wrap gap-x-6 gap-y-2 text-[10px] font-black text-slate-400 uppercase tracking-widest italic">
           <Link href="/gizlilik" className="hover:text-slate-900 transition-colors">Gizlilik</Link>
           <Link href="/kvkk" className="hover:text-slate-900 transition-colors">KVKK</Link>
           <Link href="/cerez-politikasi" className="hover:text-slate-900 transition-colors">Çerez Politikası</Link>
           <CookiePreferencesLink className="hover:text-slate-900 transition-colors uppercase italic font-black tracking-widest">Çerez Tercihleri</CookiePreferencesLink>
           <Link href="/mesafeli-satis" className="hover:text-slate-900 transition-colors">Mesafeli Satış</Link>
           <Link href="/uyelik-sozlesmesi" className="hover:text-slate-900 transition-colors">Üyelik Sözleşmesi</Link>
           <Link href="/iade-degisim" className="hover:text-slate-900 transition-colors">İade & Değişim</Link>
        </div>
      </div>
    </footer>
  );
}

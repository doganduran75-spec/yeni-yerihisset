"use client";

// Hesabım üst çubuğu (kullanıcı 2026-11-29: "ana sayfaya nasıl döneceğim çok net değil; yerihisset'e basınca dönüyor ama
// kişiler anlayamayabilir; hesabım ve sepet gibi klasik e-ticaret görselleri, ev logosuyla ana sayfa"):
// logo + yazılı simgeler — Ana Sayfa · Sepet (adet) · Çıkış.
import { useEffect, useState } from "react";
import Link from "next/link";
import { Home, ShoppingBag, LogOut } from "lucide-react";
import { useCartStore } from "@/store/useCartStore";

const item = "flex flex-col items-center justify-center gap-0.5 min-w-14 h-12 px-2 rounded-xl text-slate-600 hover:bg-slate-50 hover:text-olive-600 transition-colors";
const lbl = "text-[10.5px] font-bold leading-none";

export default function AccountHeader({ name, onSignOut }: { name?: string | null; onSignOut: () => void }) {
  const { items } = useCartStore();
  const [mounted, setMounted] = useState(false);
  useEffect(() => { setMounted(true); }, []); // eslint-disable-line react-hooks/set-state-in-effect
  const count = mounted ? items.reduce((n, i) => n + i.quantity, 0) : 0;
  return (
    <header className="bg-white border-b sticky top-0 z-40" data-account-header>
      <div className="container mx-auto px-4 h-16 flex items-center justify-between gap-3">
        <Link href="/" className="text-xl font-black tracking-tighter text-olive-600">
          Yeri<span className="text-slate-900">Hisset</span>
        </Link>
        <div className="flex items-center gap-1">
          {name && <span className="text-sm font-bold text-slate-500 hidden sm:block mr-3">Hoş geldin, {name}</span>}
          <Link href="/" className={item} data-account-home>
            <Home size={20} /><span className={lbl}>Ana Sayfa</span>
          </Link>
          <Link href="/sepet" className={`${item} relative`} data-account-cart>
            <ShoppingBag size={20} /><span className={lbl}>Sepet</span>
            {count > 0 && (
              <span className="absolute top-0.5 right-2 min-w-[18px] h-[18px] px-1 rounded-full bg-olive-600 text-white text-[10px] font-black flex items-center justify-center border-2 border-white">{count}</span>
            )}
          </Link>
          <button type="button" onClick={onSignOut} className={`${item} hover:text-red-500`} data-account-signout>
            <LogOut size={20} /><span className={lbl}>Çıkış</span>
          </button>
        </div>
      </div>
    </header>
  );
}

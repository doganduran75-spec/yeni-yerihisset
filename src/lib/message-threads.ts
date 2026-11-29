// SİPARİŞ KONUŞMASI CEVAP BEKLİYOR MU — pano ("Cevaplanacak mesaj / soru") ve Mesajlar ekranı aynı kuralı kullanır.
// Son mesaj müşterideyse cevap bekler; yönetici "Cevaplamaya gerek yok" dediyse (orders.messages_no_reply_at, MIG 20261207)
// o andan önceki mesajlar beklemez — müşteri sonra yeniden yazarsa konuşma yine cevap bekler (kullanıcı 2026-11-29).

export type ThreadState = { last_role: string; last_at: string; no_reply_at?: string | null };

export function needsReply(t: ThreadState): boolean {
  if (t.last_role !== "user") return false;
  if (!t.no_reply_at) return true;
  return new Date(t.no_reply_at).getTime() < new Date(t.last_at).getTime();
}

/** Yönetici "gerek yok" dedi ve o zamandan beri müşteri yazmadı */
export function closedWithoutReply(t: ThreadState): boolean {
  return t.last_role === "user" && !needsReply(t);
}

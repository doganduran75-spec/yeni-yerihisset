// E-posta onayında "türü onayla" (kullanıcı 2026-11-29): aynı kişiye aynı türden birden çok e-posta beklerken (ör. üye
// "tekrar gönder"e üç kez basmış) yalnız EN YENİSİ gider, eskiler "gönderilmedi" olur — kişiye üç e-posta gitmesin
// (e-posta doğrulamada yalnız son bağlantı geçerli). Saf fonksiyon (regresyon doğrudan dener).
export function pickLatestPerRecipient<T extends { id: string; created_at: string; payload?: { to?: unknown } | null }>(rows: T[]) {
  const key = (r: T) => String(r.payload?.to ?? "").trim().toLowerCase() || `#${r.id}`;
  const latest = new Map<string, T>();
  for (const r of rows) {
    const k = key(r), cur = latest.get(k);
    if (!cur || r.created_at > cur.created_at) latest.set(k, r);
  }
  const send = new Set([...latest.values()].map((r) => r.id));
  return { send: rows.filter((r) => send.has(r.id)), skip: rows.filter((r) => !send.has(r.id)) };
}

-- MESAJ: "CEVAPLAMAYA GEREK YOK" (kullanıcı 2026-11-29: "müşteriye tekrar cevap yazmayacağım senaryo olabilir").
-- Sipariş konuşmasının son mesajı müşterideyse "Cevaplanacak mesaj" sayılıyordu; yönetici bu işaretle konuşmayı kapatır.
-- Müşteri bu andan SONRA yeniden yazarsa konuşma kendiliğinden yine "cevaplanacak" olur. Kural: src/lib/message-threads.ts.
-- Yalnız yönetici yazar (orders yönetici güncelleme kuralı); müşteriye bir şey gitmez.
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS messages_no_reply_at timestamptz;
COMMENT ON COLUMN public.orders.messages_no_reply_at IS 'Yönetici "cevaplamaya gerek yok" dedi — bu andan önceki müşteri mesajları cevap beklemez';

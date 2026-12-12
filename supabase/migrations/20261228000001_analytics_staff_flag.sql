-- İSTATİSTİKTE YÖNETİCİ (kullanıcı 2026-12-12: "istatistiklerde admin'i de ayıklamak ne kadar doğru düşün"):
-- yöneticinin kendi gezintisi (siteyi kontrol, deneme siparişi, panel) ziyaretçi sayısını, dönüşüm oranını ve kaynak
-- tablosunu şişiriyordu; istatistik ekranı hiç ayıklamıyordu (yalnız analiz paketi, giriş yapılmışsa). Ziyaret SİLİNMEZ,
-- işaretlenir: istatistik varsayılan olarak ayıklar, "Yöneticiyi göster" ile görünür. Tarayıcı işareti src/lib/track.ts.
ALTER TABLE public.analytics_sessions ADD COLUMN IF NOT EXISTS is_staff boolean NOT NULL DEFAULT false;

-- Geçmiş: yöneticinin giriş yaptığı ziyaretler + yönetici panelinden başlayan / panel sayfası açılan ziyaretler
UPDATE public.analytics_sessions s SET is_staff = true
 WHERE NOT s.is_staff
   AND (EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = s.user_id AND p.role = 'admin')
        OR s.landing_path LIKE '/admin%'
        OR EXISTS (SELECT 1 FROM public.analytics_events e WHERE e.session_id = s.session_id AND e.path LIKE '/admin%'));
-- Panel sayfası görüntülemeleri artık kaydedilmiyor; geçmiştekiler silinmez (ziyaret zaten yönetici işaretli).

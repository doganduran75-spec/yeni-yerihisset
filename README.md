# YeriHisset

yerihisset.com e-ticaret sitesi, yönetim paneli ve pazaryeri entegrasyonları. Aynı uygulama attipas.com.tr ve dodura.com
tanıtım sitelerini de açar.

**Teknoloji:** Next.js 16 (App Router) · React 19 · TypeScript · Tailwind · kendi sunucumuzda Supabase (PostgreSQL) · Caddy · pm2

## Buradan başla

| Ne arıyorsun? | Dosya |
|---|---|
| Sistem nasıl kurulu, kod nerede, veri nasıl akıyor | [docs/MIMARI.md](docs/MIMARI.md) |
| Bir şey bozuldu, ne yapacağım (runbook) | [docs/RUNBOOK.md](docs/RUNBOOK.md) |
| Hangi hesap ve erişim gerekiyor | [docs/ERISIM-LISTESI.md](docs/ERISIM-LISTESI.md) |
| Sunucu ya da veri kayboldu, yedekten dönüş | [docs/FELAKET-KURTARMA.md](docs/FELAKET-KURTARMA.md) |
| Otomatik testler neyi denetliyor | [docs/REGRESYON-PAKETI.md](docs/REGRESYON-PAKETI.md) |

**Site şu an kapalıysa** doğrudan [RUNBOOK › Site açılmıyor](docs/RUNBOOK.md#1-site-açılmıyor) bölümüne git.

## Günlük çalışma

```bash
npm ci
npm run dev                                  # http://localhost:3000 (.env.local gerekir, bkz. MIMARI › Yerelde çalıştırma)
npx tsc --noEmit                             # tip denetimi
```

Yayına alma: `main` dalına push et, sonra sunucuda:

```bash
cd /opt/yerihisset-app && git pull && bash scripts/deploy.sh
```

> Next.js 16 önceki sürümlerden farklıdır. Kod yazmadan önce `node_modules/next/dist/docs/` içindeki ilgili rehbere bak.

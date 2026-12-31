# Cloudflare Workers AI - Kısa Link ve Başlık Etiketleme

Bulut Bilişim (BLG-21017) 14. Hafta uygulama projesi kapsamında hazırlanan tek dosyalı Cloudflare Worker prototipi.

- **Canlı adres:** https://worker.sema-erenturk6.workers.dev
- **Zorunlu yol:** `/r/<code>` üzerinden `302` HTTP yönlendirmesi (AI durumundan bağımsız çalışır).
- **İsteğe bağlı AI:** `/api/shorten` içinde `env.AI` bağlaması ve yedek model listesi (`CANDIDATE_MODELS`) ile başlık etiketleme; kota simülasyonunda `tag: null` ile kesintisiz yedek davranış.
- **Not:** Kısa bağlantılar prototip amacıyla bellek içi `Map` yapısında tutulur; günlük kota sayacı uygulama içi demo sayacıdır.

const DAILY_LIMIT = 50; // Uygulama içi günlük demo sınırı (gerçek kullanım Workers AI panelinde)
const CANDIDATE_MODELS = [
  "@cf/meta/llama-3.2-3b-instruct",
  "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
  "@cf/mistralai/mistral-small-3.1-24b-instruct",
  "@cf/qwen/qwen2.5-coder-32b-instruct",
];

const links = new Map();
let quotaState = { day: "", used: 0 };

function getQuota() {
  const today = new Date().toISOString().slice(0, 10);
  if (quotaState.day !== today) {
    quotaState = { day: today, used: 0 };
  }
  return quotaState;
}

const HTML_PAGE = `<!DOCTYPE html>
<html lang="tr">
<head>
  <meta charset="UTF-8" />
  <title>Kısa Link + Workers AI</title>
  <style>
    body { font-family: system-ui, sans-serif; max-width: 700px; margin: 36px auto; padding: 0 16px; background: #0f172a; color: #f8fafc; }
    .card { background: #1e293b; padding: 20px; border-radius: 12px; margin-bottom: 16px; }
    input[type="text"], input[type="url"], select { width: 100%; padding: 10px; margin: 6px 0 12px; border-radius: 8px; border: 1px solid #334155; background: #0f172a; color: #fff; box-sizing: border-box; }
    button { background: #f97316; color: #fff; border: none; padding: 10px 18px; border-radius: 8px; cursor: pointer; font-weight: bold; }
    pre { background: #020617; padding: 12px; border-radius: 8px; overflow-x: auto; color: #38bdf8; }
    a { color: #38bdf8; }
  </style>
</head>
<body>
  <h2>Kısa Link Servisi (Cloudflare Workers AI)</h2>
  <div class="card">
    <form id="f">
      <label>Hedef URL</label>
      <input type="url" id="url" value="https://www.comu.edu.tr" required />
      <label>Bağlantı Başlığı</label>
      <input type="text" id="title" value="ÇOMÜ Bilgisayar Programcılığı Ders Notları" required />
      <label>AI Modu</label>
      <select id="mode">
        <option value="on" selected>Açık (Workers AI ile etiketle)</option>
        <option value="off">Kapalı (Kota doldu simülasyonu)</option>
      </select>
      <button type="submit">Kısalt ve Etiketle</button>
    </form>
  </div>
  <div class="card">
    <strong>Sonuç:</strong>
    <pre id="out">Henüz istek gönderilmedi.</pre>
    <div id="shortLinkArea"></div>
  </div>
  <script>
    document.getElementById("f").addEventListener("submit", async (e) => {
      e.preventDefault();
      const out = document.getElementById("out");
      const area = document.getElementById("shortLinkArea");
      out.textContent = "Çalışıyor...";
      area.innerHTML = "";
      const mode = document.getElementById("mode").value;
      const res = await fetch("/api/shorten", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: document.getElementById("url").value,
          title: document.getElementById("title").value,
          simulateQuotaFull: mode === "off",
        }),
      });
      const data = await res.json();
      out.textContent = JSON.stringify(data, null, 2);
      if (data.short_url) {
        area.innerHTML = '<p>Yönlendirme testi: <a href="' + data.short_url + '" target="_blank">' + data.short_url + '</a></p>';
      }
    });
  </script>
</body>
</html>`;

async function runWithFallback(env, title) {
  const errors = [];
  for (const model of CANDIDATE_MODELS) {
    try {
      const aiRes = await env.AI.run(model, {
        messages: [
          {
            role: "system",
            content:
              "Verilen başlığı yalnızca 1-2 kelimelik Türkçe kategori olarak etiketle (ör: Eğitim, Haber, Teknoloji, Alışveriş, Diğer). Açıklama yazma.",
          },
          { role: "user", content: title },
        ],
        max_tokens: 16,
      });

      const rawTag =
        aiRes?.response ??
        aiRes?.result?.response ??
        aiRes?.choices?.[0]?.message?.content ??
        (typeof aiRes === "string" ? aiRes : "");

      return { ok: true, model, tag: String(rawTag || "Diğer").trim(), errors };
    } catch (err) {
      errors.push(`${model}: ${String(err?.message || err)}`);
    }
  }
  return { ok: false, model: null, tag: null, errors };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/" && request.method === "GET") {
      return new Response(HTML_PAGE, {
        headers: { "Content-Type": "text/html; charset=utf-8" },
      });
    }

    if (url.pathname.startsWith("/r/")) {
      const code = url.pathname.slice(3);
      const target = links.get(code);
      if (!target) return new Response("Kısa link bulunamadı", { status: 404 });
      return Response.redirect(target, 302);
    }

    if (url.pathname === "/api/shorten" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const targetUrl = String(body.url || "").trim();
      const title = String(body.title || "").trim();
      const simulateQuotaFull = Boolean(body.simulateQuotaFull);

      if (!targetUrl || !title) {
        return Response.json({ error: "url ve title zorunludur" }, { status: 400 });
      }

      const code = Math.random().toString(36).slice(2, 8);
      links.set(code, targetUrl);
      const shortUrl = `${url.origin}/r/${code}`;

      const q = getQuota();
      const start = performance.now();

      if (simulateQuotaFull) {
        return Response.json({
          short_url: shortUrl,
          target_url: targetUrl,
          title,
          tag: null,
          ai_status: "simulated_quota_full",
          has_ai_binding: Boolean(env.AI),
          latency_ms: Math.round(performance.now() - start),
          quota: {
            day: q.day,
            used: q.used,
            limit: DAILY_LIMIT,
            remaining: Math.max(0, DAILY_LIMIT - q.used),
          },
        });
      }

      if (!env.AI) {
        return Response.json({
          short_url: shortUrl,
          target_url: targetUrl,
          title,
          tag: null,
          ai_status: "missing_AI_binding",
          has_ai_binding: false,
          latency_ms: Math.round(performance.now() - start),
          quota: {
            day: q.day,
            used: q.used,
            limit: DAILY_LIMIT,
            remaining: Math.max(0, DAILY_LIMIT - q.used),
          },
        });
      }

      q.used += 1;
      const result = await runWithFallback(env, title);
      const latencyMs = Math.round(performance.now() - start);

      if (result.ok) {
        return Response.json({
          short_url: shortUrl,
          target_url: targetUrl,
          title,
          tag: result.tag,
          model: result.model,
          ai_status: "ok",
          has_ai_binding: true,
          latency_ms: latencyMs,
          quota: {
            day: q.day,
            used: q.used,
            limit: DAILY_LIMIT,
            remaining: Math.max(0, DAILY_LIMIT - q.used),
          },
        });
      }

      const joined = result.errors.join(" | ");
      const isQuota = joined.includes("429") || joined.includes("3036") || /quota|limit|rate/i.test(joined);

      return Response.json({
        short_url: shortUrl,
        target_url: targetUrl,
        title,
        tag: null,
        ai_status: isQuota ? "quota_exhausted" : "ai_run_error",
        errors: result.errors,
        has_ai_binding: true,
        latency_ms: latencyMs,
        quota: {
          day: q.day,
          used: q.used,
          limit: DAILY_LIMIT,
          remaining: Math.max(0, DAILY_LIMIT - q.used),
        },
      });
    }

    return new Response("Bulunamadı", { status: 404 });
  },
};

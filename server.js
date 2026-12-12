// Практикум 14: локальний Node.js HTTP-сервер (варіант 6 — Конвертер валют)
// Роздає статичні файли застосунку та надає JSON API:
//   GET /api/rates                            -> локальний об'єкт курсів валют
//   GET /api/rates?from=USD&to=UAH&amount=100 -> обчислення конвертації на сервері (або 404)

const http = require("http");
const fs = require("fs");
const path = require("path");

const PORT = 3000;
const PUBLIC_DIR = __dirname;

// Локальний об'єкт курсів валют відносно базової валюти USD
const LOCAL_RATES = {
  USD: 1,
  EUR: 0.9254,
  GBP: 0.7865,
  PLN: 4.062,
  JPY: 154.35,
  UAH: 41.65,
};

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
};

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
  });
  res.end(JSON.stringify(payload, null, 2));
}

function serveStaticFile(res, urlPath) {
  const safePath = path
    .normalize(urlPath === "/" ? "/index.html" : urlPath)
    .replace(/^(\.\.[/\\])+/, "");
  const filePath = path.join(PUBLIC_DIR, safePath);

  fs.readFile(filePath, (err, content) => {
    if (err) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("404 — Файл не знайдено");
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || "application/octet-stream";
    res.writeHead(200, { "Content-Type": contentType });
    res.end(content);
  });
}

const server = http.createServer((req, res) => {
  const parsedUrl = new URL(req.url, `http://${req.headers.host}`);
  const pathname = parsedUrl.pathname;

  // 1. Обробка API-ендпоінта /api/rates
  if (pathname === "/api/rates" && req.method === "GET") {
    const fromParam = parsedUrl.searchParams.get("from");
    const toParam = parsedUrl.searchParams.get("to");
    const amountParam = parsedUrl.searchParams.get("amount");

    // Якщо передано query-параметри from та to — обчислюємо конвертацію на сервері
    if (fromParam || toParam) {
      const from = (fromParam || "USD").toUpperCase();
      const to = (toParam || "UAH").toUpperCase();
      const amount = amountParam !== null ? Number(amountParam) : 1;

      if (!LOCAL_RATES[from] || !LOCAL_RATES[to]) {
        return sendJson(res, 404, {
          result: "error",
          error: `Непідтримуваний код валюти: ${!LOCAL_RATES[from] ? from : to}`,
          supported: Object.keys(LOCAL_RATES),
        });
      }

      if (Number.isNaN(amount) || amount <= 0) {
        return sendJson(res, 400, {
          result: "error",
          error: "Параметр amount має бути додатним числом",
        });
      }

      const rate = LOCAL_RATES[to] / LOCAL_RATES[from];
      const converted = Number((amount * rate).toFixed(4));

      return sendJson(res, 200, {
        result: "success",
        from,
        to,
        amount,
        rate: Number(rate.toFixed(4)),
        converted,
        timestamp: new Date().toISOString(),
      });
    }

    // Інакше повертаємо повний об'єкт локальних курсів валют
    return sendJson(res, 200, {
      result: "success",
      provider: "Local Node.js Server",
      base_code: "USD",
      time_last_update_utc: new Date().toUTCString(),
      rates: LOCAL_RATES,
    });
  }

  // 2. Будь-який неіснуючий /api/* маршрут -> 404 JSON
  if (pathname.startsWith("/api/")) {
    return sendJson(res, 404, {
      result: "error",
      error: `Ендпоінт ${pathname} не знайдено`,
    });
  }

  // 3. Роздача статичних файлів клієнтської частини
  serveStaticFile(res, pathname);
});

server.listen(PORT, () => {
  console.log(`Сервер запущено на http://localhost:${PORT}`);
  console.log(`API курсів: http://localhost:${PORT}/api/rates`);
  console.log(
    `Конвертація: http://localhost:${PORT}/api/rates?from=USD&to=UAH&amount=100`,
  );
});

// Додаткове завдання (extra-1): захищений Node.js HTTP-сервер
// - Роздає лише статику з теки public/ із надійною перевіркою межі теки та обробкою /% (400 JSON)
// - Повна валідація amount у /api/rates (Number.isFinite, > 0, <= MAX_AMOUNT)
// - Заголовки безпеки на ВСІХ відповідях: X-Content-Type-Options, Content-Security-Policy, Referrer-Policy

const http = require("http");
const fs = require("fs");
const path = require("path");

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC_DIR = path.resolve(__dirname, "public");
const MAX_AMOUNT = 1_000_000_000; // Верхня межа суми: 1 млрд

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

// Обов'язкові заголовки безпеки для всіх відповідей сервера
const SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy": [
    "default-src 'self'",
    "script-src 'self' https://unpkg.com 'unsafe-eval'",
    "style-src 'self' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    "img-src 'self' data:",
    "connect-src 'self'",
  ].join("; "),
  "Referrer-Policy": "no-referrer",
};

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, {
    ...SECURITY_HEADERS,
    "Content-Type": "application/json; charset=utf-8",
  });
  res.end(JSON.stringify(payload, null, 2));
}

function serveStaticFile(res, rawPathname) {
  let decodedPath;
  try {
    decodedPath = decodeURIComponent(rawPathname);
  } catch {
    return sendJson(res, 400, {
      result: "error",
      error: "Некоректне кодування шляху URL",
    });
  }

  if (decodedPath.includes("\0")) {
    return sendJson(res, 400, {
      result: "error",
      error: "Неприпустимий символ у шляху URL",
    });
  }

  const relativePath =
    decodedPath === "/" ? "index.html" : decodedPath.replace(/^\/+/, "");
  const resolvedPath = path.resolve(PUBLIC_DIR, relativePath);

  // Надійна перевірка межі теки PUBLIC_DIR
  if (
    resolvedPath !== PUBLIC_DIR &&
    !resolvedPath.startsWith(PUBLIC_DIR + path.sep)
  ) {
    return sendJson(res, 403, {
      result: "error",
      error: "Доступ поза межами клієнтської теки заборонено",
    });
  }

  fs.stat(resolvedPath, (statErr, stats) => {
    if (statErr || !stats.isFile()) {
      return sendJson(res, 404, {
        result: "error",
        error: "Ресурс не знайдено",
      });
    }

    fs.readFile(resolvedPath, (readErr, content) => {
      if (readErr) {
        return sendJson(res, 500, {
          result: "error",
          error: "Помилка читання файлу",
        });
      }

      const ext = path.extname(resolvedPath).toLowerCase();
      const contentType = MIME_TYPES[ext] || "application/octet-stream";
      res.writeHead(200, {
        ...SECURITY_HEADERS,
        "Content-Type": contentType,
      });
      res.end(content);
    });
  });
}

function createAppServer() {
  return http.createServer((req, res) => {
    let parsedUrl;
    try {
      parsedUrl = new URL(req.url, `http://${req.headers.host || "localhost"}`);
    } catch {
      return sendJson(res, 400, {
        result: "error",
        error: "Некоректний URL запиту",
      });
    }

    const pathname = parsedUrl.pathname;

    // 1. API-ендпоінт /api/rates
    if (pathname === "/api/rates" && req.method === "GET") {
      const fromParam = parsedUrl.searchParams.get("from");
      const toParam = parsedUrl.searchParams.get("to");
      const amountParam = parsedUrl.searchParams.get("amount");

      if (fromParam !== null || toParam !== null || amountParam !== null) {
        const fromRaw = fromParam || "USD";
        const toRaw = toParam || "UAH";
        const from = fromRaw.toUpperCase();
        const to = toRaw.toUpperCase();

        if (!LOCAL_RATES[from] || !LOCAL_RATES[to]) {
          return sendJson(res, 404, {
            result: "error",
            error: `Непідтримуваний код валюти: ${!LOCAL_RATES[from] ? fromRaw : toRaw}`,
            supported: Object.keys(LOCAL_RATES),
          });
        }

        // Повна валідація amount (Пункт 3)
        if (amountParam !== null && amountParam.trim() === "") {
          return sendJson(res, 400, {
            result: "error",
            error: "Параметр amount не може бути порожнім",
          });
        }

        const amount = amountParam !== null ? Number(amountParam) : 1;

        if (!Number.isFinite(amount)) {
          return sendJson(res, 400, {
            result: "error",
            error:
              "Параметр amount має бути скінченним числом (значення NaN, Infinity та 1e999 заборонені)",
          });
        }

        if (amount <= 0) {
          return sendJson(res, 400, {
            result: "error",
            error: "Параметр amount має бути строго більшим за 0",
          });
        }

        if (amount > MAX_AMOUNT) {
          return sendJson(res, 400, {
            result: "error",
            error: `Параметр amount перевищує максимально допустиме значення (${MAX_AMOUNT})`,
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

      return sendJson(res, 200, {
        result: "success",
        provider: "Local Node.js Server",
        base_code: "USD",
        time_last_update_utc: new Date().toUTCString(),
        rates: LOCAL_RATES,
      });
    }

    // 2. Будь-який невідомий /api/* -> 404 JSON
    if (pathname.startsWith("/api/")) {
      return sendJson(res, 404, {
        result: "error",
        error: `Ендпоінт ${pathname} не знайдено`,
      });
    }

    // 3. Роздача статики виключно з теки public/
    if (req.method !== "GET" && req.method !== "HEAD") {
      return sendJson(res, 405, {
        result: "error",
        error: "Метод не підтримується",
      });
    }

    serveStaticFile(res, pathname);
  });
}

if (require.main === module) {
  const server = createAppServer();
  server.listen(PORT, () => {
    console.log(`Сервер запущено на http://localhost:${PORT}`);
    console.log(`Статика роздається лише з: ${PUBLIC_DIR}`);
  });
}

module.exports = { createAppServer, MAX_AMOUNT, SECURITY_HEADERS };

// Автоматична перевірка безпеки та валідації сервера (extra-1, Пункт 5)
// Запуск: node test-security.js або npm test

const assert = require("assert");
const { createAppServer } = require("./server");

const TEST_PORT = 3456;
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;

function assertSecurityHeaders(res, label) {
  assert.strictEqual(
    res.headers.get("x-content-type-options"),
    "nosniff",
    `[${label}] Відсутній або некоректний X-Content-Type-Options`,
  );
  assert.ok(
    res.headers.get("content-security-policy"),
    `[${label}] Відсутній заголовок Content-Security-Policy`,
  );
  assert.strictEqual(
    res.headers.get("referrer-policy"),
    "no-referrer",
    `[${label}] Відсутній або некоректний Referrer-Policy`,
  );
}

async function runTests() {
  const server = createAppServer();

  await new Promise((resolve) => server.listen(TEST_PORT, resolve));
  console.log(`Тестовий сервер запущено на ${BASE_URL}\n`);

  try {
    // 1. Головна сторінка + заголовки безпеки
    const homeRes = await fetch(`${BASE_URL}/`);
    assert.strictEqual(
      homeRes.status,
      200,
      "Головна сторінка має повертати 200",
    );
    assertSecurityHeaders(homeRes, "GET /");
    console.log(
      "PASS: GET / -> 200 OK + заголовки безпеки (nosniff, CSP, Referrer-Policy)",
    );

    // 2. Відмова на службові файли (/server.js, /package.json)
    for (const forbidden of ["/server.js", "/package.json", "/../server.js"]) {
      const res = await fetch(`${BASE_URL}${forbidden}`);
      assert.ok(
        res.status === 403 || res.status === 404,
        `Службовий файл ${forbidden} має бути недоступний (очікувалося 403/404, отримано ${res.status})`,
      );
      assertSecurityHeaders(res, `GET ${forbidden}`);
      console.log(
        `PASS: GET ${forbidden} -> ${res.status} (відмова у доступі)`,
      );
    }

    // 3. Некоректний шлях /% -> 400 з JSON
    const badPathRes = await fetch(`${BASE_URL}/%`);
    assert.strictEqual(badPathRes.status, 400, "Запит /% має повертати 400");
    assertSecurityHeaders(badPathRes, "GET /%");
    const badPathJson = await badPathRes.json();
    assert.strictEqual(badPathJson.result, "error");
    console.log("PASS: GET /% -> 400 JSON");

    // 4. Коректний /api/rates?from=USD&to=UAH&amount=100 -> 200 JSON
    const okApiRes = await fetch(
      `${BASE_URL}/api/rates?from=USD&to=UAH&amount=100`,
    );
    assert.strictEqual(okApiRes.status, 200);
    assertSecurityHeaders(okApiRes, "GET /api/rates (valid)");
    const okApiJson = await okApiRes.json();
    assert.strictEqual(okApiJson.converted, 4165);
    console.log(
      "PASS: GET /api/rates?from=USD&to=UAH&amount=100 -> 200 JSON (4165)",
    );

    // 5. Некоректні суми (1e999, -5, 5000000000, abc) -> 400 JSON
    for (const badAmount of ["1e999", "-5", "5000000000", "abc"]) {
      const res = await fetch(
        `${BASE_URL}/api/rates?from=USD&to=UAH&amount=${badAmount}`,
      );
      assert.strictEqual(
        res.status,
        400,
        `amount=${badAmount} має повертати 400`,
      );
      assertSecurityHeaders(res, `amount=${badAmount}`);
      const json = await res.json();
      assert.strictEqual(json.result, "error");
      console.log(
        `PASS: GET /api/rates?amount=${badAmount} -> 400 JSON (${json.error})`,
      );
    }

    console.log("\nУсі автоматичні перевірки успішно пройдено!");
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

runTests().catch((err) => {
  console.error("\nFAIL:", err.message);
  process.exit(1);
});

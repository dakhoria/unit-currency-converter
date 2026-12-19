// Додаткове завдання (extra-1):
// - AbortController із таймаутом (5000 мс), скасуванням попереднього запиту та захистом від race condition
// - Розрізнені повідомлення про таймаут, помилку сервера та відсутність мережі
// - Кеш останніх успішних курсів у IndexedDB (rates_cache) з терміном актуальності (TTL = 60 с)
//   та індикатором «актуальні / застарілі / відсутні»

const API_URL = "/api/rates";
const TARGET_CURRENCIES = ["EUR", "GBP", "PLN", "JPY", "UAH"];

const LS_HISTORY_KEY = "converter_history";
const LS_MIGRATED_KEY = "converter_migrated";
const DB_NAME = "ConverterDB";
const DB_VERSION = 2; // Підвищено версію для додавання objectStore rates_cache
const STORE_NAME = "history";
const RATES_CACHE_STORE = "rates_cache";
const RATES_CACHE_KEY = "latest";
const RATES_CACHE_TTL_MS = 60 * 1000; // 60 секунд актуальності кешу
const FETCH_TIMEOUT_MS = 5000;
const MAX_HISTORY_ITEMS = 10;

function escapeHtml(str) {
  const map = {
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  };
  return String(str).replace(/[&<>"']/g, (ch) => map[ch]);
}

// ---------- Клієнтський роутер SPA (hash-based) ----------

const routes = [
  { path: "/", view: "home" },
  { path: "/history", view: "history" },
  { path: "/history/:id", view: "history-detail" },
];

function matchRoute(path) {
  const cleanPath = (path || "/").split("?")[0];
  const pathParts = cleanPath.split("/").filter(Boolean);

  for (const route of routes) {
    const routeParts = route.path.split("/").filter(Boolean);
    if (routeParts.length !== pathParts.length) continue;

    const params = {};
    const isMatch = routeParts.every((part, i) => {
      if (part.startsWith(":")) {
        params[part.slice(1)] = decodeURIComponent(pathParts[i]);
        return true;
      }
      return part === pathParts[i];
    });

    if (isMatch) {
      return { view: route.view, params };
    }
  }
  return null;
}

function getCurrentHashPath() {
  const raw = window.location.hash.slice(1);
  return raw ? (raw.startsWith("/") ? raw : `/${raw}`) : "/";
}

function navigate(path) {
  const normalized = path.startsWith("/") ? path : `/${path}`;
  if (window.location.hash === `#${normalized}`) {
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  } else {
    window.location.hash = `#${normalized}`;
  }
}

document.addEventListener("click", (event) => {
  const link = event.target.closest("a[data-link]");
  if (!link) return;
  event.preventDefault();
  const href = link.getAttribute("href") || "/";
  const targetPath = href.startsWith("#") ? href.slice(1) : href;
  navigate(targetPath);
});

// ---------- localStorage ----------

function saveToLocalStorage(items) {
  try {
    localStorage.setItem(LS_HISTORY_KEY, JSON.stringify(items));
  } catch (error) {
    console.error("Помилка запису в localStorage:", error);
  }
}

function loadFromLocalStorage() {
  try {
    const raw = localStorage.getItem(LS_HISTORY_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    console.error("Пошкоджені дані в localStorage:", error);
    return [];
  }
}

// ---------- IndexedDB (history + rates_cache) ----------

function openDB() {
  return new Promise((resolve, reject) => {
    if (!("indexedDB" in window)) {
      reject(new Error("IndexedDB не підтримується браузером"));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, {
          keyPath: "id",
          autoIncrement: true,
        });
      }
      if (!db.objectStoreNames.contains(RATES_CACHE_STORE)) {
        db.createObjectStore(RATES_CACHE_STORE, { keyPath: "key" });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function addItem(record) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    const request = tx.objectStore(STORE_NAME).put(record);
    tx.oncomplete = () => resolve(request.result);
    tx.onerror = () => reject(tx.error);
  });
}

async function getAllItems() {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readonly");
    const request = tx.objectStore(STORE_NAME).getAll();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function deleteItem(id) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function saveRatesCache(rates, meta) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(RATES_CACHE_STORE, "readwrite");
    tx.objectStore(RATES_CACHE_STORE).put({
      key: RATES_CACHE_KEY,
      rates,
      meta,
      savedAt: Date.now(),
    });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function loadRatesCache() {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(RATES_CACHE_STORE, "readonly");
    const request = tx.objectStore(RATES_CACHE_STORE).get(RATES_CACHE_KEY);
    request.onsuccess = () => resolve(request.result || null);
    request.onerror = () => reject(request.error);
  });
}

async function migrateFromLocalStorage() {
  if (localStorage.getItem(LS_MIGRATED_KEY) === "true") {
    return;
  }

  const existingInDb = await getAllItems();
  const localItems = loadFromLocalStorage();

  if (existingInDb.length === 0 && localItems.length > 0) {
    for (const item of localItems) {
      await addItem({
        from: item.from,
        to: item.to,
        amount: Number(item.amount),
        result: Number(item.result),
        timestamp: item.timestamp || Date.now(),
      });
    }
  }

  localStorage.setItem(LS_MIGRATED_KEY, "true");
}

function getLatestTen(items) {
  return [...items]
    .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0))
    .slice(0, MAX_HISTORY_ITEMS);
}

// ---------- Canvas API ----------

function drawHistoryChartFrame(canvas, items, progress) {
  const ctx = canvas.getContext("2d");
  const width = canvas.width;
  const height = canvas.height;

  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = "#f8fafc";
  ctx.fillRect(0, 0, width, height);

  if (!items || items.length === 0) {
    ctx.fillStyle = "#475569";
    ctx.font = "14px Inter, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(
      "Додайте конвертації в історію для побудови графіка",
      width / 2,
      height / 2,
    );
    return;
  }

  const safeProgress = Math.max(0, Math.min(1, Number(progress) || 0));
  const series = [...items].reverse();
  const values = series.map((item) => Math.max(Number(item.result) || 0, 0.01));
  const logValues = values.map((v) => Math.log10(v));
  const minLog = Math.min(...logValues);
  const maxLog = Math.max(...logValues);
  const logRange = maxLog - minLog || 1;

  const minVal = Math.min(...series.map((item) => Number(item.result) || 0));
  const maxVal = Math.max(...series.map((item) => Number(item.result) || 0));

  const padLeft = 72;
  const padRight = 32;
  const padTop = 34;
  const padBottom = 34;
  const chartW = width - padLeft - padRight;
  const chartH = height - padTop - padBottom;

  ctx.strokeStyle = "#cbd5e1";
  ctx.lineWidth = 1;
  for (let i = 0; i <= 3; i++) {
    const y = padTop + (chartH / 3) * i;
    ctx.beginPath();
    ctx.moveTo(padLeft, y);
    ctx.lineTo(width - padRight, y);
    ctx.stroke();
  }

  ctx.fillStyle = "#475569";
  ctx.font = "11px Inter, sans-serif";
  ctx.textAlign = "right";
  ctx.fillText(maxVal.toFixed(1), padLeft - 8, padTop + 4);
  ctx.fillText(minVal.toFixed(1), padLeft - 8, padTop + chartH + 4);

  const points = series.map((item, idx) => {
    const x =
      series.length === 1
        ? padLeft + chartW / 2
        : padLeft + (idx / (series.length - 1)) * chartW;
    const norm = (logValues[idx] - minLog) / logRange;
    const y = padTop + chartH - norm * chartH;
    return { x, y, label: `${Number(item.result).toFixed(1)} ${item.to}` };
  });

  if (points.length > 1) {
    const totalSegments = points.length - 1;
    const scaled = safeProgress * totalSegments;
    const fullSegments = Math.min(Math.floor(scaled), totalSegments);
    const partial = scaled - fullSegments;

    ctx.strokeStyle = "#0f766e";
    ctx.lineWidth = 3;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);

    for (let i = 1; i <= fullSegments && i < points.length; i++) {
      ctx.lineTo(points[i].x, points[i].y);
    }

    if (fullSegments < totalSegments) {
      const p0 = points[fullSegments];
      const p1 = points[fullSegments + 1];
      ctx.lineTo(
        p0.x + (p1.x - p0.x) * partial,
        p0.y + (p1.y - p0.y) * partial,
      );
    }
    ctx.stroke();
  }

  const visibleCount = Math.min(
    points.length,
    Math.max(1, Math.ceil(safeProgress * points.length)),
  );
  for (let i = 0; i < visibleCount; i++) {
    const pt = points[i];
    if (!pt) continue;

    ctx.fillStyle = "#1e3a5f";
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, 5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#1e293b";
    ctx.font = "11px Inter, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(pt.label, pt.x, pt.y - 11);
  }
}

// ---------- Компоненти Vue 3 ----------

const ConverterForm = {
  props: {
    rates: { type: Object, required: true },
  },
  emits: ["save"],
  data() {
    return {
      amount: 100,
      fromUnit: "USD",
      toUnit: "UAH",
      currencies: [
        { code: "USD", label: "USD — Долар США" },
        { code: "EUR", label: "EUR — Євро" },
        { code: "GBP", label: "GBP — Фунт стерлінгів" },
        { code: "PLN", label: "PLN — Польський злотий" },
        { code: "JPY", label: "JPY — Японська єна" },
        { code: "UAH", label: "UAH — Українська гривня" },
      ],
    };
  },
  computed: {
    hasRates() {
      return Object.keys(this.rates).length > 0;
    },
    result() {
      const val = Number(this.amount);
      if (!this.hasRates || !Number.isFinite(val) || val <= 0) return null;
      const fromRate = this.rates[this.fromUnit];
      const toRate = this.rates[this.toUnit];
      if (!fromRate || !toRate) return null;
      return (val / fromRate) * toRate;
    },
    formattedResult() {
      if (!this.hasRates) return "Курси відсутні — натисніть «Оновити курси»";
      if (this.result === null) return "Введіть додатну суму";
      return `${Number(this.amount).toFixed(2)} ${this.fromUnit} = ${this.result.toFixed(2)} ${this.toUnit}`;
    },
  },
  methods: {
    swapUnits() {
      const temp = this.fromUnit;
      this.fromUnit = this.toUnit;
      this.toUnit = temp;
    },
    saveToHistory() {
      if (this.result === null) return;
      this.$emit("save", {
        from: this.fromUnit,
        to: this.toUnit,
        amount: Number(this.amount),
        result: Number(this.result.toFixed(2)),
        timestamp: Date.now(),
      });
    },
  },
  template: `
        <section id="conversion-form" class="section">
            <h2>Форма конвертації (Vue 3)</h2>
            <form class="form" @submit.prevent="saveToHistory">
                <div class="form-field">
                    <label for="input-value">Значення для перерахунку:</label>
                    <input type="number" id="input-value" v-model.number="amount" min="0.01" step="0.01" required>
                </div>
                <div class="units-row">
                    <div class="form-field">
                        <label for="unit-from">Вихідна валюта:</label>
                        <select id="unit-from" v-model="fromUnit">
                            <option v-for="c in currencies" :key="c.code" :value="c.code">{{ c.label }}</option>
                        </select>
                    </div>
                    <button type="button" class="btn-swap" @click="swapUnits" title="Поміняти місцями">⇄</button>
                    <div class="form-field">
                        <label for="unit-to">Цільова валюта:</label>
                        <select id="unit-to" v-model="toUnit">
                            <option v-for="c in currencies" :key="c.code" :value="c.code">{{ c.label }}</option>
                        </select>
                    </div>
                </div>
                <div class="live-result-box">
                    <span class="live-result-label">Автоматичний результат:</span>
                    <strong class="result-value">{{ formattedResult }}</strong>
                </div>
                <button type="submit" class="btn" :disabled="result === null">Зберегти в історію</button>
            </form>
        </section>
    `,
};

const RatesList = {
  props: {
    items: { type: Array, required: true },
    meta: { type: String, default: "" },
    status: { type: String, default: "" },
    isError: { type: Boolean, default: false },
    isLoading: { type: Boolean, default: false },
    freshness: { type: String, default: "missing" }, // 'fresh' | 'stale' | 'missing'
  },
  emits: ["refresh"],
  computed: {
    freshnessLabel() {
      if (this.freshness === "fresh") return "Стан курсів: актуальні";
      if (this.freshness === "stale")
        return "Стан курсів: застарілі (з кешу IndexedDB)";
      return "Стан курсів: відсутні";
    },
  },
  template: `
        <section id="rates-section" class="section">
            <div class="section-header">
                <h2>Актуальні курси валют (Node.js API)</h2>
                <button type="button" class="btn-secondary" @click="$emit('refresh')">
                    {{ isLoading ? 'Оновлення...' : 'Оновити курси' }}
                </button>
            </div>
            <p :class="['rates-status', freshness === 'fresh' ? 'is-loading' : 'is-error']">{{ freshnessLabel }}</p>
            <p v-if="meta" class="rates-meta">{{ meta }}</p>
            <p v-if="status" :class="['rates-status', isError ? 'is-error' : 'is-loading']">{{ status }}</p>
            <ul v-if="items.length > 0" id="rates-list" class="rates-list">
                <li v-for="item in items" :key="item.code"
                    :class="['rate-item', { 'big-rate': item.rate > 10 }]"
                    :data-rate="item.rate">
                    {{ item.code }}: {{ item.rate }}
                </li>
            </ul>
            <p v-else class="rates-meta">Дані про курси відсутні.</p>
            <p class="rates-count">Усього валют: {{ items.length }}</p>
        </section>
    `,
};

Vue.createApp({
  components: { ConverterForm, RatesList },
  data() {
    return {
      currentPath: "/",
      currentView: "home",
      routeParams: {},
      rates: {},
      ratesSavedAt: null,
      nowTick: Date.now(),
      meta: "",
      status: "",
      isError: false,
      isLoading: false,
      history: [],
      storageError: "",
      useFallbackStorage: false,
      chartFrameId: null,
      serverCheckCode: "UAH",
      serverCheckMessage: "",
      serverCheckIsError: false,
      ratesAbortController: null,
      latestRatesRequestId: 0,
      freshnessTimerId: null,
    };
  },
  computed: {
    ratesArray() {
      return Object.entries(this.rates).map(([code, rate]) => ({ code, rate }));
    },
    ratesFreshness() {
      if (Object.keys(this.rates).length === 0 || !this.ratesSavedAt) {
        return "missing";
      }
      return this.nowTick - this.ratesSavedAt <= RATES_CACHE_TTL_MS
        ? "fresh"
        : "stale";
    },
    selectedRecord() {
      const targetId = String(this.routeParams.id || "");
      return this.history.find((item) => String(item.id) === targetId) || null;
    },
  },
  watch: {
    history: {
      deep: true,
      handler() {
        if (this.currentView === "history") {
          this.$nextTick(() => this.replayChartAnimation());
        }
      },
    },
    currentView(newView) {
      if (newView === "history") {
        this.$nextTick(() => this.replayChartAnimation());
      } else {
        this.stopChartAnimation();
      }
    },
  },
  methods: {
    syncRoute() {
      const path = getCurrentHashPath();
      this.currentPath = path;
      const matched = matchRoute(path);
      if (matched) {
        this.currentView = matched.view;
        this.routeParams = matched.params;
      } else {
        this.currentView = "not-found";
        this.routeParams = {};
      }
    },
    async checkCurrencyOnServer() {
      try {
        const query = encodeURIComponent(this.serverCheckCode.trim());
        const response = await fetch(
          `/api/rates?from=USD&to=${query}&amount=100`,
        );
        const data = await response.json();

        if (!response.ok) {
          this.serverCheckIsError = true;
          this.serverCheckMessage = data.error || "Помилка сервера";
          return;
        }

        this.serverCheckIsError = false;
        this.serverCheckMessage = `Сервер: ${data.amount} ${data.from} = ${data.converted} ${data.to} (курс ${data.rate})`;
      } catch {
        this.serverCheckIsError = true;
        this.serverCheckMessage =
          "Не вдалося звернутися до локального сервера.";
      }
    },
    formatTimestamp(ts) {
      return new Date(ts).toLocaleString("uk-UA", {
        day: "2-digit",
        month: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      });
    },
    stopChartAnimation() {
      if (this.chartFrameId !== null) {
        cancelAnimationFrame(this.chartFrameId);
        this.chartFrameId = null;
      }
    },
    replayChartAnimation() {
      const canvas = document.getElementById("history-chart");
      if (!canvas) return;

      this.stopChartAnimation();

      if (this.history.length === 0) {
        drawHistoryChartFrame(canvas, [], 1);
        return;
      }

      const duration = 350;
      const startTime = performance.now();

      const step = (now) => {
        const progress = Math.max(0, Math.min((now - startTime) / duration, 1));
        drawHistoryChartFrame(canvas, this.history, progress);

        if (progress < 1) {
          this.chartFrameId = requestAnimationFrame(step);
        } else {
          this.chartFrameId = null;
        }
      };

      this.chartFrameId = requestAnimationFrame(step);
    },
    async initHistoryStorage() {
      try {
        await migrateFromLocalStorage();
        await this.loadHistoryFromDB();
      } catch (error) {
        this.useFallbackStorage = true;
        this.storageError =
          "Локальна база IndexedDB недоступна. Використано резервне збереження в localStorage.";
        this.history = getLatestTen(loadFromLocalStorage());
        console.error("Помилка відкриття IndexedDB:", error);
      }
    },
    async loadHistoryFromDB() {
      const allRecords = await getAllItems();
      this.history = getLatestTen(allRecords);
      saveToLocalStorage(this.history);
    },
    async addHistoryItem(entry) {
      if (this.useFallbackStorage) {
        const updated = getLatestTen([
          { id: Date.now(), ...entry },
          ...this.history,
        ]);
        this.history = updated;
        saveToLocalStorage(updated);
        navigate("/history");
        return;
      }
      try {
        await addItem(entry);
        await this.loadHistoryFromDB();
        navigate("/history");
      } catch (error) {
        this.storageError = "Не вдалося зберегти запис у IndexedDB.";
        console.error("Помилка запису в IndexedDB:", error);
      }
    },
    async removeHistoryItem(id) {
      if (this.useFallbackStorage) {
        this.history = this.history.filter((item) => item.id !== id);
        saveToLocalStorage(this.history);
        return;
      }
      try {
        await deleteItem(id);
        await this.loadHistoryFromDB();
      } catch (error) {
        this.storageError = "Не вдалося видалити запис із IndexedDB.";
        console.error("Помилка видалення з IndexedDB:", error);
      }
    },
    async restoreRatesFromCache() {
      try {
        const cached = await loadRatesCache();
        if (cached && cached.rates && Object.keys(cached.rates).length > 0) {
          this.rates = cached.rates;
          this.ratesSavedAt = cached.savedAt;
          this.meta = cached.meta || "Відновлено з кешу IndexedDB";
          this.nowTick = Date.now();
        }
      } catch (error) {
        console.error("Не вдалося прочитати кеш курсів із IndexedDB:", error);
      }
    },
    async loadRates() {
      // Скасування попереднього активного запиту при швидких повторних діях
      if (this.ratesAbortController) {
        this.ratesAbortController.abort("superseded");
      }

      const controller = new AbortController();
      this.ratesAbortController = controller;
      const requestId = ++this.latestRatesRequestId;
      let didTimeout = false;

      const timeoutId = setTimeout(() => {
        didTimeout = true;
        controller.abort("timeout");
      }, FETCH_TIMEOUT_MS);

      this.isLoading = true;
      this.isError = false;
      this.status = "Завантаження курсів із локального сервера...";

      try {
        const response = await fetch(API_URL, {
          cache: "no-store",
          signal: controller.signal,
        });

        if (!response.ok) {
          const httpErr = new Error(`HTTP ${response.status}`);
          httpErr.isServerError = true;
          httpErr.statusCode = response.status;
          throw httpErr;
        }

        const data = await response.json();

        // Захист від race condition: ігноруємо відповідь, якщо вже є новіший запит
        if (requestId !== this.latestRatesRequestId) return;

        const base = data.base_code || "USD";
        const nextRates = { [base]: 1 };
        for (const code of TARGET_CURRENCIES) {
          if (typeof data.rates?.[code] === "number") {
            nextRates[code] = Number(data.rates[code].toFixed(4));
          }
        }

        this.rates = nextRates;
        this.ratesSavedAt = Date.now();
        this.nowTick = this.ratesSavedAt;
        const dateLabel = data.time_last_update_utc
          ? data.time_last_update_utc.slice(0, 16)
          : "локальні";
        this.meta = `Джерело: ${data.provider || "localhost"} · База: ${base} · ${dateLabel}`;
        this.status = "";

        await saveRatesCache(nextRates, this.meta).catch(() => {});
      } catch (error) {
        // Якщо запит скасовано новішим кліком — просто тихо виходимо
        if (
          requestId !== this.latestRatesRequestId ||
          controller.signal.reason === "superseded"
        ) {
          return;
        }

        this.isError = true;
        if (didTimeout || controller.signal.reason === "timeout") {
          this.status = `Таймаут запиту (${FETCH_TIMEOUT_MS / 1000} с): сервер не відповів вчасно.`;
        } else if (error.isServerError) {
          this.status = `Помилка сервера (HTTP ${error.statusCode}): не вдалося отримати курси.`;
        } else {
          this.status =
            "Відсутнє з'єднання з мережею або локальний сервер недоступний.";
        }
      } finally {
        clearTimeout(timeoutId);
        if (requestId === this.latestRatesRequestId) {
          this.isLoading = false;
          this.ratesAbortController = null;
        }
      }
    },
  },
  async mounted() {
    this.syncRoute();
    window.addEventListener("hashchange", this.syncRoute);
    this.freshnessTimerId = setInterval(() => {
      this.nowTick = Date.now();
    }, 5000);
    await this.initHistoryStorage();
    await this.restoreRatesFromCache();
    this.loadRates();
  },
  beforeUnmount() {
    window.removeEventListener("hashchange", this.syncRoute);
    if (this.ratesAbortController) {
      this.ratesAbortController.abort("unmount");
    }
    if (this.freshnessTimerId) {
      clearInterval(this.freshnessTimerId);
    }
    this.stopChartAnimation();
  },
}).mount("#app");

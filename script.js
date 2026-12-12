// Практикум 11: збереження історії конвертацій у localStorage та IndexedDB (варіант 6)
// Схема IndexedDB: база "ConverterDB" (v1), object store "history" (keyPath: "id", autoIncrement: true)

const API_URL = "https://open.er-api.com/v6/latest/USD";
const TARGET_CURRENCIES = ["EUR", "GBP", "PLN", "JPY"];

const LS_HISTORY_KEY = "converter_history";
const LS_MIGRATED_KEY = "converter_migrated";
const DB_NAME = "ConverterDB";
const DB_VERSION = 1;
const STORE_NAME = "history";
const MAX_HISTORY_ITEMS = 10;

const FALLBACK_RATES = {
  USD: 1,
  EUR: 0.92,
  GBP: 0.79,
  PLN: 4.05,
  JPY: 152.0,
};

// ---------- Робота з localStorage (JSON.stringify / JSON.parse + try/catch) ----------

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

// ---------- Робота з IndexedDB (Promise-обгортка та CRUD-операції) ----------

// Відкриває базу ConverterDB і створює object store "history" при першому запуску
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
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

// Додає або оновлює запис конвертації в IndexedDB через транзакцію readwrite
async function addItem(record) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    const request = tx.objectStore(STORE_NAME).put(record);
    tx.oncomplete = () => resolve(request.result);
    tx.onerror = () => reject(tx.error);
  });
}

// Зчитує всі записи історії конвертацій з IndexedDB через транзакцію readonly
async function getAllItems() {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readonly");
    const request = tx.objectStore(STORE_NAME).getAll();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

// Видаляє запис за id з IndexedDB через транзакцію readwrite
async function deleteItem(id) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

// Одноразова міграція наявних даних із localStorage в IndexedDB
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

// Повертає останні 10 записів, відсортованих за timestamp (від найновішого)
function getLatestTen(items) {
  return [...items]
    .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0))
    .slice(0, MAX_HISTORY_ITEMS);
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
      toUnit: "EUR",
      currencies: [
        { code: "USD", label: "USD — Долар США" },
        { code: "EUR", label: "EUR — Євро" },
        { code: "GBP", label: "GBP — Фунт стерлінгів" },
        { code: "PLN", label: "PLN — Польський злотий" },
        { code: "JPY", label: "JPY — Японська єна" },
      ],
    };
  },
  computed: {
    result() {
      const val = Number(this.amount);
      if (!val || val <= 0) return null;
      const fromRate = this.rates[this.fromUnit] ?? 1;
      const toRate = this.rates[this.toUnit] ?? 1;
      return (val / fromRate) * toRate;
    },
    formattedResult() {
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
  },
  emits: ["refresh"],
  template: `
        <section id="rates-section" class="section">
            <div class="section-header">
                <h2>Актуальні курси валют</h2>
                <button type="button" class="btn-secondary" :disabled="isLoading" @click="$emit('refresh')">
                    {{ isLoading ? 'Завантаження...' : 'Оновити курси' }}
                </button>
            </div>
            <p v-if="meta" class="rates-meta">{{ meta }}</p>
            <p v-if="status" :class="['rates-status', isError ? 'is-error' : 'is-loading']">{{ status }}</p>
            <ul id="rates-list" class="rates-list">
                <li v-for="item in items" :key="item.code"
                    :class="['rate-item', { 'big-rate': item.rate > 10 }]"
                    :data-rate="item.rate">
                    {{ item.code }}: {{ item.rate }}
                </li>
            </ul>
            <p class="rates-count">Усього валют: {{ items.length }}</p>
        </section>
    `,
};

Vue.createApp({
  components: { ConverterForm, RatesList },
  data() {
    return {
      rates: { ...FALLBACK_RATES },
      meta: "",
      status: "",
      isError: false,
      isLoading: false,
      history: [],
      storageError: "",
      useFallbackStorage: false,
    };
  },
  computed: {
    ratesArray() {
      return Object.entries(this.rates).map(([code, rate]) => ({ code, rate }));
    },
  },
  methods: {
    formatTimestamp(ts) {
      return new Date(ts).toLocaleString("uk-UA", {
        day: "2-digit",
        month: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      });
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
        return;
      }
      try {
        await addItem(entry);
        await this.loadHistoryFromDB();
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
    async loadRates() {
      this.isLoading = true;
      this.isError = false;
      this.status = "Завантаження курсів...";

      try {
        const response = await fetch(API_URL, { cache: "no-store" });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = await response.json();

        const base = data.base_code || "USD";
        const nextRates = { [base]: 1 };
        for (const code of TARGET_CURRENCIES) {
          if (typeof data.rates?.[code] === "number") {
            nextRates[code] = Number(data.rates[code].toFixed(4));
          }
        }
        this.rates = nextRates;
        const dateLabel = data.time_last_update_utc
          ? data.time_last_update_utc.slice(0, 16)
          : "актуальні";
        this.meta = `Базова валюта: ${base} · Оновлено: ${dateLabel}`;
        this.status = "";
      } catch (error) {
        this.rates = { ...FALLBACK_RATES };
        this.meta = "Базова валюта: USD · Резервні курси";
        this.isError = true;
        this.status =
          "Не вдалося завантажити курси валют. Перевірте підключення до інтернету.";
        console.error("Помилка завантаження курсів:", error);
      } finally {
        this.isLoading = false;
      }
    },
  },
  mounted() {
    this.initHistoryStorage();
    this.loadRates();
  },
}).mount("#app");

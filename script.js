// Обрано Vue 3 (CDN), оскільки він забезпечує лаконічну реактивність (data, computed, v-for)
// без потреби в Node.js, збірнику або повільній трансляції JSX через Babel у браузері.
// Ручний DOM-рендер із ПР №7 (renderRates / createElement / innerHTML) замінено компонентами Vue.

const API_URL = "https://open.er-api.com/v6/latest/USD";
const TARGET_CURRENCIES = ["EUR", "GBP", "PLN", "JPY"];

const FALLBACK_RATES = {
  USD: 1,
  EUR: 0.92,
  GBP: 0.79,
  PLN: 4.05,
  JPY: 152.0,
};

// Компонент форми конвертера (варіант 6): власний реактивний стан і computed-результат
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
    // Похідне значення: перераховується автоматично при зміні amount, fromUnit або toUnit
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
        id: Date.now(),
        amount: Number(this.amount),
        from: this.fromUnit,
        to: this.toUnit,
        result: this.result,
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

// Компонент списку курсів: отримує масив через props, рендерить v-for із :key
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

// Кореневий застосунок Vue 3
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
    };
  },
  computed: {
    ratesArray() {
      return Object.entries(this.rates).map(([code, rate]) => ({ code, rate }));
    },
  },
  methods: {
    addHistoryItem(entry) {
      this.history.unshift(entry);
    },
    removeHistoryItem(id) {
      this.history = this.history.filter((item) => item.id !== id);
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
    this.loadRates();
  },
}).mount("#app");

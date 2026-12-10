console.log("script.js підключено");

// Публічний ExchangeRate-API (без ключа, підтримує CORS для браузера)
const API_URL = "https://open.er-api.com/v6/latest/USD";
const TARGET_CURRENCIES = ["EUR", "GBP", "PLN", "JPY"];

const FALLBACK_RATES = {
  USD: 1,
  EUR: 0.92,
  GBP: 0.79,
  PLN: 4.05,
  JPY: 152.0,
};

let rates = { ...FALLBACK_RATES };
const BIG_RATE_THRESHOLD = 10;

// Стрілкова функція: конвертує суму amount за заданим курсом rate
const convert = (amount, rate) => amount * rate;

// Перераховує суму з вихідної валюти у цільову через базову валюту USD
function convertCurrency(amount, fromCurrency, toCurrency) {
  const fromRate = rates[fromCurrency] ?? 1;
  const toRate = rates[toCurrency] ?? 1;
  const amountInUsd = amount / fromRate;
  return convert(amountInUsd, toRate);
}

// Вибір елементів DOM
const converterForm = document.querySelector("#converter-form");
const amountInput = document.querySelector("#input-value");
const fromSelect = document.querySelector("#unit-from");
const toSelect = document.querySelector("#unit-to");
const swapBtn = document.querySelector(".btn-swap");
const resultValue = document.querySelector("#result-value");
const ratesList = document.querySelector("#rates-list");
const ratesCount = document.querySelector("#rates-count");
const ratesMeta = document.querySelector("#rates-meta");
const ratesStatus = document.querySelector("#rates-status");
const refreshRatesBtn = document.querySelector("#refresh-rates-btn");
const historyList = document.querySelector("#history-list");
const historyCount = document.querySelector("#history-count");

const conversionHistory = [];

// Керує станом завантаження (текст + блокування кнопки «Оновити курси»)
function setLoadingState(isLoading) {
  refreshRatesBtn.disabled = isLoading;
  if (isLoading) {
    ratesStatus.textContent = "Завантаження курсів...";
    ratesStatus.className = "rates-status is-loading";
  }
}

// Виводить повідомлення про помилку користувачу
function showError(message) {
  ratesStatus.textContent = message;
  ratesStatus.className = "rates-status is-error";
}

// Очищує повідомлення статусу після успішного завантаження
function clearStatus() {
  ratesStatus.textContent = "";
  ratesStatus.className = "rates-status";
}

// Динамічно рендерить список курсів валют у DOM і оновлює лічильник (ПР №7)
function renderRates(currencyRates) {
  ratesList.innerHTML = "";
  const entries = Object.entries(currencyRates);

  for (const [currency, rate] of entries) {
    const li = document.createElement("li");
    li.classList.add("rate-item");
    li.textContent = `${currency}: ${rate}`;
    li.dataset.rate = rate;

    if (rate > BIG_RATE_THRESHOLD) {
      li.classList.add("big-rate");
    }

    ratesList.append(li);
  }

  ratesCount.textContent = `Усього валют: ${entries.length}`;
}

// Динамічно рендерить список історії конвертацій (ПР №8)
function renderHistory(items) {
  historyList.innerHTML = "";

  for (const item of items) {
    const li = document.createElement("li");
    li.classList.add("rate-item");
    li.dataset.amount = item.amount;
    li.textContent = `${item.amount.toFixed(2)} ${item.from} = ${item.result.toFixed(2)} ${item.to}`;
    historyList.append(li);
  }

  historyCount.textContent = `Записів в історії: ${items.length}`;
}

// Миттєво оновлює блок результату на основі поточних значень полів
function updateLiveResult() {
  const amount = Number(amountInput.value);
  if (!amountInput.value || Number.isNaN(amount) || amount <= 0) {
    return;
  }

  const from = fromSelect.value;
  const to = toSelect.value;
  const converted = convertCurrency(amount, from, to);
  resultValue.textContent = `${amount.toFixed(2)} ${from} = ${converted.toFixed(2)} ${to}`;
}

// Асинхронно завантажує актуальні курси через Fetch API (https://open.er-api.com)
async function loadRates() {
  setLoadingState(true);

  try {
    const response = await fetch(API_URL, { cache: "no-store" });

    if (response.status === 422 || response.status === 404) {
      throw new Error("INVALID_CURRENCY");
    }

    if (!response.ok) {
      throw new Error(`HTTP error: ${response.status}`);
    }

    const data = await response.json();
    console.log("Отримано дані API:", data);

    if (data.result && data.result !== "success") {
      throw new Error("INVALID_CURRENCY");
    }

    const base = data.base_code || "USD";
    const filteredRates = { [base]: 1 };

    for (const code of TARGET_CURRENCIES) {
      if (typeof data.rates?.[code] === "number") {
        filteredRates[code] = Number(data.rates[code].toFixed(4));
      }
    }

    rates = filteredRates;
    const dateLabel = data.time_last_update_utc
      ? data.time_last_update_utc.slice(0, 16)
      : "актуальні";
    ratesMeta.textContent = `Базова валюта: ${base} · Оновлено: ${dateLabel}`;

    renderRates(rates);
    updateLiveResult();
    clearStatus();
  } catch (error) {
    rates = { ...FALLBACK_RATES };
    ratesMeta.textContent = "Базова валюта: USD · Резервні курси";
    renderRates(rates);
    updateLiveResult();

    if (error.message === "INVALID_CURRENCY") {
      showError("Перевірте код валюти.");
    } else {
      showError(
        "Не вдалося завантажити курси валют. Перевірте підключення до інтернету.",
      );
    }
    console.error("Помилка завантаження курсів:", error);
  } finally {
    setLoadingState(false);
  }
}

// Обробник input: клієнтська валідація суми через Constraint Validation API
amountInput.addEventListener("input", () => {
  const val = Number(amountInput.value);

  if (amountInput.value !== "" && val <= 0) {
    amountInput.setCustomValidity("Сума має бути додатною");
  } else {
    amountInput.setCustomValidity("");
    updateLiveResult();
  }
});

// Обробники change на select: миттєвий перерахунок результату без сабміту форми
fromSelect.addEventListener("change", updateLiveResult);
toSelect.addEventListener("change", updateLiveResult);

// Обробник click на кнопці обміну валют «⇄»
swapBtn.addEventListener("click", () => {
  const temp = fromSelect.value;
  fromSelect.value = toSelect.value;
  toSelect.value = temp;
  updateLiveResult();
});

// Обробник click на кнопці «Оновити курси» (повторний запит без перезавантаження)
refreshRatesBtn.addEventListener("click", loadRates);

// Обробник submit форми: збереження результату в історію без перезавантаження сторінки
converterForm.addEventListener("submit", (event) => {
  event.preventDefault();

  const amount = Number(amountInput.value);
  if (amount <= 0) {
    amountInput.setCustomValidity("Сума має бути додатною");
    amountInput.reportValidity();
    return;
  }

  const from = fromSelect.value;
  const to = toSelect.value;
  const result = convertCurrency(amount, from, to);

  resultValue.textContent = `${amount.toFixed(2)} ${from} = ${result.toFixed(2)} ${to}`;

  conversionHistory.push({ amount, from, to, result });
  renderHistory(conversionHistory);
  converterForm.reset();
});

// Початкова ініціалізація: завантаження курсів із API та рендер історії
renderHistory(conversionHistory);
loadRates();

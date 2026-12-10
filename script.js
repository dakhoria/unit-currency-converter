console.log("script.js підключено");

// Об'єкт курсів валют відносно 1 USD (варіант 6)
const rates = {
  USD: 1,
  EUR: 0.92,
  UAH: 41.5,
};

const BIG_RATE_THRESHOLD = 10;

// Стрілкова функція: конвертує суму amount за заданим курсом rate
const convert = (amount, rate) => amount * rate;

// Перераховує суму з вихідної валюти у цільову через базову валюту USD
function convertCurrency(amount, fromCurrency, toCurrency) {
  const amountInUsd = amount / rates[fromCurrency];
  return convert(amountInUsd, rates[toCurrency]);
}

// Програмно видаляємо статичну заглушку списку курсів (ПР №7)
const placeholder = document.querySelector(".rate-placeholder");
if (placeholder) {
  placeholder.remove();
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
const historyList = document.querySelector("#history-list");
const historyCount = document.querySelector("#history-count");

// Масив історії конвертацій (поповнюється на submit форми)
const conversionHistory = [];

// Динамічно рендерить список курсів валют у DOM і оновлює лічильник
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

// Динамічно рендерить список історії конвертацій за принципом ПР №7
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

// Початковий рендер при завантаженні сторінки
renderRates(rates);
renderHistory(conversionHistory);
updateLiveResult();

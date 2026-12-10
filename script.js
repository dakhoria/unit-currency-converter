console.log("script.js підключено");

// Об'єкт курсів валют відносно 1 USD (варіант 6)
const rates = {
  USD: 1,
  EUR: 0.92,
  UAH: 41.5,
};

// Поріг для позначення курсу класом big-rate
const BIG_RATE_THRESHOLD = 10;

// Стрілкова функція: конвертує суму amount за заданим курсом rate
const convert = (amount, rate) => amount * rate;

// Програмно видаляємо статичну заглушку з HTML
const placeholder = document.querySelector(".rate-placeholder");
if (placeholder) {
  placeholder.remove();
}

// Вибираємо контейнер списку та підсумковий елемент
const ratesList = document.querySelector("#rates-list");
const ratesCount = document.querySelector("#rates-count");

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

  // Оновлюємо підсумковий елемент із кількістю валют
  ratesCount.textContent = `Усього валют: ${entries.length}`;
}

// Викликаємо рендер одразу після завантаження сторінки
renderRates(rates);

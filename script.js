console.log("script.js підключено");

// Об'єкт курсів валют відносно 1 USD (варіант 6)
const rates = {
  USD: 1,
  EUR: 0.92,
  UAH: 41.5,
};

// Поріг, вище якого результат конвертації вважається «великою сумою»
const LARGE_AMOUNT_THRESHOLD = 10000;

// Виводить усі курси валют у консоль циклом for...of та підраховує їхню кількість
function printRates(currencyRates) {
  let count = 0;
  console.log("--- Актуальні курси валют (до 1 USD) ---");

  for (const currency of Object.keys(currencyRates)) {
    console.log(`1 USD = ${currencyRates[currency]} ${currency}`);
    count++;
  }

  console.log(`Усього доступно валют: ${count}`);
}

// Стрілкова функція: конвертує суму amount за заданим курсом rate
const convert = (amount, rate) => amount * rate;

// Класифікує отриманий результат конвертації відносно заданого порога
function classifyAmount(convertedValue, threshold) {
  if (convertedValue > threshold) {
    return "велика сума";
  } else {
    return "звичайна сума";
  }
}

// Демонстрація роботи функцій із тестовими даними
printRates(rates);

console.log("--- Приклади конвертації ---");

const testCases = [
  { amount: 100, target: "UAH" },
  { amount: 350, target: "UAH" },
  { amount: 250, target: "EUR" },
];

for (const item of testCases) {
  const rate = rates[item.target];
  const result = convert(item.amount, rate);
  const category = classifyAmount(result, LARGE_AMOUNT_THRESHOLD);

  console.log(
    `${item.amount} USD = ${result.toFixed(2)} ${item.target} (${category})`,
  );
}

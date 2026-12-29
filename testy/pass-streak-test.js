// Testy regresji passy: potwierdzenia kroków, neutralny odpoczynek i przerwanie po dniu bez statusu.
// Uruchom: node testy/pass-streak-test.js
const fs = require('fs'), path = require('path'), vm = require('vm');
const DIR = path.join(__dirname, '..');
const elements = {};
const makeElement = id => {
  const classes = new Set();
  return {
    id, value: '', checked: false, innerHTML: '', textContent: '', dataset: {}, style: {},
    classList: {
      toggle(name, force) { if (force === undefined ? !classes.has(name) : force) classes.add(name); else classes.delete(name); },
      add(name) { classes.add(name); }, remove(name) { classes.delete(name); }, contains(name) { return classes.has(name); }
    },
    addEventListener() {}, appendChild() {}, querySelectorAll: () => [], querySelector: () => null,
    focus() {}, click() {}, setAttribute() {}, select() {}, scrollIntoView() {}, remove() {}
  };
};
const getElement = id => (elements[id] = elements[id] || makeElement(id));
const storage = new Map();
const ctx = {
  console,
  localStorage: { getItem: key => storage.get(key) || null, setItem: (key, value) => storage.set(key, String(value)), removeItem: key => storage.delete(key) },
  alert: () => {}, confirm: () => true, navigator: { onLine: true },
  document: {
    documentElement: { style: { setProperty() {} }, dataset: {} },
    getElementById: getElement, querySelectorAll: () => [], querySelector: () => null,
    addEventListener() {}, createElement: () => makeElement('created'), body: makeElement('body')
  },
  window: { addEventListener() {}, scrollTo() {} },
  setTimeout: () => 1, clearTimeout() {}, setInterval: () => 1, clearInterval() {},
  fetch: async () => ({ json: async () => ({ products: [] }) }),
  URL: { createObjectURL: () => 'blob:test' }, Blob: function () {}, FileReader: function () {}
};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(DIR, 'produkty.js'), 'utf8') + '\n' + fs.readFileSync(path.join(DIR, 'app.js'), 'utf8') +
  '\n;globalThis.X={data,ACT,CHG,state,day,todayISO,addDays,dow,dayComplete,minimumComplete,passDayStatus,passCompletionKinds,passMainOptions,streaks,screenDzis,screenTydzien,weekSummary};', ctx);
const X = ctx.X;
let fails = 0;
const assert = (condition, message) => { console.log((condition ? 'PASS ' : 'FAIL ') + message); if (!condition) fails++; };
const today = X.todayISO(), yesterday = X.addDays(today, -1);
const setDay = (date, pass) => { X.data.days[date] = { pass: { ...pass } }; };

// Lista minimum i dawne ręczne zaliczenie nie mogą tworzyć nowego dnia passy.
X.data.days = { [yesterday]: { min: { min: true }, manualComplete: true } };
X.data.minimum = [{ id: 'min', label: 'Minimum' }];
assert(X.minimumComplete(yesterday), 'minimum zachowuje własny licznik ukończenia');
assert(!X.dayComplete(yesterday), 'minimum i stary manualComplete nie zaliczają nowej passy');

// Krok główny można wybrać z planu tygodnia, zaplanowanego/aktywnego celu albo wpisać samodzielnie.
X.data.days = {};
X.data.template = [{ id: 'weekly-plan', name: 'Pozycja z planu', from: '', to: '', area: '', days: [X.dow(today)] }];
X.data.longTermGoals = [
  { id: 'goal-active', name: 'Aktywny cel', status: 'active', area: 'Rozwój', steps: [
    { id: 'goal-planned-step', text: 'Krok zaplanowany', planDate: today, done: false },
    { id: 'goal-open-step', text: 'Krok aktywnego celu', planDate: '', done: false }
  ] },
  { id: 'goal-paused', name: 'Wstrzymany cel', status: 'paused', steps: [{ id: 'paused-step', text: 'Nieaktywny krok', done: false }] }
];
let options = X.passMainOptions(today);
assert(options.some(option => option.source === 'plan' && option.text === 'Pozycja z planu'), 'główny krok może pochodzić z planu tygodnia');
assert(options.some(option => option.source === 'goal' && option.text === 'Krok zaplanowany'), 'krok celu zaplanowany na dziś jest dostępny');
assert(options.some(option => option.source === 'goal' && option.text === 'Krok aktywnego celu'), 'niezaplanowany krok aktywnego celu też można wybrać');
assert(!options.some(option => option.text === 'Nieaktywny krok'), 'nieplanowane kroki wstrzymanego celu nie są proponowane');

const planOption = options.find(option => option.text === 'Pozycja z planu');
X.data.days[today] = { done: { 'weekly-plan': { done: true } } };
X.CHG.passMainPick({ dataset: { s: today }, value: planOption.value });
assert(!X.dayComplete(today), 'wybór kroku z planu nie zalicza dnia, nawet gdy blok jest odhaczony');
X.CHG.passMainDone({ dataset: { s: today }, checked: true });
assert(X.dayComplete(today) && X.passDayStatus(today) === 'done', 'osobne potwierdzenie wykonania głównego kroku zalicza dzień');
assert(X.passCompletionKinds(today).includes('plan'), 'zaliczenie głównego kroku ma status „Plan zrobiony”');

// Własny tekst ratunkowy nie zalicza dnia; wymagane jest osobne potwierdzenie.
X.data.days = {};
X.CHG.passRescueText({ dataset: { s: today }, value: 'Własny mały krok' });
assert(!X.dayComplete(today), 'sam wpis kroku ratunkowego nie zalicza dnia');
X.CHG.passRescueDone({ dataset: { s: today }, checked: true });
assert(X.dayComplete(today) && X.passCompletionKinds(today).includes('rescue'), 'osobne potwierdzenie daje status „Mały krok ratunkowy”');
assert(X.streaks().cur === 1, 'krok ratunkowy zalicza maksymalnie jeden dzień');
X.CHG.passRescueText({ dataset: { s: today }, value: 'Zmieniony krok' });
assert(!X.data.days[today].pass.rescueDone, 'zmiana tekstu resetuje potwierdzenie wykonania');

// Main + recovery tego samego dnia nadal oznaczają tylko jeden zaliczony dzień.
X.data.days = {};
X.CHG.passMainPick({ dataset: { s: today }, value: 'custom' });
X.CHG.passMainText({ dataset: { s: today }, value: 'Krok główny' });
X.CHG.passMainDone({ dataset: { s: today }, checked: true });
X.CHG.passRescueText({ dataset: { s: today }, value: 'Krok ratunkowy' });
X.CHG.passRescueDone({ dataset: { s: today }, checked: true });
assert(X.passCompletionKinds(today).length === 2, 'oba statusy ukończonych kroków pozostają czytelne');
assert(X.streaks().cur === 1, 'wiele kroków lub statusów liczy się jako jeden dzień');

// Odpoczynek można włączyć i cofnąć jako osobny status.
X.data.days = {};
X.ACT.passRest({ dataset: { s: today } });
assert(X.data.days[today].pass.rest && X.passDayStatus(today) === 'rest', 'oznaczenie odpoczynku zapisuje neutralny status');
X.ACT.passRest({ dataset: { s: today } });
assert(!X.data.days[today].pass.rest && X.passDayStatus(today) === 'missed', 'odpoczynek można cofnąć');

// Odpoczynek jest neutralny: nie dodaje dnia do wyniku, ale pozwala serii trwać dalej.
const d1 = X.addDays(today, -3), restDate = X.addDays(today, -2), d3 = yesterday;
X.data.days = {};
setDay(d1, { mainKey: 'custom', mainText: 'Krok', mainDone: true });
setDay(restDate, { rest: true });
setDay(d3, { rescueText: 'Krok ratunkowy', rescueDone: true });
assert(X.passDayStatus(restDate) === 'rest', 'świadomy odpoczynek ma neutralny status');
assert(X.streaks().cur === 2 && X.streaks().best === 2, 'dzień odpoczynku pauzuje serię i nie zwiększa licznika');
setDay(today, { rest: true });
assert(X.streaks().cur === 2, 'odpoczynek dziś nie dodaje dnia do aktualnej passy');
setDay(today, { mainKey: 'custom', mainText: 'Kolejny krok', mainDone: true });
assert(X.streaks().cur === 3, 'zaliczony dzień po odpoczynku kontynuuje serię');

// Bieżący dzień nie jest uznawany za przerwę, ale zakończony dzień bez statusu już ją przerywa.
X.data.days = {};
setDay(yesterday, { mainKey: 'custom', mainText: 'Wczorajszy krok', mainDone: true });
assert(X.streaks().cur === 1, 'brak statusu w bieżącym dniu nie przerywa jeszcze serii');
const older = X.addDays(today, -2);
X.data.days = {};
setDay(older, { mainKey: 'custom', mainText: 'Starszy krok', mainDone: true });
assert(X.streaks().cur === 0, 'zakończony wczoraj dzień bez kroku i odpoczynku przerywa serię');

// UI pokazuje trzy rozłączne opisy statusów i kieruje z widoku tygodnia do passy danej daty.
X.state.screen = 'dzis'; X.state.date = today;
const dayHtml = X.screenDzis();
assert(dayHtml.includes('Plan zrobiony') && dayHtml.includes('Mały krok ratunkowy') && dayHtml.includes('Odpoczynek'), 'ekran Dziś odróżnia trzy statusy passy');
assert(dayHtml.includes('Odpoczynek pauzuje passę: nie dodaje dnia do licznika i nie przerywa serii.'), 'ekran Dziś wyjaśnia wpływ odpoczynku');
assert(!dayHtml.includes('data-act="dayManual"'), 'dawny przycisk ręcznego zaliczenia został usunięty');
X.state.week = vm.runInContext('mondayOf(todayISO())', ctx);
assert(X.screenTydzien().includes('data-act="passOpenDay"'), 'z tygodnia można otworzyć status passy wybranego dnia');

if (fails) process.exitCode = 1;
else console.log('\nPASS STREAK TEST ALL PASS');

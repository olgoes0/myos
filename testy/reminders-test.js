// Testy formularza i ekranu Przypomnienia (uruchom: node testy/reminders-test.js)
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
  alert: () => {}, confirm: () => true,
  navigator: { userAgent: 'Android', serviceWorker: {} },
  Notification: { permission: 'default' },
  document: {
    documentElement: { style: { setProperty() {} }, dataset: {} },
    getElementById: getElement, querySelectorAll: () => [], querySelector: () => null,
    addEventListener() {}, createElement: () => makeElement('x'), body: makeElement('body')
  },
  window: { isSecureContext: true, PushManager: function PushManager() {}, addEventListener() {}, scrollTo() {} },
  setTimeout: () => 1, clearTimeout() {}, setInterval: () => 1, clearInterval() {},
  fetch: async () => ({ json: async () => ({ products: [] }) }),
  URL: { createObjectURL() { return 'blob:test'; } }, Blob: function () {}, FileReader: function () {}
};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(DIR, 'produkty.js'), 'utf8') + '\n' + fs.readFileSync(path.join(DIR, 'app.js'), 'utf8') +
  '\n;globalThis.X={data,ACT,CHG,state,render,DEFAULTS,screenPrzypomnienia,reminderRepeatLabel,reminderExpired,reminderMatchesDate,pruneExpiredReminders,MAX_SAVED_REMINDERS,openReminder,readReminderForm};', ctx);
const X = ctx.X;
const pageHtml = fs.readFileSync(path.join(DIR, 'index.html'), 'utf8');
const appSource = fs.readFileSync(path.join(DIR, 'app.js'), 'utf8');
const serviceWorkerSource = fs.readFileSync(path.join(DIR, 'sw.js'), 'utf8');
let fails = 0;
const assert = (condition, message) => { console.log((condition ? 'PASS ' : 'FAIL ') + message); if (!condition) fails++; };

assert(Array.isArray(X.data.reminders), 'eski i nowe dane dostają listę przypomnień');
assert(pageHtml.includes('id="mainNav"') && pageHtml.includes('data-to="przypomnienia"') && pageHtml.includes('>Przypomnienia</span>'), 'Przypomnienia mają widoczny przycisk na stałym pasku nawigacji');
assert(pageHtml.includes('<strong class="top-motto-title">Trust The Process.</strong>') && pageHtml.includes('<strong class="top-motto-quote">“One missed shot isn’t the end of the world.”</strong>'), 'oba pogrubione hasła są w stałym nagłówku wspólnym dla podstron');
assert(appSource.includes("['dzis', 'tydzien', 'przypomnienia', 'asystent']") && pageHtml.includes('app.js?v=20261121-ai-guided-interview-1'), 'odnośnik jest też w menu, a skrypt ma wymuszone odświeżenie cache');
X.data.reminders = [];
let html = X.screenPrzypomnienia();
assert(html.includes('Na wybrany dzień') && html.includes('Dodaj przypomnienie'), 'ekran listy przypomnień renderuje pusty stan');
assert(html.includes('Powiadomienia na telefonie i komputerze'), 'sekcja push informuje o obsłudze telefonu i komputera');
assert(pageHtml.includes('registration.pushManager.subscribe') && pageHtml.includes("'/v1/push/subscribe'") && !pageHtml.includes('firebase-messaging.js'), 'subskrypcja używa standardowego Web Push dla Androida i desktopu');
assert(serviceWorkerSource.includes("addEventListener('push'") && !serviceWorkerSource.includes('firebase-messaging'), 'service worker odbiera natywne zdarzenia push bez zależności od Firebase Messaging');
ctx.navigator.userAgent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0';
ctx.window.FB = { auth: { currentUser: { uid: 'desktop-user' } }, pushVapidConfigured: true, pushWorkerConfigured: true, pushBackendDeployed: true };
const desktopHtml = X.screenPrzypomnienia();
const enableButton = desktopHtml.match(/<button[^>]*data-act="pushEnable"[^>]*>/);
assert(enableButton && !enableButton[0].includes('disabled'), 'komputer może włączyć powiadomienia w obsługiwanej przeglądarce');
ctx.window.isSecureContext = false;
const insecureHtml = X.screenPrzypomnienia();
const insecureButton = insecureHtml.match(/<button[^>]*data-act="pushEnable"[^>]*>/);
assert(insecureButton && insecureButton[0].includes('disabled'), 'push is disabled outside a secure HTTPS context');
ctx.window.isSecureContext = true;

X.openReminder();
html = getElement('sheetBox').innerHTML;
assert(html.includes('Jednorazowo') && html.includes('Codziennie') && html.includes('Wybrane dni'), 'formularz oferuje trzy tryby powtarzania');
assert(html.includes('name="remDate"') && html.includes('name="remDays"') && html.includes('type="time"'), 'formularz zawiera datę, dni i godzinę');

const selectedDate = '2099-01-05'; // poniedziałek
X.state.date = selectedDate;
X.openReminder();
assert(getElement('sheetBox').innerHTML.includes(`value="${selectedDate}"`), 'nowe przypomnienie domyślnie używa wybranego dnia');
X.data.reminders = [
  { id: 'once-test', title: 'Test na wybrany dzień', time: '09:00', repeat: 'once', date: selectedDate, timeZone: 'UTC', enabled: true }
];
assert(X.reminderRepeatLabel(X.data.reminders[0]).includes('jednorazowo'), 'etykieta jednorazowego przypomnienia jest czytelna');
assert(X.screenPrzypomnienia().includes('Test na wybrany dzień'), 'lista pokazuje zapisane przypomnienie dla wybranego dnia');

X.data.reminders = [
  { id: 'yesterday', title: 'Wczoraj', time: '09:00', repeat: 'once', date: '2099-01-04', timeZone: 'UTC', enabled: true },
  { id: 'selected-once', title: 'Jednorazowe na poniedziałek', time: '12:00', repeat: 'once', date: selectedDate, timeZone: 'UTC', enabled: true },
  { id: 'other-once', title: 'Wtorkowe', time: '12:00', repeat: 'once', date: '2099-01-06', timeZone: 'UTC', enabled: true },
  { id: 'daily-match', title: 'Codzienne', time: '08:00', repeat: 'daily', enabled: true },
  { id: 'weekly-match', title: 'Poniedziałkowe', time: '07:00', repeat: 'weekly', days: [0], enabled: true },
  { id: 'weekly-no-match', title: 'Niedzielne', time: '07:00', repeat: 'weekly', days: [6], enabled: true }
];
html = X.screenPrzypomnienia();
assert(html.includes('Jednorazowe na poniedziałek') && html.includes('Codzienne') && html.includes('Poniedziałkowe'), 'widok dnia pokazuje jednorazowe i cykliczne przypomnienia przypadające na ten dzień');
assert(!html.includes('Wczoraj') && !html.includes('Wtorkowe') && !html.includes('Niedzielne'), 'widok dnia ukrywa przypomnienia z innych dat i dni tygodnia');
assert(html.includes('6/50 zapisanych'), 'limit pokazuje wszystkie zapisane wpisy, nie tylko pozycje z widoku dnia');

const expiredReminder = { id: 'expired', title: 'Po terminie', time: '09:00', repeat: 'once', date: '2026-11-21', timeZone: 'UTC', enabled: true };
const dueAt = Date.parse('2026-11-21T09:00:00Z');
assert(!X.reminderExpired(expiredReminder, dueAt + 5 * 60 * 1000), 'jednorazowe przypomnienie zachowuje pięciominutowy margines dostarczenia');
assert(X.reminderExpired(expiredReminder, dueAt + 6 * 60 * 1000), 'jednorazowe przypomnienie uznaje się za minione po marginesie dostarczenia');
X.data.reminders = [expiredReminder, ...Array.from({ length: X.MAX_SAVED_REMINDERS - 1 }, (_, i) => ({
  id: `future-${i}`, title: `Przyszłe ${i}`, time: '12:00', repeat: 'once', date: '2099-01-05', timeZone: 'UTC', enabled: true
}))];
assert(X.pruneExpiredReminders(dueAt + 6 * 60 * 1000) === 1, 'automatyczne czyszczenie usuwa jednorazowy wpis po terminie');
assert(X.data.reminders.length === X.MAX_SAVED_REMINDERS - 1, 'usunięty wpis przestaje zajmować miejsce w limicie 50');
X.data.reminders = [];

const inputs = {
  remTitle: { value: 'Pić wodę' }, remBody: { value: 'Szklanka wody' }, remTime: { value: '10:15' },
  repeat: { value: 'weekly' }, remDate: { value: '' }
};
ctx.document.querySelector = selector => {
  const match = selector.match(/name="([^"]+)"/);
  return match ? (inputs[match[1]] || null) : null;
};
ctx.document.querySelectorAll = selector => selector.includes('remDays') ? [{ value: '0' }, { value: '4' }] : [];
X.ACT.reminderSave({ dataset: { id: '' } });
const saved = X.data.reminders[X.data.reminders.length - 1];
assert(saved && saved.title === 'Pić wodę' && saved.time === '10:15', 'zapisuje tytuł i godzinę');
assert(saved && saved.repeat === 'weekly' && saved.days.length === 2 && saved.timeZone, 'zapisuje cykl, wybrane dni i strefę czasową');
assert(getElement('sheet').classList.contains('hidden'), 'formularz jest zamykany po zapisie');

X.data.reminders = [{ id: 'daily-test', title: 'Codziennie', time: '08:00', repeat: 'daily', enabled: true }];
assert(X.reminderRepeatLabel(X.data.reminders[0]) === 'codziennie', 'etykieta codziennych przypomnień działa');

if (fails) process.exitCode = 1;
else console.log('\nREMINDERS ALL PASS');

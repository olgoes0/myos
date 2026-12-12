// Kontrakt i płynność integracji asystenta Life OS (node testy/ai-assistant-test.js)
const fs = require('fs'), path = require('path'), vm = require('vm');
const DIR = path.join(__dirname, '..');
const elements = {};
const makeElement = id => {
  const classes = new Set();
  return {
    id, value: '', checked: false, innerHTML: '', textContent: '', dataset: {}, style: {}, disabled: false,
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
  navigator: { userAgent: 'Node test', serviceWorker: {}, onLine: false },
  Notification: { permission: 'default' },
  document: {
    documentElement: { style: { setProperty() {} }, dataset: {} },
    getElementById: getElement, querySelectorAll: () => [], querySelector: () => null,
    addEventListener() {}, createElement: () => makeElement('x'), body: makeElement('body')
  },
  window: { addEventListener() {}, scrollTo() {} },
  setTimeout: () => 1, clearTimeout() {}, setInterval: () => 1, clearInterval() {},
  fetch: async () => ({ json: async () => ({ products: [] }) }), TextEncoder,
  URL: { createObjectURL() { return 'blob:test'; } }, Blob: function () {}, FileReader: function () {}
};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(DIR, 'produkty.js'), 'utf8') + '\n' + fs.readFileSync(path.join(DIR, 'app.js'), 'utf8') +
  '\n;globalThis.X={data,ACT,CHG,state,DEFAULTS,SCREENS,screenAsystent,aiChat,aiContext,aiValidDate,aiValidTime,aiNormalizeAction,aiActionDescription,aiApplyPending,aiSendMessage,aiRequestMessages,aiPrepareAction,aiParseSingleMealItem,aiCleanReply};', ctx);
const X = ctx.X;
const appSource = fs.readFileSync(path.join(DIR, 'app.js'), 'utf8');
const pageHtml = fs.readFileSync(path.join(DIR, 'index.html'), 'utf8');
let fails = 0;
const assert = (condition, message) => { console.log((condition ? 'PASS ' : 'FAIL ') + message); if (!condition) fails++; };

(async () => {
  assert(typeof X.SCREENS.asystent === 'function' && appSource.includes("data-to=\"asystent\""), 'asystent ma ekran i punkt wejścia z Dziś');
  assert(appSource.includes("['dzis', 'tydzien', 'przypomnienia', 'asystent']") && appSource.includes('asystent: \'<svg'), 'asystent jest w menu bocznym z własną ikoną');
  assert(X.aiValidDate('2026-11-21') && !X.aiValidDate('2026-02-30') && !X.aiValidDate('21-11-2026'), 'walidacja dat odrzuca niepoprawne i nieistniejące dni');
  assert(X.aiValidTime('23:59') && !X.aiValidTime('24:00') && !X.aiValidTime('9:30'), 'walidacja godzin wymaga formatu HH:MM');
  assert(X.aiCleanReply('{"reply":"Zwykła odpowiedź.","actions":[]}') === 'Zwykła odpowiedź.' && X.aiCleanReply('{"reply":"Świetne, zdrowe śniadanie! Czy chcesz dodać to jako stały nawyk, czy to tylko informacja o dzisiejszym dniu') === 'Świetne, zdrowe śniadanie! Czy chcesz dodać to jako stały nawyk, czy to tylko informacja o dzisiejszym dniu', 'UI odzyskuje tekst z poprawnego i uciętego JSON zamiast pokazywać surowy obiekt');
  assert(X.aiCleanReply('{"actions":[') === 'Odpowiedź AI była niekompletna. Spróbuj wysłać wiadomość ponownie.', 'UI ukrywa nieczytelny lub ucięty JSON bez pola reply');
  assert(X.aiNormalizeAction({ type: 'add_goal', date: '2026-11-21', text: 'Trening' }) !== null && X.aiNormalizeAction({ type: 'delete_everything' }) === null, 'front-end dopuszcza wyłącznie poprawne, allowlistowane propozycje');
  assert(X.aiNormalizeAction({ type: 'add_meal', date: '2026-11-21', mealId: 'sniadanie', items: ['2 jajka'] }) !== null && X.aiNormalizeAction({ type: 'add_meal', date: '2026-11-21', mealId: 'inne', items: ['2 jajka'] }) === null && X.aiNormalizeAction({ type: 'add_meal', date: '2026-11-21', mealId: 'obiad', items: ['Produkt z kosmosu'] }) === null, 'propozycje posiłków walidują datę, kategorię i brakujące porcje');
  assert(X.aiNormalizeAction({ type: 'add_reminder', title: 'Woda', time: '09:00', repeat: 'weekly', days: [0, 4] }) !== null && X.aiNormalizeAction({ type: 'add_reminder', title: 'Woda', time: '09:00', repeat: 'weekly', days: [] }) === null, 'propozycje przypomnień sprawdzają tryb i dni tygodnia');
  const oldMessages = X.aiChat.messages;
  X.aiChat.messages = Array.from({ length: 14 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: 'ą'.repeat(4_000) }));
  assert(X.aiRequestMessages().length <= 14 && X.aiRequestMessages().reduce((sum, item) => sum + item.content.length, 0) <= 18_000, 'historia rozmowy jest ograniczana przed wysłaniem do Worker');
  X.aiChat.messages = oldMessages;
  assert(appSource.includes('nie dokładny licznik ani licznik całego konta Cloudflare') && appSource.includes('AI_TYPICAL_QUESTION_NEURONS'), 'UI opisuje wyłącznie lokalny szacunek i pokazuje przybliżony ekwiwalent pytań');

  const date = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  X.state.date = date;
  X.data.routine = [{ id: 'habit-1', name: 'Mobilność', sec: 0 }];
  X.data.sessions = [{ date, tpl: 'Siła A', duration: 35, entries: [{ name: 'Przysiad', sets: [] }] }];
  X.data.days[date] = { goals: [], routine: { 'habit-1': true }, min: {}, done: {}, extra: [], ev: {} };
  const context = X.aiContext();
  assert(context.selectedDate === date && context.habits.some(item => item.label === 'Mobilność' && item.done), 'kontekst wysyła wybraną datę i statusy nawyków');
  assert(context.workouts.some(item => item.name === 'Siła A' && item.exercises.includes('Przysiad')), 'kontekst uwzględnia krótkie podsumowanie zapisanego ćwiczenia');
  const localFood = X.data.foods[0];
  let onlineLookups = 0;
  ctx.fetch = async url => {
    onlineLookups++;
    assert(url.includes('world.openfoodfacts.org') && url.includes('Nap%C3%B3j%20owsiany%20testowy'), 'wyszukiwarka przekazuje do Open Food Facts tylko nazwę brakującego produktu');
    return { ok: true, json: async () => ({ products: [{ product_name: 'Napój owsiany testowy', brands: 'Owsiany', nutriments: { 'energy-kcal_100g': 45, proteins_100g: 1.2, carbohydrates_100g: 6.5, fat_100g: 1.5, fiber_100g: 0.7, sugars_100g: 3.2, 'saturated-fat_100g': 0.2, salt_100g: 0.1 } }] }) };
  };
  const localMeal = await X.aiPrepareAction({ type: 'add_meal', date, mealId: 'sniadanie', items: [`100 g ${localFood.name}`] });
  assert(localMeal.preparedItems[0].source === 'local' && onlineLookups === 0, 'najpierw sprawdzana jest lokalna baza produktów');
  const onlineMeal = await X.aiPrepareAction({ type: 'add_meal', date, mealId: 'obiad', items: ['250 ml Napój owsiany testowy'] });
  assert(onlineMeal.preparedItems[0].source === 'web' && onlineMeal.preparedItems[0].item.src === 'web' && onlineMeal.preparedItems[0].item.kcal === 112.5, 'brakujący produkt dopasowany online dostaje makro przeliczone na porcję');
  assert(X.aiActionDescription(onlineMeal).includes('Open Food Facts') && !X.data.days[date].diet.meals, 'propozycja wskazuje źródło online i nie zapisuje nic przed zatwierdzeniem');
  ctx.fetch = async () => ({ ok: true, json: async () => ({ products: [] }) });
  const notFoundMeal = await X.aiPrepareAction({ type: 'add_meal', date, mealId: 'kolacja', items: ['80 g Produkt którego nie ma test'] });
  assert(notFoundMeal.preparedItems[0].source === 'missing' && notFoundMeal.preparedItems[0].item.src === '?', 'brak dopasowania internetowego nie dostaje zmyślonych kalorii');
  X.aiChat.pendingActions = [onlineMeal];
  X.ACT.aiApply();
  assert(X.data.days[date].diet.meals.obiad[0].src === 'web' && X.data.days[date].diet.meals.obiad[0].name.includes('Napój owsiany'), 'zatwierdzenie zapisuje dopasowany produkt w odpowiednim posiłku');
  X.aiChat.pendingActions = [{ type: 'add_goal', date, text: 'Testowa propozycja' }];
  const html = X.screenAsystent();
  assert(html.includes('Pozostało tu ok.') && html.includes('rozbudowane pytania:'), 'ekran prezentuje licznik neuronów i przybliżony pozostały budżet pytań');
  assert(html.includes('Zastosuj propozycje') && html.includes('nic nie zmieni bez Twojego zatwierdzenia'), 'propozycje wymagają osobnego kliknięcia zatwierdzającego');
  X.aiChat.pendingActions = [];

  const proposal = { type: 'add_goal', date, text: 'Spokojny trening' };
  ctx.window.FB = { auth: { currentUser: { getIdToken: async () => 'firebase-test-token' } } };
  let sent;
  ctx.fetch = async (url, options) => {
    sent = { url, options };
    return { ok: true, status: 200, json: async () => ({ ok: true, reply: 'Dodam propozycję.', actions: [proposal], usage: { estimatedNeurons: 35 } }) };
  };
  await X.aiSendMessage('Dodaj cel na jutro.');
  assert(sent.url === 'https://lifeos-assistant.olekkoz6.workers.dev/v1/chat' && sent.options.headers.Authorization === 'Bearer firebase-test-token', 'żądanie trafia do Worker z Firebase ID tokenem');
  assert(JSON.parse(sent.options.body).model === 'economy' && JSON.parse(sent.options.body).context.selectedDate === date, 'żądanie zawiera wybrany model i kontekst dnia');
  assert(new TextEncoder().encode(sent.options.body).byteLength <= 36_000, 'treść żądania pozostaje poniżej bezpiecznego limitu Worker');
  assert(X.aiChat.pendingActions.length === 1 && X.data.days[date].goals.length === 0, 'odpowiedź AI tylko pokazuje propozycję, nie modyfikuje danych');
  X.ACT.aiApply();
  assert(X.data.days[date].goals.length === 1 && X.data.days[date].goals[0].t === 'Spokojny trening', 'dane zmieniają się dopiero po zatwierdzeniu propozycji');
  assert(X.aiChat.pendingActions.length === 0 && storage.has('lifeos.v1'), 'zatwierdzona zmiana jest zapisana lokalnie');

  X.aiChat.pendingActions = [{ type: 'add_block', date, name: 'Koszykówka', from: '18:00', to: '19:30' }];
  X.ACT.aiApply();
  assert(X.data.days[date].extra.some(block => block.name === 'Koszykówka' && block.from === '18:00' && block.to === '19:30'), 'zatwierdzony trening trafia do planu dnia z godzinami');
  X.aiChat.pendingActions = [{ type: 'add_reminder', title: 'Spakuj torbę', body: 'Przed treningiem', time: '17:00', repeat: 'once', date }];
  X.ACT.aiApply();
  assert(X.data.reminders.some(reminder => reminder.title === 'Spakuj torbę' && reminder.date === date && reminder.time === '17:00' && reminder.enabled), 'zatwierdzone przypomnienie zapisuje datę, godzinę i aktywny stan');

  if (fails) process.exitCode = 1;
  else console.log('\nAI ASSISTANT ALL PASS');
})().catch(error => { console.error(error); process.exitCode = 1; });

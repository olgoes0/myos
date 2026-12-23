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
  fetch: async () => ({ json: async () => ({ products: [] }) }), TextEncoder, TextDecoder,
  URL: { createObjectURL() { return 'blob:test'; } }, Blob: function () {}, FileReader: function () {}
};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(DIR, 'produkty.js'), 'utf8') + '\n' + fs.readFileSync(path.join(DIR, 'app.js'), 'utf8') +
  '\n;globalThis.X={data,ACT,CHG,state,DEFAULTS,SCREENS,screenAsystent,screenPrzypomnienia,AI_REVIEW_AREAS,aiChat,aiContext,aiStartReview,aiValidDate,aiValidTime,aiNormalizeAction,aiActionDescription,aiApplyPending,aiSendMessage,aiRequestMessages,aiReadTextAttachment,aiAttachmentApplyText,aiAttachmentRequestMessage,AI_ASSISTANT_FILE_MAX_BYTES,aiPrepareAction,aiParseSingleMealItem,aiCleanReply};', ctx);
const X = ctx.X;
const appSource = fs.readFileSync(path.join(DIR, 'app.js'), 'utf8');
const pageHtml = fs.readFileSync(path.join(DIR, 'index.html'), 'utf8');
let fails = 0;
const assert = (condition, message) => { console.log((condition ? 'PASS ' : 'FAIL ') + message); if (!condition) fails++; };

(async () => {
  assert(typeof X.SCREENS.asystent === 'function' && appSource.includes("data-to=\"asystent\""), 'asystent ma ekran i punkt wejścia z Dziś');
  assert(appSource.includes("['dzis', 'tydzien', 'przypomnienia', 'asystent']") && appSource.includes('asystent: \'<svg'), 'asystent jest w menu bocznym z własną ikoną');
  const welcome = X.screenAsystent();
  assert(welcome.includes('data-act="aiAttachmentPick"') && !welcome.includes('accept=".txt,.md,text/plain,text/markdown"') && welcome.includes('Do 24 KB na jedno wysłanie')
    && welcome.includes('Nie zostanie zapisana w Notatkach ani w danych Life OS'), 'asystent pozwala dołączyć tymczasowy plik tekstowy z dowolnym rozszerzeniem, limitem i informacją o prywatności');
  const attachmentText = 'Agent zaleca najpierw przetestować krótką listę kroków.';
  await X.aiReadTextAttachment({ files: [{ name: 'zalecenia.custom', type: 'application/octet-stream', size: new TextEncoder().encode(attachmentText).byteLength, text: async () => attachmentText }], value: 'zalecenia.custom' });
  assert(X.aiChat.attachment && X.aiChat.attachment.name === 'zalecenia.custom' && X.aiChat.attachment.text === attachmentText
    && X.screenAsystent().includes('Podgląd i edycja treści'), 'asystent odczytuje tekstowy plik o dowolnym rozszerzeniu');
  const utf16Bytes = new Uint8Array([0xFF, 0xFE, 0x54, 0x00, 0x65, 0x00, 0x73, 0x00, 0x74, 0x00]);
  await X.aiReadTextAttachment({ files: [{ name: 'notatka.bin', type: 'application/octet-stream', size: utf16Bytes.byteLength, arrayBuffer: async () => utf16Bytes.buffer }], value: 'notatka.bin' });
  assert(X.aiChat.attachment && X.aiChat.attachment.text === 'Test', 'asystent odczytuje tekst UTF-16 z BOM');
  await X.aiReadTextAttachment({ files: [{ name: 'obraz.png', type: 'image/png', size: 4, text: async () => 'dane obrazu' }], value: 'obraz.png' });
  assert(X.aiChat.attachment === null && X.aiChat.error.includes('nie jest plikiem tekstowym'), 'asystent odrzuca znane typy plików binarnych');
  await X.aiReadTextAttachment({ files: [{ name: 'binarny.dat', size: 4, text: async () => '\u0000BIN' }], value: 'binarny.dat' });
  assert(X.aiChat.attachment === null && X.aiChat.error.includes('dane binarne'), 'asystent odrzuca zawartość binarną niezależnie od rozszerzenia i MIME');
  assert(!Array.from(storage.values()).some(value => String(value).includes(attachmentText)) && !JSON.stringify(X.data).includes(attachmentText), 'sam wybór pliku nie zapisuje jego treści w danych ani localStorage');
  X.ACT.aiAttachmentRemove();
  assert(X.aiChat.attachment === null, 'załącznik można usunąć przed wysłaniem');
  X.aiChat.messages = [{ role: 'user', content: 'test rozmowy' }];
  X.aiChat.attachment = { name: 'test.custom', text: 'test', bytes: 4 };
  X.ACT.aiClear();
  assert(X.aiChat.attachment === null && X.aiChat.messages.length === 0, 'Wyczyść rozmowę usuwa też załącznik i jego tekst z pamięci strony');
  const longAttachmentText = 'a'.repeat(X.AI_ASSISTANT_FILE_MAX_BYTES + 1);
  await X.aiReadTextAttachment({ files: [{ name: 'dlugi.txt', size: longAttachmentText.length, text: async () => longAttachmentText }], value: 'dlugi.txt' });
  getElement('aiUserMessage').value = 'Oceń załącznik.';
  X.ACT.aiSend();
  assert(getElement('aiUserMessage').value === 'Oceń załącznik.' && X.aiChat.error.includes('Skróć plik'), 'przy limicie długości pliku tekst wiadomości użytkownika nie znika');
  getElement('aiAttachmentText').value = 'Skrócony fragment do analizy.';
  X.aiAttachmentApplyText();
  assert(X.aiChat.attachment.bytes <= X.AI_ASSISTANT_FILE_MAX_BYTES && !X.aiChat.error, 'można skrócić większy plik w podglądzie przed wysłaniem');
  X.ACT.aiAttachmentRemove();
  assert(X.AI_REVIEW_AREAS.length >= 4 && welcome.includes('Zanim zaczniemy — co omówimy?') && welcome.includes('Dieta i sen') && welcome.includes('Cele') && welcome.includes('Biznes') && welcome.includes('Przegląd tygodnia')
    && welcome.includes('W wywiadzie możesz dodatkowo wybrać cele długoterminowe'), 'wywiad zaczyna się od wyboru obszarów Life OS, w tym celów długoterminowych');
  assert(welcome.includes('data-chg="aiReviewArea"') && welcome.includes('data-act="aiStartReview"') && welcome.includes('po jednym krótkim pytaniu naraz') && welcome.includes('podsumowanie ustalonych faktów')
    && welcome.includes('zaznaczeniu „Cele”'), 'obszary można zaznaczyć przed startem, a wywiad prowadzi po jednym pytaniu i jawnie komunikuje wysyłanie celów');
  X.CHG.aiReviewArea({ dataset: { area: 'diet' }, checked: true });
  assert(X.aiChat.reviewSelection.includes('diet'), 'wybór obszaru jest przechowywany przed rozpoczęciem wywiadu');
  X.CHG.aiReviewArea({ dataset: { area: 'diet' }, checked: false });
  const remindersBeforeInterviewLink = JSON.stringify(X.data.reminders);
  const remindersHtml = X.screenPrzypomnienia();
  assert(remindersHtml.includes('Wywiad dnia z Asystentem AI') && remindersHtml.includes('data-to="asystent"'), 'z ekranu Przypomnienia jest czytelne przejście do wywiadu');
  assert(JSON.stringify(X.data.reminders) === remindersBeforeInterviewLink, 'wejście do wywiadu nie zmienia przypomnień');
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
  const previousDate = X.state.date, interviewDate = '2026-12-14';
  X.state.date = interviewDate;
  X.data.days[interviewDate] = {
    goals: [{ id: 'scope-goal', t: 'GOAL_SCOPE', done: false }], min: {}, routine: {}, done: {}, extra: [],
    ev: { dayNote: 'DAY_SCOPE_NOTE', biznes: 'BUSINESS_SCOPE_NOTE' },
    diet: { bed: '23:00', wake: '07:00', rate: 4, waterL: 2, meals: { obiad: [{ name: 'FOOD_SCOPE', g: 250 }] } },
    health: { sleep: 8, fatigue: 2, mood: 4, pain: 'HEALTH_SCOPE_PAIN' },
    biz: { task: 'BUSINESS_SCOPE_TASK', done: true }
  };
  X.data.sessions.push({ date: interviewDate, tpl: 'TRAINING_SCOPE', duration: 40, entries: [{ name: 'Exercise scope' }] });
  X.data.trainingJournal = [{ date: interviewDate, title: 'BASKET_SCOPE', note: 'Training note' }];
  X.data.drillJournal = [{ date: interviewDate, drillName: 'DRILL_SCOPE', result: '8/10', note: 'Drill note' }];
  X.data.injuries = [{ date: interviewDate, where: 'INJURY_SCOPE', pain: 2, helped: 'rest' }];
  X.data.ideas = [{ name: 'IDEA_SCOPE', status: 'testuje', who: 'USER_SCOPE' }];
  X.data.plan90 = [{ week: 2, title: 'PLAN_SCOPE', done: false }];
  X.data.lessons = [{ date: interviewDate, type: 'lekcja', text: 'LESSON_SCOPE' }];
  X.data.reviews[interviewDate] = { wins: 'REVIEW_WIN_SCOPE', nope: 'REVIEW_NOPE_SCOPE', lesson: 'REVIEW_LESSON_SCOPE', prios: 'REVIEW_PRIORITY_SCOPE' };
  X.data.texts.goal90 = 'COMPASS_SCOPE';
  X.data.longTermGoals = [{
    id: 'long-goal-scope', name: 'LONG_GOAL_SCOPE', area: 'Zdrowie', description: 'LONG_GOAL_DESCRIPTION_SCOPE',
    horizon: 'days90', deadline: '2027-03-14', status: 'active', steps: [
      { id: 'long-step-done', text: 'LONG_GOAL_STEP_DONE_SCOPE', deadline: '2027-01-10', done: true },
      { id: 'long-step-next', text: 'LONG_GOAL_STEP_NEXT_SCOPE', deadline: '', done: false }
    ]
  }];
  X.data.reminders = [{ id: 'reminder-scope', title: 'REMINDER_SCOPE', time: '09:00', repeat: 'daily', enabled: true }];
  const regularChat = X.aiContext();
  assert(!JSON.stringify(regularChat).includes('LONG_GOAL_SCOPE'), 'zwykły czat nie wysyła celów długoterminowych bez świadomego wyboru obszaru');
  const dayOnly = X.aiContext(['day']);
  assert(dayOnly.interview.mode === 'guided' && dayOnly.areaData.day.goals.some(goal => goal.text === 'GOAL_SCOPE') && !dayOnly.areaData.training
    && !JSON.stringify(dayOnly).includes('LONG_GOAL_SCOPE'), 'wywiad Dzień otrzymuje tylko wybrane dane i pomija cele długoterminowe');
  assert(JSON.stringify(dayOnly).includes('DAY_SCOPE_NOTE') && !JSON.stringify(dayOnly).includes('FOOD_SCOPE') && !JSON.stringify(dayOnly).includes('BUSINESS_SCOPE_TASK') && !JSON.stringify(dayOnly).includes('REMINDER_SCOPE'), 'kontekst obszaru Dzień nie ujawnia nieoznaczonej diety, biznesu ani przypomnień');
  const goalsOnly = X.aiContext(['goals']);
  const selectedLongGoal = goalsOnly.areaData.longTermGoals && goalsOnly.areaData.longTermGoals[0];
  assert(selectedLongGoal && selectedLongGoal.name === 'LONG_GOAL_SCOPE' && selectedLongGoal.status === 'Aktywny'
    && selectedLongGoal.deadline === '2027-03-14' && selectedLongGoal.progress.completedSteps === 1 && selectedLongGoal.progress.totalSteps === 2
    && selectedLongGoal.steps.some(step => step.name === 'LONG_GOAL_STEP_NEXT_SCOPE' && !step.done), 'obszar Cele przekazuje zapisany status, termin, postęp i kamienie milowe');
  assert(Object.keys(goalsOnly.areaData).join(',') === 'longTermGoals' && !JSON.stringify(goalsOnly).includes('FOOD_SCOPE')
    && !JSON.stringify(goalsOnly).includes('BUSINESS_SCOPE_TASK') && !JSON.stringify(goalsOnly).includes('REMINDER_SCOPE'), 'kontekst Cele wysyła wyłącznie wybrane cele długoterminowe');
  const dietOnly = X.aiContext(['diet']);
  assert(dietOnly.areaData.diet.items.some(item => item.name === 'FOOD_SCOPE' && item.amount === '250 g') && dietOnly.areaData.diet.waterLitres === 2 && dietOnly.areaData.diet.dayRating === 4 && dietOnly.areaData.diet.sleep.hours === 8, 'Dieta/Sen przekazuje posiłki, płyny, ocenę jedzenia i sen');
  assert(!JSON.stringify(dietOnly).includes('HEALTH_SCOPE_PAIN') && !JSON.stringify(dietOnly).includes('DAY_SCOPE_NOTE'), 'Dieta/Sen nie wysyła nieoznaczonych pozostałych sekcji');
  const trainingOnly = X.aiContext(['training']);
  assert(trainingOnly.areaData.training.workouts.some(item => item.name === 'TRAINING_SCOPE') && trainingOnly.areaData.training.drillNotes.some(item => item.drill === 'DRILL_SCOPE') && !JSON.stringify(trainingOnly).includes('FOOD_SCOPE'), 'obszar treningu obejmuje zapisy treningowe, ale pomija dietę');
  const businessOnly = X.aiContext(['business']);
  assert(businessOnly.areaData.business.todayTask === 'BUSINESS_SCOPE_TASK' && businessOnly.areaData.business.ideas.some(item => item.name === 'IDEA_SCOPE') && !JSON.stringify(businessOnly).includes('DAY_SCOPE_NOTE'), 'obszar Biznes przekazuje tylko związane z nim dane');
  const healthOnly = X.aiContext(['health']);
  assert(healthOnly.areaData.health.pain === 'HEALTH_SCOPE_PAIN' && healthOnly.areaData.health.injuries.some(item => item.where === 'INJURY_SCOPE') && !JSON.stringify(healthOnly).includes('FOOD_SCOPE'), 'obszar Zdrowie obejmuje wybrany dzień i pomija dietę');
  const compassOnly = X.aiContext(['compass']);
  assert(compassOnly.areaData.compass.direction.goal90 === 'COMPASS_SCOPE' && !JSON.stringify(compassOnly).includes('FOOD_SCOPE'), 'obszar Kompas przekazuje tylko wybrany kierunek');
  const reviewOnly = X.aiContext(['review']);
  assert(reviewOnly.areaData.review.weekOf === interviewDate && reviewOnly.areaData.review.saved.wins === 'REVIEW_WIN_SCOPE' && reviewOnly.areaData.review.saved.nextWeekPriorities === 'REVIEW_PRIORITY_SCOPE', 'obszar Przegląd przekazuje zapisane wygrane, lekcję i priorytety tygodnia');
  assert(!JSON.stringify(reviewOnly).includes('FOOD_SCOPE') && !JSON.stringify(reviewOnly).includes('BUSINESS_SCOPE_TASK'), 'Przegląd nie wysyła nieoznaczonych tematów');
  assert(new TextEncoder().encode(JSON.stringify(X.aiContext(X.AI_REVIEW_AREAS.map(area => area.id)))).byteLength <= 12_000, 'kontekst wywiadu pozostaje poniżej limitu Workera');
  X.state.date = previousDate;
  X.data.reminders = [];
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

  ctx.window.FB = { auth: { currentUser: { getIdToken: async () => 'firebase-test-token' } } };
  let interviewSent;
  ctx.fetch = async (_url, options) => {
    interviewSent = { options };
    return { ok: true, status: 200, json: async () => ({ ok: true, reply: 'Co chcesz omówić najpierw?', actions: [], usage: { estimatedNeurons: 35 } }) };
  };
  X.aiChat.reviewSelection = ['day', 'goals', 'diet'];
  await X.aiStartReview();
  const interviewPayload = JSON.parse(interviewSent.options.body);
  assert(interviewPayload.context.interview.mode === 'guided' && interviewPayload.context.interview.selectedAreas.map(area => area.id).join(',') === 'day,goals,diet', 'rozpoczęcie wywiadu przekazuje wybrany obszar Cele do Workera');
  assert(Object.keys(interviewPayload.context.areaData).join(',') === 'day,longTermGoals,diet'
    && interviewPayload.context.areaData.longTermGoals[0].name === 'LONG_GOAL_SCOPE'
    && interviewPayload.messages[0].content.includes('Zacznijmy krótki wywiad'), 'wywiad wysyła tylko wybrane dane, w tym cele długoterminowe, i rozpoczyna rozmowę');
  X.aiChat.messages = []; X.aiChat.pendingActions = []; X.aiChat.reviewSelection = []; X.aiChat.reviewAreas = null;

  const proposal = { type: 'add_goal', date, text: 'Spokojny trening' };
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

  const priorMessages = X.aiChat.messages.slice();
  const fileText = `Zalecenia operacyjne. ${'Najpierw sprawdź założenia, potem przygotuj krótkie podsumowanie. '.repeat(140)}`;
  const fileBytes = new TextEncoder().encode(fileText).byteLength;
  X.aiChat.attachment = { name: 'zalecenia-agenta.md', text: fileText, bytes: fileBytes };
  let attachmentRequest;
  ctx.fetch = async (url, options) => {
    attachmentRequest = { url, options };
    return { ok: true, status: 200, json: async () => ({ ok: true, reply: 'Plik zawiera zalecenia operacyjne.', actions: [], usage: { estimatedNeurons: 35 } }) };
  };
  await X.aiSendMessage('Oceń te zalecenia.');
  const attachmentPayload = JSON.parse(attachmentRequest.options.body);
  const attachmentPrompt = attachmentPayload.messages[attachmentPayload.messages.length - 2];
  const attachmentBody = attachmentPayload.messages[attachmentPayload.messages.length - 1];
  assert(attachmentPayload.context.assistantAttachment.mode === 'text_file' && attachmentPayload.context.assistantAttachment.fileName === 'zalecenia-agenta.md'
    && attachmentPrompt.content.includes('Oceń te zalecenia.') && attachmentBody.content.includes(fileText), 'asystent wysyła prośbę i pełną treść pliku w osobnych wiadomościach AI');
  assert(X.aiChat.messages.some(message => message.attachmentName === 'zalecenia-agenta.md') && !JSON.stringify(X.aiChat.messages).includes(fileText)
    && !Array.from(storage.values()).some(value => String(value).includes(fileText)) && X.aiChat.attachment === null, 'po udanej analizie pamięta tylko nazwę pliku, a nie zapisuje jego treści');
  X.aiChat.messages = priorMessages;

  X.aiChat.pendingActions = [{ type: 'add_block', date, name: 'Koszykówka', from: '18:00', to: '19:30' }];
  X.ACT.aiApply();
  assert(X.data.days[date].extra.some(block => block.name === 'Koszykówka' && block.from === '18:00' && block.to === '19:30'), 'zatwierdzony trening trafia do planu dnia z godzinami');
  X.aiChat.pendingActions = [{ type: 'add_reminder', title: 'Spakuj torbę', body: 'Przed treningiem', time: '17:00', repeat: 'once', date }];
  X.ACT.aiApply();
  assert(X.data.reminders.some(reminder => reminder.title === 'Spakuj torbę' && reminder.date === date && reminder.time === '17:00' && reminder.enabled), 'zatwierdzone przypomnienie zapisuje datę, godzinę i aktywny stan');

  if (fails) process.exitCode = 1;
  else console.log('\nAI ASSISTANT ALL PASS');
})().catch(error => { console.error(error); process.exitCode = 1; });

// Testy planowania treningów, wersji full/short/emergency i pakietów do odrobienia.
// Uruchom: node testy/workout-plans-test.js
const fs = require('fs'), path = require('path'), vm = require('vm');
const DIR = path.join(__dirname, '..');
const els = {};
const mk = id => {
  const classes = new Set();
  return {
    id, value: '', checked: false, innerHTML: '', textContent: '', dataset: {}, style: {}, offsetWidth: 0,
    classList: {
      toggle(name, force) { if (force === undefined ? !classes.has(name) : force) classes.add(name); else classes.delete(name); },
      add(name) { classes.add(name); }, remove(name) { classes.delete(name); }, contains(name) { return classes.has(name); }
    },
    addEventListener() {}, appendChild() {}, querySelectorAll: () => [], querySelector: () => null,
    focus() {}, click() {}, setAttribute() {}, select() {}, scrollIntoView() {}, remove() {}
  };
};
const getEl = id => (els[id] = els[id] || mk(id));
getEl('drawer').classList.add('hidden');
const store = {};
const ctx = {
  console, localStorage: { getItem: key => (key in store ? store[key] : null), setItem: (key, value) => { store[key] = String(value); }, removeItem: key => { delete store[key]; } },
  alert: message => { ctx.lastAlert = message; }, confirm: () => true, navigator: { onLine: true },
  document: { documentElement: { style: { setProperty() {} }, dataset: {} }, getElementById: getEl, querySelectorAll: () => [], querySelector: () => null, addEventListener() {}, createElement: () => mk('x'), body: mk('body') },
  window: { addEventListener() {}, scrollTo() {} }, setTimeout: () => 1, clearTimeout() {}, setInterval: () => 1, clearInterval() {}, fetch: async () => ({ json: async () => ({ products: [] }) }),
  URL: { createObjectURL() { return 'x'; } }, Blob: function () {}, FileReader: function () {}
};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(DIR, 'produkty.js'), 'utf8') + '\n' + fs.readFileSync(path.join(DIR, 'app.js'), 'utf8') +
  '\n;globalThis.X={data,state,ACT,CHG,DEFAULTS,normalizeWorkoutData,workoutPlanForDate,workoutPackageText,workoutPackageOptions,workoutCalendarBlocks,saveWorkoutPlan,markWorkoutPlanDone,beginWorkoutSession,addWorkoutPackageToSession,screenCialo,blocksFor,todayISO,addDays,dow};', ctx);
const X = ctx.X;
let fails = 0;
const ok = (condition, message) => { console.log((condition ? 'PASS ' : 'FAIL ') + message); if (!condition) fails++; };

const today = X.todayISO(), tomorrow = X.addDays(today, 1);
X.data.workouts = [
  { id: 'w1', name: 'Siła A', ex: 'Przysiad | 3x5 | | | 120' },
  { id: 'w2', name: 'Mobilność', ex: 'Couch stretch | 2x30 | | | 30' }
];
X.data.workoutSchedule = {};
X.data.categories = [{ id: 'training', label: 'Trening', color: '#8b5cf6' }];
X.data.template = [{ id: 'block1', name: 'Siła A', from: '18:00', to: '19:00', area: 'training', days: [X.dow(today)] }];
X.data.days = {};
X.normalizeWorkoutData(X.data);

ok(X.data.workouts[0].ex.includes('Przysiad') && Array.isArray(X.data.workouts[0].shortVariants) && X.data.workouts[0].emergencyEx === '', 'migracja zachowuje stary plan pełny i dodaje puste wersje skróconą/awaryjną');
const calendarPlan = X.workoutPlanForDate(today);
ok(calendarPlan.source === 'calendar' && calendarPlan.calendarBlockKey === 't:block1' && calendarPlan.workoutId === 'w1', 'plan treningu rozpoznaje zgodny blok z kalendarza głównego');
X.state.screen = 'cialo'; X.state.sub.cialo = 'treningi'; X.state.date = today;
let page = X.screenCialo();
ok(page.includes('Treningi') && page.includes('Budowa treningu') && page.includes('workout-mini-calendar') && page.includes('Z kalendarza głównego'), 'pierwsza zakładka ma mini-kalendarz i wybór planu z kalendarza');

const workout = X.data.workouts[0];
X.state.sub.cialo = 'budowa'; X.state.wk = 'w1';
X.ACT.workoutVariantAdd();
const shortA = workout.shortVariants[0]; shortA.ex = 'Pompki | 2x10 | | | 60';
X.ACT.workoutVariantAdd();
const shortB = workout.shortVariants[1]; shortB.ex = 'Wykroki | 2x8 | | | 60';
workout.emergencyEx = 'Deska | 1x30 | | | 30';
X.state.workoutBuilderMode = 'short'; X.state.workoutBuilderVariant = shortA.id;
page = X.screenCialo();
ok(page.includes('Wersje treningu') && page.includes('Skrócony') && page.includes('Zestaw A') && page.includes('Pompki'), 'budowa pozwala układać niezależne ćwiczenia dla zestawów A/B');
getEl('ex-name').value = 'Wyciskanie'; getEl('ex-sets').value = '3'; getEl('ex-reps').value = '8'; getEl('ex-rest').value = '90';
X.ACT.trSave();
ok(shortA.ex.includes('Wyciskanie') && !workout.ex.includes('Wyciskanie'), 'dodane ćwiczenie trafia tylko do wybranego zestawu skróconego');
ok(X.workoutPackageText(workout, 'full').includes('Przysiad') && X.workoutPackageText(workout, 'short', shortB.id).includes('Wykroki') && X.workoutPackageText(workout, 'emergency').includes('Deska'), 'pełny, skrócony i awaryjny pakiet pozostają oddzielne');

X.data.workoutSchedule[tomorrow] = { source: 'manual', calendarBlockKey: '', workoutId: 'w1', format: 'short', variantId: shortB.id, done: false };
X.state.date = tomorrow;
X.beginWorkoutSession({ dataset: { id: 'w1', date: tomorrow, format: 'short', variant: shortB.id } });
ok(X.data.draft.date === tomorrow && X.data.draft.format === 'short' && X.data.draft.variantId === shortB.id && X.data.draft.ex[0].name === 'Wykroki', 'start treningu kopiuje wybrany wariant i datę do aktywnej sesji');
X.data.draft.packagePick = JSON.stringify(['w2', 'full', '']);
X.addWorkoutPackageToSession();
ok(X.data.draft.ex.some(item => item.name === 'Couch stretch') && X.data.draft.extraPackages[0].label.includes('Mobilność'), 'do sesji można dodać pakiet ćwiczeń z innego treningu');

X.data.draft.sets['0-0'] = { kg: 20, reps: 8, done: true };
X.data.draft.start = Date.now() - 60000;
X.ACT.sessFinish();
const finished = X.data.sessions[X.data.sessions.length - 1];
ok(finished.date === tomorrow && finished.format === 'short' && finished.variantId === shortB.id, 'historia zapisuje datę, format i wariant wykonanej sesji');
ok(finished.extraPackages.length === 1 && finished.entries.some(entry => entry.name === 'Couch stretch'), 'historia zachowuje informację o dodatkowym pakiecie');
ok(X.data.workoutSchedule[tomorrow].done === true, 'zakończenie sesji automatycznie odhacza trening danego dnia');

X.state.date = today;
X.markWorkoutPlanDone(today, true);
ok(X.blocksFor(today).find(block => block.id === 'block1').done === true, 'odhaczenie treningu synchronizuje wykonanie z blokiem kalendarza');
X.markWorkoutPlanDone(today, false);
ok(X.blocksFor(today).find(block => block.id === 'block1').done === false, 'cofnięcie odhaczenia wraca też do kalendarza głównego');

if (fails) process.exit(1);
console.log('\nWORKOUT PLANS ALL PASS');

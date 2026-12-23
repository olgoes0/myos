// Testy zakładki Cele: niezależne cele długoterminowe, okresy, statusy i kroki.
// Uruchom: node testy/goals-test.js
const fs = require('fs'), path = require('path'), vm = require('vm');
const DIR = path.join(__dirname, '..');
const today = (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })();
const originalGoals = [{ id: 'daily-goal-1', t: 'Cel dnia — zachować', done: true }];
const existingGoal = {
  id: 'goal-existing', name: 'Przygotować portfolio', area: 'Praca', description: 'Własny opis celu',
  horizon: 'days90', deadline: '2027-02-19', status: 'active', createdAt: '2026-11-21',
  steps: [{ id: 'step-existing', text: 'Wybrać projekty', deadline: '', done: false }]
};
const existingWorkout = { id: 'workout-keep', name: 'Nie zmieniaj treningu', ex: 'Przysiad | 3x5' };
const store = { 'lifeos.v1': JSON.stringify({
  v: 7, koszSchemaVersion: 1, template: [], categories: [], days: { [today]: { goals: originalGoals } },
  longTermGoals: [existingGoal], workouts: [existingWorkout], sessions: [], reminders: []
}) };
const values = {}, elements = {};
const makeElement = id => ({
  id, innerHTML: '', textContent: '', value: '', checked: false, dataset: {}, style: {},
  classList: { toggle() {}, add() {}, remove() {}, contains: () => true },
  click() {}, remove() {}, appendChild() {}, setAttribute() {}, focus() {}, select() {},
  querySelectorAll: () => [], querySelector: () => null
});
const document = {
  documentElement: { style: { setProperty() {}, colorScheme: '' }, dataset: {} },
  getElementById: id => values[id] || (elements[id] || (elements[id] = makeElement(id))),
  querySelectorAll: () => [], querySelector: () => null, addEventListener() {},
  createElement: () => makeElement('created'), body: { appendChild() {} }
};
const context = {
  console: { log() {}, warn() {}, error: console.error }, document,
  localStorage: { getItem: key => store[key] ?? null, setItem: (key, value) => store[key] = String(value), removeItem: key => delete store[key] },
  alert: message => alerts.push(message), confirm: () => true, navigator: { onLine: true }, window: { scrollTo() {} },
  setTimeout: () => 1, clearTimeout() {}, setInterval: () => 1, clearInterval() {},
  URL: { createObjectURL: () => 'blob:test' }, Blob: function () {}, FileReader: function () {}
};
const alerts = [];
vm.createContext(context);
vm.runInContext(fs.readFileSync(path.join(DIR, 'produkty.js'), 'utf8') + '\n' + fs.readFileSync(path.join(DIR, 'app.js'), 'utf8') +
  '\n;globalThis.T={data:()=>data,DEFAULTS,load,ACT,CHG,state,screenCele,screenDzis,screenTydzien,blocksFor,openGoalPlanStep,addDays,mondayOf,longGoalHorizonDeadline,compareLongGoals,normalizeLongTermGoals};', context);
const T = context.T;
const pageHtml = fs.readFileSync(path.join(DIR, 'index.html'), 'utf8');
const appSource = fs.readFileSync(path.join(DIR, 'app.js'), 'utf8');
let fails = 0;
const assert = (condition, message) => { console.log((condition ? 'PASS ' : 'FAIL ') + message); if (!condition) fails++; };

assert(pageHtml.includes('data-to="cele"') && pageHtml.includes('>Cele</span>') && appSource.includes('cele: screenCele'), 'Cele są dostępne jako osobny ekran w głównej nawigacji');
assert(Array.isArray(T.DEFAULTS().longTermGoals) && T.DEFAULTS().longTermGoals.length === 0, 'nowe dane mają osobną, pustą kolekcję celów długoterminowych');
assert(T.data().longTermGoals[0].id === existingGoal.id && T.data().longTermGoals[0].steps[0].id === 'step-existing', 'załadowane cele i ich kroki zachowują identyfikatory');
assert(T.data().days[today].goals[0].id === 'daily-goal-1' && T.data().days[today].goals[0].t === originalGoals[0].t, 'istniejący cel dnia pozostaje nienaruszony i osobny');
assert(T.data().workouts[0].id === existingWorkout.id, 'inne dane aplikacji nie są zmieniane przez migrację celów');
assert(T.longGoalHorizonDeadline('week', '2026-11-21') === '2026-11-28', 'horyzont tygodnia wylicza termin za 7 dni');
assert(T.longGoalHorizonDeadline('month', '2026-01-31') === '2026-02-28', 'horyzont miesiąca poprawnie obsługuje koniec miesiąca');
assert(T.longGoalHorizonDeadline('days90', '2026-11-21') === '2027-02-19', 'horyzont 90 dni wylicza konkretną datę');
assert(T.longGoalHorizonDeadline('year', '2024-02-29') === '2025-02-28', 'horyzont roku poprawnie obsługuje rok przestępny');
const dueSoon = { name: 'Najbliższy', deadline: '2027-01-10', area: 'Zdrowie', horizon: 'days90' };
const dueLater = { name: 'Dalszy', deadline: '2027-03-10', area: 'Praca', horizon: 'year' };
const noDeadline = { name: 'Bez terminu', deadline: '', area: '', horizon: 'none' };
assert(T.compareLongGoals(dueSoon, dueLater, 'deadline', 'asc') < 0 && T.compareLongGoals(dueSoon, dueLater, 'deadline', 'desc') > 0,
  'sortowanie po terminie zmienia kolejność od najbliższego do najdalszego');
assert(T.compareLongGoals(noDeadline, dueLater, 'deadline', 'asc') > 0, 'cele bez deadline’u zostają na końcu listy terminów');
assert(T.compareLongGoals(dueLater, dueSoon, 'area', 'asc') < 0, 'obszar/kategoria sortuje alfabetycznie w kolumnie statusu');
assert(T.compareLongGoals(dueSoon, dueLater, 'horizon', 'asc') < 0, 'horyzont sortuje od krótszego do dłuższego');
assert(T.compareLongGoals({ name: 'Ala' }, { name: 'Zenon' }, 'name', 'desc') > 0, 'nazwa celu sortuje w obu kierunkach');

T.state.screen = 'cele';
let html = T.screenCele();
assert(html.includes('class="long-goal-board"') && html.includes('long-goal-column-active') && html.includes('long-goal-column-planned')
  && html.includes('long-goal-column-paused') && html.includes('long-goal-column-completed'), 'cele są wyświetlane w kolumnach według czterech statusów');
assert(html.includes('data-chg="longGoalFilter"') && html.includes('Okres / termin') && html.includes('Obszar / kategoria') && html.includes('Status / kolumny')
  && html.includes('longGoalSortBy') && html.includes('longGoalSortDirection'), 'widok filtruje i sortuje według okresu, obszaru i statusu');
assert(pageHtml.includes('@media(max-width:1100px){.long-goal-board{grid-template-columns:repeat(2,minmax(0,1fr))}}')
  && pageHtml.includes('@media(max-width:640px){.long-goal-board{grid-template-columns:1fr}'), 'tablica układa się w dwie kolumny na mniejszych ekranach i w jedną na telefonach');
assert(html.includes('Przygotować portfolio') && html.includes('Mniejsze kroki'), 'zapisany cel renderuje opis i mniejsze kroki');

T.ACT.longGoalNew();
values.longGoalName = { value: 'Przebiec półmaraton' };
values.longGoalArea = { value: 'Zdrowie' };
values.longGoalDescription = { value: '' };
values.longGoalHorizon = { value: 'days90' };
values.longGoalStatus = { value: 'planned' };
values.longGoalDeadline = { value: '' };
T.ACT.longGoalSave({ dataset: { id: '' } });
const created = T.data().longTermGoals.find(goal => goal.name === 'Przebiec półmaraton');
assert(created && created.status === 'planned' && created.area === 'Zdrowie', 'nowy cel zapisuje nazwę, obszar i status planowany');
assert(created && created.horizon === 'days90' && created.deadline === T.longGoalHorizonDeadline('days90', today), 'wybrany horyzont zapisuje także konkretny termin');
assert(created && created.description === '' && created.steps.length === 0, 'opis, termin własny i kroki nie są obowiązkowe');
assert(T.data().days[today].goals[0].id === 'daily-goal-1' && T.data().workouts[0].id === existingWorkout.id, 'zapis celu nie miesza go z zadaniami dnia ani nie zmienia treningów');
T.ACT.longGoalNew();
values.longGoalName = { value: 'Cel bez deadline’u' };
values.longGoalArea = { value: '' };
values.longGoalDescription = { value: '' };
values.longGoalHorizon = { value: 'none' };
values.longGoalStatus = { value: 'planned' };
values.longGoalDeadline = { value: '' };
T.ACT.longGoalSave({ dataset: { id: '' } });
const noDeadlineGoal = T.data().longTermGoals.find(goal => goal.name === 'Cel bez deadline’u');
assert(noDeadlineGoal && noDeadlineGoal.deadline === '' && noDeadlineGoal.description === '' && noDeadlineGoal.area === '', 'termin, opis i obszar można zostawić puste');
if (noDeadlineGoal) T.ACT.longGoalDelete({ dataset: { id: noDeadlineGoal.id } });

const stepTextId = `longGoalStepText-${created.id}`, stepDateId = `longGoalStepDeadline-${created.id}`;
values[stepTextId] = { value: 'Ułożyć plan przygotowań' };
values[stepDateId] = { value: '2027-01-15' };
T.ACT.longGoalStepAdd({ dataset: { goalId: created.id } });
assert(created.steps.length === 1 && created.steps[0].text === 'Ułożyć plan przygotowań' && created.steps[0].deadline === '2027-01-15', 'krok celu zapisuje treść i opcjonalny termin');
const step = created.steps[0];
T.CHG.longGoalStepDone({ dataset: { goalId: created.id, stepId: step.id }, checked: true });
assert(step.done === true && T.screenCele().includes('1 / 1 ukończone'), 'ukończenie kroku aktualizuje postęp celu');
T.ACT.longGoalStepEdit({ dataset: { goalId: created.id, stepId: step.id } });
values.longGoalStepEditText = { value: 'Ułożyć plan i kalendarz przygotowań' };
values.longGoalStepEditDeadline = { value: '' };
T.ACT.longGoalStepSave({ dataset: { goalId: created.id, stepId: step.id } });
assert(step.text === 'Ułożyć plan i kalendarz przygotowań' && step.deadline === '' && step.done, 'krok można edytować i usunąć z niego termin bez cofania postępu');

T.CHG.longGoalFilter({ dataset: { f: 'status' }, value: 'planned' });
assert(T.screenCele().includes('Przebiec półmaraton') && !T.screenCele().includes('Przygotować portfolio'), 'filtr statusu pokazuje wyłącznie cele planowane');
T.CHG.longGoalFilter({ dataset: { f: 'period' }, value: 'days90' });
T.CHG.longGoalFilter({ dataset: { f: 'area' }, value: 'Zdrowie' });
assert(T.screenCele().includes('Przebiec półmaraton'), 'filtry okresu i obszaru można łączyć');
T.CHG.longGoalSort({ dataset: { f: 'by' }, value: 'area' });
assert(T.state.longGoalSort.by === 'area' && T.screenCele().includes('A–Z'), 'sortowanie można przełączyć na obszar/kategorię');
T.CHG.longGoalSort({ dataset: { f: 'direction' }, value: 'desc' });
assert(T.state.longGoalSort.direction === 'desc' && T.screenCele().includes('Z–A'), 'kolejność sortowania można odwrócić');
T.ACT.longGoalFilterReset();
assert(T.state.longGoalFilters.period === 'all' && T.state.longGoalFilters.area === 'all' && T.state.longGoalFilters.status === 'all', 'przycisk resetuje wszystkie filtry');

T.ACT.longGoalStatus({ dataset: { id: created.id, status: 'active' } });
assert(created.status === 'active' && T.screenCele().includes('Przebiec półmaraton'), 'cel można aktywować i trafia do osobnej sekcji aktywnych');
T.ACT.longGoalStatus({ dataset: { id: created.id, status: 'paused' } });
assert(created.status === 'paused' && created.steps.length === 1 && T.screenCele().includes('long-goal-column-paused')
  && T.screenCele().includes('Wstrzymane'), 'cel można wstrzymać bez utraty kroków i trafia do właściwej kolumny');
T.ACT.longGoalStatus({ dataset: { id: created.id, status: 'completed' } });
assert(created.status === 'completed' && created.steps.length === 1, 'cel można ukończyć, zachowując kamienie milowe');

T.ACT.longGoalEdit({ dataset: { id: created.id } });
values.longGoalName = { value: 'Pobiec półmaraton' };
values.longGoalArea = { value: 'Zdrowie' };
values.longGoalDescription = { value: 'Start jesienią' };
values.longGoalHorizon = { value: 'custom' };
values.longGoalStatus = { value: 'active' };
values.longGoalDeadline = { value: '2027-10-01' };
T.ACT.longGoalSave({ dataset: { id: created.id } });
const edited = T.data().longTermGoals.find(goal => goal.id === created.id);
assert(edited.name === 'Pobiec półmaraton' && edited.description === 'Start jesienią' && edited.deadline === '2027-10-01' && edited.steps.length === 1, 'edycja aktualizuje cel, własny deadline i zachowuje kroki');

T.ACT.longGoalDelete({ dataset: { id: created.id } });
assert(!T.data().longTermGoals.some(goal => goal.id === created.id), 'cel można usunąć bez ruszania pozostałych kolekcji');

T.state.screen = 'dzis';
const planWeekStart = T.mondayOf(today), planWeekEnd = T.addDays(planWeekStart, 6);
const planDate = today < planWeekEnd ? T.addDays(today, 1) : today;
T.data().longTermGoals.push({ id: 'goal-not-active', name: 'Cel nieaktywny', status: 'planned', steps: [] });
T.openGoalPlanStep(today, existingGoal.id);
const planForm = elements.sheetBox.innerHTML;
assert(planForm.includes('Aktywny cel') && planForm.includes(existingGoal.name) && !planForm.includes('Cel nieaktywny')
  && planForm.includes(`min="${planWeekStart}" max="${planWeekEnd}"`), 'plan kroku pozwala wybrać tylko aktywny cel i dzień z bieżącego tygodnia');
T.data().longTermGoals = T.data().longTermGoals.filter(goal => goal.id !== 'goal-not-active');
values.goalPlanStepGoal = { value: existingGoal.id };
values.goalPlanStepText = { value: 'Przygotować listę projektów' };
values.goalPlanStepDate = { value: planDate };
T.ACT.goalPlanStepAdd({ dataset: { weekStart: planWeekStart, returnScreen: 'dzis' } });
const persistedGoal = T.data().longTermGoals.find(goal => goal.id === existingGoal.id);
const scheduledStep = persistedGoal.steps.find(step => step.planDate === planDate);
const scheduledBlock = T.blocksFor(planDate).find(block => block.kind === 'g' && block.goalStepId === (scheduledStep && scheduledStep.id));
assert(scheduledStep && scheduledStep.text === 'Przygotować listę projektów' && scheduledBlock && scheduledBlock.goalName === existingGoal.name,
  'krok zostaje zapisany przy celu i trafia do planu jako powiązany element');
assert(T.screenDzis().includes('Przygotować listę projektów') && T.screenDzis().includes(`Cel: ${existingGoal.name}`), 'plan dnia pokazuje nazwę celu, do którego prowadzi krok');
assert(T.screenTydzien().includes('Przygotować listę projektów') && T.screenTydzien().includes(`Cel: ${existingGoal.name}`), 'plan tygodnia pokazuje krok i powiązany cel');
T.ACT.blockToggle({ dataset: { s: planDate, k: 'g', id: scheduledStep.id } });
assert(scheduledStep.done && T.blocksFor(planDate).find(block => block.kind === 'g' && block.id === scheduledStep.id).done,
  'odhaczenie kroku w planie aktualizuje postęp tego samego kroku w celu');
T.ACT.goalPlanStepEdit({ dataset: { goalId: existingGoal.id, stepId: scheduledStep.id } });
assert(T.state.screen === 'cele' && T.screenCele().includes('longGoalStepEditPlanDate') && T.screenCele().includes(planDate), 'krok z planu można otworzyć i edytować w zakładce Cele');
T.ACT.longGoalStepCancel();
const saved = JSON.parse(store['lifeos.v1']);
assert(saved.longTermGoals.some(goal => goal.id === existingGoal.id && goal.steps.some(step => step.planDate === planDate)), 'data planu kroku zapisuje się razem z celem');
assert(T.load().longTermGoals.some(goal => goal.id === existingGoal.id && goal.steps.some(step => step.planDate === planDate)), 'zaplanowany dzień kroku pozostaje po ponownym wczytaniu danych');
assert(saved.days[today].goals[0].id === 'daily-goal-1' && saved.workouts[0].id === existingWorkout.id, 'trwały zapis nadal zawiera oryginalne cele dnia i treningi');

const withoutLongTermGoals = JSON.parse(JSON.stringify({ v: 7, template: [], days: { [today]: { goals: originalGoals } }, workouts: [existingWorkout], sessions: [] }));
store['lifeos.v1'] = JSON.stringify(withoutLongTermGoals);
const oldData = T.load();
assert(Array.isArray(oldData.longTermGoals) && oldData.longTermGoals.length === 0, 'stare dane bez kolekcji celów migrują do pustej listy');
assert(oldData.days[today].goals[0].id === 'daily-goal-1' && oldData.workouts[0].id === 'workout-keep', 'migracja zachowuje codzienne cele i pozostałe istniejące dane');

console.log(fails ? `\n${fails} FAIL` : '\nGOALS TEST ALL PASS');
process.exit(fails ? 1 : 0);

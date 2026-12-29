// Test dymny: renderuje wszystkie ekrany i sprawdza kluczowe zachowania Life OS (uruchom: node testy/smoke-v6.js)
const fs = require('fs'), path = require('path'), vm = require('vm');
const DIR = path.join(__dirname, '..');
const els = {};
const mk = id => {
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
const getEl = id => (els[id] = els[id] || mk(id));
const ctx = {
  console, localStorage: { getItem: () => null, setItem() {} }, alert: () => {}, confirm: () => true, navigator: {},
  document: { documentElement: { style: { setProperty() {} }, dataset: {} }, getElementById: getEl, querySelectorAll: () => [], querySelector: () => null, addEventListener() {}, createElement: () => mk('x'), body: mk('b') },
  window: { addEventListener() {}, scrollTo() {} }, setTimeout: () => 0, clearTimeout: () => {}, setInterval: () => 1, clearInterval() {}, fetch: async () => ({ json: async () => ({ products: [] }) }),
  URL: { createObjectURL() { return 'x'; } }, Blob: function () {}, FileReader: function () {}
};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(DIR, 'produkty.js'), 'utf8') + '\n' + fs.readFileSync(path.join(DIR, 'app.js'), 'utf8') +
  '\n;globalThis.X={data,ACT,CHG,state,render,day,todayISO,dietaDzis,koszPomiary,koszDrille,koszHala,koszDziennik,koszMapaRzutow,screenKosz,cialoTrening,streaks,THEMES,parseEx,shotFields,readShot,shotMapDraft,shotMapFilter,shotMapSvg,shotMapRecordTotals,shotMapHeatColor,shotMapPercent,SHOT_MAP_ZONES,normalizeShotMapZones,shotMapSaveSession,extraTotals,dayItems,fluidMl,dayMeals,weekSummary,dayComplete,minimumComplete,passDayStatus,passMainOptions,passCard,areaSelect,areaLabel,isSchoolArea,isTrainingArea,screenDzis};', ctx);
const X = ctx.X;
let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const run = (name, fn) => { try { fn(); ok(true, name); } catch (e) { ok(false, name + ' – ' + e.message); } };

run('ekrany renderują się bez błędu', () => {
  for (const sc of ['dzis', 'tydzien', 'cele', 'przypomnienia', 'asystent', 'kosz', 'cialo', 'dieta', 'biznes', 'kompas', 'przeglad', 'ustaw', 'motywacja']) {
    X.state.screen = sc; X.render();
  }
  for (const sub of ['drille', 'hala', 'dziennik', 'rzuty']) { X.state.screen = 'kosz'; X.state.sub.kosz = sub; X.render(); }
  for (const sub of ['dzis', 'kalk', 'baza', 'waga']) { X.state.screen = 'dieta'; X.state.sub.dieta = sub; X.render(); }
  for (const sub of ['trening', 'rutyna']) { X.state.screen = 'cialo'; X.state.sub.cialo = sub; X.render(); }
});

run('seria: płomień to SVG, nie emoji', () => {
  X.state.screen = 'dzis'; X.render();
  const html = getEl('app').innerHTML;
  ok(html.includes('<svg') && html.includes('class="flame-icon"') && html.includes('linearGradient'), '  warstwowa ikona płomienia SVG na ekranie Dziś');
  ok(!html.includes('🔥'), '  brak emoji 🔥');
  ok(!html.includes('treningi siłowe'), '  brak licznika „treningi siłowe”');
});

run('rzuty: cztery liczniki zamiast checkboxów', () => {
  const f = X.shotFields({ date: '2026-10-25', drill: 'x', made: '', att: '', cat: { front: 2, airball: 1 } });
  ok(f.includes('name="cat_front"') && f.includes('name="cat_back"') && f.includes('name="cat_swish"') && f.includes('name="cat_airball"'), '  są 4 pola Front/Back/Swish/Airball');
  ok(!f.includes('type="checkbox"'), '  brak checkboxów');
  ok(f.includes('value="2"') && f.includes('value="1"'), '  wartości liczników z zapisu');
  ok(f.includes('Wskazówka') || f.includes('Cue (wskazówka)'), '  cue opisane po ludzku');
});

run('Kosz: Drille, Plan, Dziennik i Mapa rzutów', () => {
  X.state.screen = 'kosz'; X.state.sub.kosz = 'drille'; X.render();
  const html = getEl('app').innerHTML;
  ok(html.includes('Wybierz kategorię') && html.includes('Kategorie'), '  biblioteka drillów i zarządzanie kategoriami');
  ok(html.includes('Plan hali') && html.includes('Dziennik') && html.includes('Mapa rzutów'), '  plan, dziennik i mapa są zakładkami');
  ok(!html.includes('Priorytety') && !html.includes('Diagnoza') && !html.includes('Pomiary'), '  stare sekcje Kosza nie są pokazywane');
});

run('płomień i seria: liczą się potwierdzone kroki, nie minimum', () => {
  const today = X.todayISO(), yesterday = vm.runInContext(`addDays('${X.todayISO()}', -1)`, ctx);
  X.data.days = {
    [yesterday]: { pass: { mainKey: 'custom', mainText: 'Krok główny', mainDone: true } },
    [today]: { pass: { rescueText: 'Krok ratunkowy', rescueDone: true }, min: { a: true, b: true, c: true } }
  };
  X.data.minimum = [{ id: 'a', label: 'a' }, { id: 'b', label: 'b' }, { id: 'c', label: 'c' }];
  X.state.date = today;
  ok(X.streaks().cur === 2, '  dwa dni z potwierdzonymi krokami liczą się osobno: ' + X.streaks().cur);
  X.data.days[today].pass.rescueDone = false;
  X.data.days[today].manualComplete = true;
  ok(X.streaks().cur === 1, '  dziś bez potwierdzonego kroku nie dodaje dnia, mimo minimum i starego ręcznego statusu');
  ok(X.minimumComplete(today), '  lista minimum nadal ma własny, niezależny licznik');
});

run('ćwiczenie: ciężar w planie i w formacie', () => {
  const ex = X.parseEx('Wyskok | 4x6 | 3-1-1 | https://x.pl | 120 | 62,5');
  ok(ex[0].kg === 62.5 && ex[0].sets === 4 && ex[0].rest === 120, '  parseEx czyta kg (przecinek też)');
  ok(X.parseEx('Pompki | 3x12 | | | 60')[0].kg === null, '  bez kg = null');
});

run('dieta: błonnik, cukry, nasycone, sól – sumy i brak danych', () => {
  const items = [{ fib: 4, sug: 1, sat: 2, salt: 0.5 }, { kcal: 100 }];
  const t = X.extraTotals(items);
  ok(t.fib === 4 && t.sug === 1 && t.sat === 2 && t.salt === 0.5, '  sumy z pozycji z danymi');
  ok(t.missing === 1, '  jedna pozycja bez danych');
  ok(X.extraTotals([{ kcal: 1 }]).fib === null, '  brak danych = null (nie 0)');
});

run('dieta: dane dodatkowe w dzienniku i w karcie', () => {
  X.state.screen = 'dieta'; X.state.sub.dieta = 'dzis'; X.state.date = X.todayISO();
  X.day(X.todayISO()).diet.meals = { x: [{ id: '1', name: 'Test', g: 100, kcal: 100, p: 1, c: 1, f: 1, src: 'baza', raw: 'test', fib: 3, sug: 2, sat: 1, salt: 0.2 }] };
  const h = X.dietaDzis();
  ok(h.includes('Błonnik') && h.includes('Cukry') && h.includes('Sól') && h.includes('Tłuszcz nasycony'), '  karta „Pozostałe składniki” pokazuje 4 składniki');
  ok(h.includes('Brak danych') || h.includes('Dane są'), '  informacja o brakach jest');
});

run('AI: prompt zawiera nowe składniki', () => {
  const p = ctx.X ? vm.runInContext('aiPrompt("test")', ctx) : '';
  ok(p.includes('fiber') && p.includes('salt') && p.includes('satfat'), '  prompt pyta o błonnik i sól');
});

run('płyny i posiłki: kluczowe funkcje działają', () => {
  X.state.date = X.todayISO();
  ok(typeof X.fluidMl === 'function' && typeof X.dayMeals === 'function', '  funkcje płynów i posiłków są dostępne');
});

run('statystyki: okresy i dane z dni z wpisami', () => {
  const y = X.todayISO();
  X.day(y).diet.meals = { sniadanie: [{ id: '1', name: 'Owsianka', g: 100, kcal: 350, p: 12, c: 60, f: 6, src: 'baza', fib: 8, sug: 2, sat: 1, salt: 0.1 }], plyny: [{ id: '2', name: 'Woda', g: 500, vol: 500, kcal: 0, p: 0, c: 0, f: 0, src: 'baza' }] };
  for (const mode of ['dzien', 'tyd', 'mies', 'rok', 'wl']) {
    vm.runInContext(`statP().mode = '${mode}'; statP().n = 2; statP().unit = 'tyg';`, ctx);
    const h = vm.runInContext('dietaStaty()', ctx);
    ok(h.includes('Okres:') && h.includes('Kalorie') && h.includes('Napoje w okresie'), '  okres ' + mode + ' renderuje tabele i napoje');
  }
  vm.runInContext(`statP().mode = 'tyd';`, ctx);
  const h = vm.runInContext('dietaStaty()', ctx);
  ok(h.includes('Błonnik') && h.includes('Sól') && h.includes('Woda'), '  błonnik, sól i woda w tabeli');
  ok(vm.runInContext('statDays().length', ctx) === 7, '  tydzień = 7 dni');
  ok(vm.runInContext("statP().mode='wl'; statP().n=2; statP().unit='tyg'; statDays().length", ctx) === 14, '  własne 2 tygodnie = 14 dni');
});

run('rzuty: Non-swish w formularzu', () => {
  const f = X.shotFields({ date: '2026-10-25', drill: 'x', made: '', att: '', cat: { nonswish: 3 } });
  ok(f.includes('name="cat_nonswish"') && f.includes('Non-swish'), '  pole Non-swish jest');
  ok(f.indexOf('cat_swish') < f.indexOf('cat_nonswish') && f.indexOf('cat_nonswish') < f.indexOf('cat_airball'), '  kolejność: Swish, Non-swish, Airball');
  ok(f.includes('flex:1 1 0') && f.includes('flex:0 0 44px'), '  układ z elastycznym polem i stałymi przyciskami');
});

run('posiłki: lista rodzajów i brak starej średniej w Dziś', () => {
  const h = X.dietaDzis();
  ok(h.includes('<option>Śniadanie</option>') && h.includes('<option>Kolacja</option>') && h.includes('mealPreset'), '  lista rodzajów posiłku w Dziś');
  ok(!h.includes('Średnio z ostatnich'), '  stara średnia usunięta z Dziś');
});

run('rzuty: statystyki i wykres dla drilla i okresu', () => {
  const y = X.todayISO();
  X.data.shots = [
    { id: 's1', ts: 1, date: y, drill: 'Catch and Shoot 3', made: 4, att: 10, cat: { front: 2, nonswish: 1 } },
    { id: 's2', ts: 2, date: y, drill: 'Catch and Shoot 3', made: 6, att: 10, cat: {} },
    { id: 's3', ts: 3, date: y, drill: 'Layup', made: 9, att: 10, cat: {} }
  ];
  X.state.chartDrill = 'Catch and Shoot 3';
  vm.runInContext("shotP().mode = 'mies'; shotP().y = 'made';", ctx);
  const h = vm.runInContext('shotStatsCard()', ctx);
  ok(h.includes('<svg') && h.includes('oddane rzuty (suma)'), '  wykres z opisami osi');
  ok(h.includes('50%') && !h.includes('90%'), '  statystyki tylko dla wybranego drilla (50%, nie Layup 90%)');
  ok(h.includes('Non-swish'), '  kategorie zawierają Non-swish');
  vm.runInContext("shotP().mode = 'tyd';", ctx);
  X.state.chartDrill = '__all';
  const h2 = vm.runInContext('shotStatsCard()', ctx);
  ok(h2.includes('wszystkie drille') && h2.includes('oddane'), '  opcja „wszystkie drille” działa');
  const f = X.shotFields({ date: y, drill: 'Pull-up 3', made: '', att: '', cat: {} });
  ok(f.includes('>Drill<') && !f.includes('>Dryl<'), '  etykieta „Drill”');
  ok(f.includes('Catch and Shoot Midrange') && f.includes('wybierz kategorię'), '  lista głównych kategorii');
  ok(f.includes('placeholder="albo wpisz własny drill"'), '  pole na własny drill');
});

run('shot map: compact labels, natural shot zones and wider court', () => {
  const ids = ['layups', 'paint', 'free_throw', 'corner3_left', 'corner3_right', 'mid_corner_left', 'mid_corner_right', 'mid_wing_left', 'mid_top', 'mid_wing_right', 'wing3_left', 'top3', 'wing3_right'];
  ok(JSON.stringify(X.SHOT_MAP_ZONES.map(zone => zone.id)) === JSON.stringify(ids), '  pełny zestaw 13 stref');
  const labels = Object.fromEntries(X.SHOT_MAP_ZONES.map(zone => [zone.id, zone.label]));
  ok(labels.layups === 'Layups' && labels.paint === 'Paint' && labels.free_throw === 'Free Throw' && labels.top3 === 'Top of the Key 3', '  angielskie nazwy obręczy, paint, free throw i top of the key');
  const zones = Object.fromEntries(X.SHOT_MAP_ZONES.map(zone => [zone.id, zone]));
  ok(zones.corner3_left.w <= 74 && zones.corner3_right.w <= 74 && zones.wing3_left.w <= 84 && zones.wing3_right.w <= 84 && X.SHOT_MAP_ZONES.every(zone => zone.h <= 40), '  obramówki są lekkie, krótsze i dopasowane do etykiet');
  ok(zones.corner3_left.x <= 50 && zones.mid_corner_left.x > zones.corner3_left.x && zones.mid_corner_left.x < zones.mid_wing_left.x && zones.mid_corner_left.y <= 130, '  mid-corner jest cofnięty w stronę narożnika, pomiędzy corner 3 i wing');
  const hoopDistance = zone => Math.hypot(zone.x - 370, zone.y - 84);
  ok(['mid_corner_left', 'mid_wing_left', 'mid_top'].every(id => hoopDistance(zones[id]) < 333) && ['wing3_left', 'top3'].every(id => hoopDistance(zones[id]) > 333) && Math.abs(hoopDistance(zones.wing3_left) - hoopDistance(zones.top3)) < 30, '  middies są wewnątrz łuku, a trójki są lekko za nim');
  const inBounds = X.SHOT_MAP_ZONES.every(zone => zone.x - zone.w / 2 >= 10 && zone.x + zone.w / 2 <= 730 && zone.y - zone.h / 2 >= 10 && zone.y + zone.h / 2 <= 670);
  ok(inBounds, '  wszystkie 13 ramek mieszczą się w boisku');
  ok(zones.mid_top.y < zones.top3.y && zones.mid_wing_left.y < zones.wing3_left.y, '  middy są przesunięte bliżej kosza niż strefy 3PT');
  ok(zones.wing3_left.x < zones.mid_wing_left.x && zones.wing3_right.x > zones.mid_wing_right.x, '  skrzydła 3PT są przesunięte na boki jak w zaznaczonym miejscu');
  const overlaps = X.SHOT_MAP_ZONES.some((zone, index) => X.SHOT_MAP_ZONES.slice(index + 1).some(other =>
    Math.abs(zone.x - other.x) < (zone.w + other.w) / 2 && Math.abs(zone.y - other.y) < (zone.h + other.h) / 2));
  ok(!overlaps, '  małe kafelki stref nie nachodzą na siebie');
  const mapSvg = X.shotMapSvg(X.shotMapFilter(), X.shotMapDraft());
  ok(mapSvg.includes('viewBox="0 0 740 680"') && mapSvg.includes('C97 329 227 422 370 422C513 422 643 329 690 192'), '  court jest większy, a łuk 3PT biegnie naturalnie od narożników');
  ok(!mapSvg.includes('shot-map-zone-boundaries') && !mapSvg.includes('M208 202L10 346'), '  nie ma linii stref wychodzących poza boisko');
  const migrated = X.normalizeShotMapZones({ rim: { made: 1, att: 2 }, paint_left: { made: 2, att: 4 }, paint_right: { made: 3, att: 5 }, short_left: { made: 1, att: 3 }, mid_center: { made: 2, att: 4 } });
  ok(migrated.layups.made === 1 && migrated.paint.made === 5 && migrated.mid_corner_left.made === 1 && migrated.mid_top.att === 4, '  stare wpisy łączą się z nowym układem bez utraty wyników');
});

run('Kosz: klikalna mapa skuteczności i agregacja statystyk stref', () => {
  const y = X.todayISO();
  X.data.shots = [{ id: 'legacy-shot', ts: 0, date: y, drill: 'Catch and Shoot 3', made: 10, att: 10 }];
  X.data.shotMapSessions = [
    { id: 'map-1', ts: 1, date: y, drill: 'Catch and Shoot 3', made: 6, att: 15, zones: { top3: { made: 4, att: 10 }, layups: { made: 2, att: 5 } } },
    { id: 'map-2', ts: 2, date: y, drill: 'Layup', made: 8, att: 10, zones: { layups: { made: 8, att: 10 } } }
  ];
  X.state.shotMapDraft = { date: y, drill: 'Catch and Shoot 3', zones: { top3: { made: 2, att: 4 } }, zoneInputs: {}, selectedZone: 'top3', note: '', editingId: '' };
  vm.runInContext("shotP().mode = 'all';", ctx);
  let stats = X.shotMapFilter();
  ok(stats.shots.length === 1 && stats.made === 6 && stats.att === 15, '  filtr drill/okres ogranicza statystyki całej sesji');
  ok(stats.zones.top3.made === 4 && stats.zones.top3.att === 10 && stats.zones.layups.made === 2, '  sumuje osobno trafione i oddane dla każdej strefy');
  const svg = X.shotMapSvg(stats, X.shotMapDraft());
  ok(svg.includes('data-act="shotMapZonePick"') && svg.includes('data-zone="top3"') && svg.includes('2/4') && !svg.includes('wpis'), '  strefy na boisku są klikalne i pokazują szkic treningu');
  const html = X.koszMapaRzutow();
  ok(html.includes('Data treningu') && html.includes('Trening / drill') && html.includes('Zapisz trening rzutowy') && html.includes('Szczegółowe statystyki każdej strefy'), '  ekran zawiera formularz, heatmapę i tabelę stref');
  const total = X.shotMapRecordTotals({ zones: X.shotMapDraft().zones });
  ok(total.made === 2 && total.att === 4 && X.shotMapPercent(4, 10) === '40.0%', '  liczy sumę szkicu i procent strefy');
  X.shotMapDraft().drill = '';
  stats = X.shotMapFilter();
  ok(stats.shots.length === 2 && stats.att === 25 && stats.zones.layups.att === 15, '  puste pole drill pokazuje sumę wszystkich drillów');
  X.state.screen = 'kosz'; X.state.sub.kosz = 'rzuty'; X.render();
  ok(getEl('app').innerHTML.includes('Mapa rzutów') && getEl('app').innerHTML.includes('shot-map-court'), '  nowa zakładka jest dostępna w Koszu');
  ok(getEl('app').classList.contains('wide') && getEl('app').classList.contains('shot-map-view'), '  mapa przełącza ekran na układ pełnej szerokości');
  const pageHtml = fs.readFileSync(path.join(DIR, 'index.html'), 'utf8');
  ok(pageHtml.includes('main.shot-map-view{max-width:none}') && pageHtml.includes('grid-template-columns:minmax(240px,280px) minmax(0,1fr)') && pageHtml.includes('.shot-map-court-wrap{max-width:1280px') && pageHtml.includes('.shot-map-court{display:block;width:100%;height:auto;'), '  boisko rośnie proporcjonalnie i wykorzystuje większą szerokość PC');
});

run('kategorie bloków: własne stałe i tymczasowe, stare wpisy zachowane', () => {
  X.data.categories = [{ id: 'training', label: 'Trening', color: '#8b5cf6' }];
  const f = X.areaSelect('');
  ok(f.includes('value="training"') && f.includes('Dodaj na stałe') && f.includes('Tylko ta aktywność'), '  formularz pokazuje Trening oraz oba tryby dodawania');
  ok(!f.includes('Biznes') && !f.includes('Mindset') && !f.includes('Szkoła') && !f.includes('Ciało'), '  stare kategorie nie są gotowymi opcjami');
  ok(X.areaLabel('szkola') === 'Szkoła' && X.areaLabel('tmp:Wycieczka') === 'Wycieczka', '  stare i tymczasowe etykiety są czytelne');
  ok(X.isSchoolArea('szkola') && X.isSchoolArea('tmp:Szkoła'), '  Szkoła jest rozpoznawana także jako kategoria własna');
});

run('dodawanie kategorii: stała trafia do listy, tymczasowa tylko do bieżącej aktywności', () => {
  const originalQuery = ctx.document.querySelector, originalCreate = ctx.document.createElement;
  const input = { value: 'Nauka' };
  const select = { options: [{ value: '' }, { value: 'training' }], value: '', appendChild(option) { this.options.push(option); } };
  ctx.document.querySelector = selector => selector.includes('newCategory') ? input : select;
  ctx.document.createElement = () => ({ value: '', textContent: '' });
  X.data.categories = [{ id: 'training', label: 'Trening' }];
  X.ACT.categoryAdd({ dataset: { mode: 'permanent' } });
  ok(X.data.categories.some(c => c.label === 'Nauka') && select.value.startsWith('cat-'), '  stała kategoria zapisana i zaznaczona');
  const before = X.data.categories.length;
  input.value = 'Tymczasowa';
  X.ACT.categoryAdd({ dataset: { mode: 'temporary' } });
  ok(X.data.categories.length === before && select.value === 'tmp:Tymczasowa', '  tymczasowa kategoria nie trafia do wspólnej listy');
  ctx.document.querySelector = originalQuery; ctx.document.createElement = originalCreate;
});

run('tydzień: Szkoła poza procentem, ukończone Ciało/Trening liczą się jako treningi', () => {
  const mon = vm.runInContext('mondayOf(todayISO())', ctx);
  X.data.categories = [{ id: 'training', label: 'Trening' }, { id: 'work', label: 'Praca' }];
  X.data.template = [
    { id: 'school', name: 'Szkoła', from: '08:00', to: '09:00', area: 'szkola', days: [0] },
    { id: 'training', name: 'Trening', from: '09:00', to: '10:00', area: 'training', days: [0] },
    { id: 'work', name: 'Praca', from: '10:00', to: '11:00', area: 'work', days: [0] },
    { id: 'body', name: 'Trening siłowy', from: '11:00', to: '12:00', area: 'cialo', days: [0] }
  ];
  X.data.days = { [mon]: { min: { minimum: true }, done: { school: { done: true }, training: { done: true }, work: { done: false }, body: { done: true } } } };
  X.data.minimum = [{ id: 'minimum', label: 'Minimum' }];
  X.data.sessions = [{ id: 'session', date: mon }];
  const sum = X.weekSummary(mon);
  ok(sum.p === 67, '  wykonanie = 2 z 3 bloków (Szkoła pominięta): ' + sum.p + '%');
  ok(sum.sess === 3, '  treningi = zapisane sesje + ukończone bloki Ciało/Trening: ' + sum.sess);
});

run('osobne potwierdzenie głównego kroku zalicza dzień', () => {
  const today = X.todayISO();
  X.data.days = { [today]: { min: { minimum: true }, manualComplete: true } };
  X.state.screen = 'dzis'; X.state.date = today;
  ok(!X.dayComplete(today), '  minimum i stary status ręczny nie zaliczają nowej passy');
  X.CHG.passMainPick({ dataset: { s: today }, value: 'custom' });
  X.CHG.passMainText({ dataset: { s: today }, value: 'Własny krok' });
  ok(!X.dayComplete(today), '  sam wybór i wpisanie kroku nie zalicza dnia');
  X.CHG.passMainDone({ dataset: { s: today }, checked: true });
  ok(X.dayComplete(today) && X.data.days[today].pass.mainDone, '  osobne potwierdzenie wykonania oznacza Plan zrobiony');
  ok(X.streaks().cur === 1, '  zaliczony dzień zwiększa passę o jeden');
  X.CHG.passMainDone({ dataset: { s: today }, checked: false });
  ok(!X.dayComplete(today), '  cofnięcie potwierdzenia cofa zaliczenie');
});

run('ocena dnia: skala 1–10 i pole opisowe renderują się i zapisują', () => {
  const today = X.todayISO();
  X.state.screen = 'dzis'; X.state.date = today;
  const input = { value: '11' };
  X.CHG.dayRating(input);
  ok(input.value === '10' && X.data.days[today].ev.dayRating === 10, '  ocena jest ograniczona do skali 1–10');
  const h = X.screenDzis();
  ok(h.includes('Ocena całego dnia (1–10)') && h.includes('data-f="dayNote"'), '  ocena i opis dnia są widoczne');
  ok(h.includes('data-chg="passMainDone"') && h.includes('data-chg="passRescueDone"'), '  Dziś pokazuje osobne potwierdzenia kroku głównego i ratunkowego');
  ok(h.includes('Świadomy odpoczynek / regeneracja') && h.includes('Odpoczynek pauzuje passę'), '  Dziś wyjaśnia neutralny status odpoczynku');
  ok(!h.includes('data-act="dayManual"'), '  nie ma dawnego ręcznego zaliczania dnia');
});

run('dashboard: postęp planu, szybkie dodawanie i skoki do sekcji', () => {
  const h = X.screenDzis();
  ok(h.includes('day-summary') && h.includes('Postęp planu'), '  podsumowanie postępu dnia jest na górze');
  ok(h.includes('data-act="extraNew"') && h.includes('data-act="reminderQuick"'), '  szybkie dodawanie bloku i przypomnienia');
  ok(h.includes('data-act="jumpTo"') && h.includes('id="eveningSection"'), '  skróty przewijają do sekcji dnia');
  const oldGet = ctx.document.getElementById; let scrolled = false;
  ctx.document.getElementById = id => id === 'jump-test' ? { scrollIntoView: opts => { scrolled = opts.behavior === 'smooth'; } } : oldGet(id);
  X.ACT.jumpTo({ dataset: { target: 'jump-test' } });
  ctx.document.getElementById = oldGet;
  ok(scrolled, '  akcja skoku przewija płynnie');
});

console.log(fails ? `\n${fails} FAIL` : '\nSMOKE v6 ALL PASS');

// Test strefy motywacji otwieranej wyłącznie z dwóch haseł nagłówka.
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
  alert: () => {}, confirm: () => true, navigator: {},
  document: {
    documentElement: { style: { setProperty() {} }, dataset: {} },
    getElementById: getElement, querySelectorAll: () => [], querySelector: () => null,
    addEventListener() {}, createElement: () => makeElement('x'), body: makeElement('body')
  },
  window: { addEventListener() {}, scrollTo() {} },
  setTimeout: () => 1, clearTimeout() {}, setInterval: () => 1, clearInterval() {},
  fetch: async () => ({ json: async () => ({ products: [] }) }),
  URL: { createObjectURL() { return 'blob:test'; } }, Blob: function () {}, FileReader: function () {}
};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(DIR, 'produkty.js'), 'utf8') + '\n' + fs.readFileSync(path.join(DIR, 'app.js'), 'utf8') +
  '\n;globalThis.X={ACT,state,SCREENS,DRAWER_GROUPS,screenMotywacja};', ctx);
const X = ctx.X;
const pageHtml = fs.readFileSync(path.join(DIR, 'index.html'), 'utf8');
let fails = 0;
const assert = (condition, message) => { console.log((condition ? 'PASS ' : 'FAIL ') + message); if (!condition) fails++; };

const mottoButtons = [...pageHtml.matchAll(/<button\b(?=[^>]*class="top-motto-link")(?=[^>]*data-act="motivation")[^>]*>/g)];
assert(mottoButtons.length === 2, 'oba hasła nagłówka są osobnymi, klikalnymi przyciskami');
assert(pageHtml.includes('Trust The Process.') && pageHtml.includes('“One missed shot isn’t the end of the world.”'), 'hasła zachowują dokładną treść');
const navHtml = (pageHtml.match(/<nav id="mainNav"[\s\S]*?<\/nav>/) || [''])[0];
assert(!navHtml.includes('motywacja') && !X.DRAWER_GROUPS.flat().includes('motywacja'), 'strefa nie trafia do głównej nawigacji ani do Więcej');
assert(typeof X.SCREENS.motywacja === 'function' && X.screenMotywacja().includes('Twoje filmiki pojawią się tutaj'), 'strefa ma osobny ekran z miejscem na przyszłe filmy');

X.state.screen = 'tydzien';
X.ACT.motivation();
assert(X.state.screen === 'motywacja' && X.state.motivationReturnScreen === 'tydzien', 'kliknięcie hasła otwiera strefę i zapamiętuje poprzedni ekran');
assert(getElement('app').innerHTML.includes('Wyślij mi je w tej rozmowie'), 'pusty ekran mówi, gdzie przesłać filmiki');
X.ACT.motivationBack();
assert(X.state.screen === 'tydzien' && X.state.motivationReturnScreen === null, 'przycisk powrotu wraca do poprzedniego ekranu');

if (fails) process.exitCode = 1;
else console.log('\nMOTIVATION ALL PASS');

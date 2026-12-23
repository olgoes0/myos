// Testy zakładki Notatki agentów: profile, sekcje, import TXT/MD i zatwierdzanie propozycji.
// Uruchom: node testy/agent-notes-test.js
const fs = require('fs'), path = require('path'), vm = require('vm');
const DIR = path.join(__dirname, '..');
const elements = {};
const makeElement = id => {
  const classes = new Set();
  return {
    id, value: '', checked: false, files: [], innerHTML: '', textContent: '', dataset: {}, style: {}, disabled: false,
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
  alert: message => { ctx.lastAlert = String(message); }, confirm: () => true,
  navigator: { userAgent: 'Node test', serviceWorker: {}, onLine: true },
  Notification: { permission: 'default' },
  document: {
    documentElement: { style: { setProperty() {} }, dataset: {} },
    getElementById: getElement, querySelectorAll: () => [], querySelector: () => null,
    addEventListener() {}, createElement: () => makeElement('created'), body: makeElement('body')
  },
  window: { addEventListener() {}, scrollTo() {} },
  setTimeout: () => 1, clearTimeout() {}, setInterval: () => 1, clearInterval() {},
  fetch: async () => ({ ok: true, status: 200, json: async () => ({ products: [] }) }), TextEncoder,
  URL: { createObjectURL() { return 'blob:test'; } }, Blob: function () {}, FileReader: function () {}
};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(DIR, 'produkty.js'), 'utf8') + '\n' + fs.readFileSync(path.join(DIR, 'app.js'), 'utf8') +
  '\n;globalThis.X={data,ACT,CHG,state,DEFAULTS,SCREENS,TITLES,DRAWER_GROUPS,screenAgentNotes,agentNotesData,normalizeAgentNotes,agentNotesParseProposal,agentNotesExtract,agentNotesReadFile};', ctx);
const X = ctx.X;
let fails = 0;
const assert = (condition, message) => { console.log((condition ? 'PASS ' : 'FAIL ') + message); if (!condition) fails++; };

(async () => {
  assert(Array.isArray(X.DEFAULTS().agentNotes.profiles) && Array.isArray(X.DEFAULTS().agentNotes.items), 'notatki i profile mają domyślny, współdzielony schemat danych');
  assert(typeof X.SCREENS.agentNotes === 'function' && X.screenAgentNotes().includes('Notatki agentów'), 'zakładka Notatki agentów jest dostępna jako osobny ekran');
  assert(X.TITLES.agentNotes === 'Notatki agentów' && X.DRAWER_GROUPS.some(([, ids]) => ids.includes('agentNotes')), 'zakładka jest podpięta w nawigacji bocznej');
  assert(X.screenAgentNotes().includes('data-act="agentNotesProfileNew"') && X.screenAgentNotes().includes('data-chg="agentNotesProfile"'), 'ekran pozwala dodawać i wybierać profile agentów');
  assert(X.screenAgentNotes().includes('Dodaj profil agenta'), 'pusta książka kieruje najpierw do utworzenia profilu');

  const normalized = X.normalizeAgentNotes({
    profiles: [{ id: 'p1', name: '  Agent A  ' }, { id: 'p2', name: 'Agent B' }, { id: 'bad', name: '   ' }],
    items: [
      { id: 'n1', agentId: 'p1', section: 'history', title: ' Ustalenie ', content: 'Treść' },
      { id: 'n2', agentId: 'p2', section: 'topics', title: 'Do rozmowy', content: 'Otwarte pytanie' },
      { id: 'bad-note', agentId: 'missing', section: 'history', title: 'Osierocona', content: 'Nie ma profilu' },
      { id: 'bad-section', agentId: 'p1', section: 'other', title: 'Niepoprawna sekcja', content: 'Odrzucona' }
    ]
  });
  assert(normalized.profiles.length === 2 && normalized.profiles[0].name === 'Agent A', 'normalizacja czyści nazwy i odrzuca puste profile');
  assert(normalized.items.length === 2 && normalized.items[1].section === 'topics', 'normalizacja zachowuje tylko poprawne notatki w dwóch sekcjach i istniejących profilach');

  X.state.screen = 'agentNotes';
  X.ACT.agentNotesProfileNew();
  getElement('agentNotesProfileName').value = 'Agent <Kosz>'; 
  X.ACT.agentNotesProfileSave({ dataset: { id: '' } });
  const first = X.data.agentNotes.profiles[0];
  assert(first && first.name === 'Agent <Kosz>' && X.state.agentNotesProfileId === first.id, 'nowy profil zapisuje podaną nazwę i staje się wybrany');
  X.ACT.agentNotesProfileNew();
  getElement('agentNotesProfileName').value = 'Agent biznesowy';
  X.ACT.agentNotesProfileSave({ dataset: { id: '' } });
  const second = X.data.agentNotes.profiles[1];
  assert(second && X.data.agentNotes.profiles.length === 2, 'można dodać wiele nazwanych profili');
  const withProfiles = X.screenAgentNotes();
  assert(withProfiles.includes('Historia') && withProfiles.includes('Tematy do omówienia') && withProfiles.includes('Importuj plik .txt / .md'), 'wybrany agent ma oddzielne sekcje historii i tematów oraz import tekstu');

  X.CHG.agentNotesProfile({ value: first.id });
  X.ACT.agentNoteNew({ dataset: { section: 'history' } });
  getElement('agentNoteTitle').value = 'Rozmowa o roli';
  getElement('agentNoteContent').value = 'Agent A odpowiada za koszykówkę.';
  X.ACT.agentNoteSave({ dataset: { section: 'history' } });
  assert(X.data.agentNotes.items.length === 1 && X.data.agentNotes.items[0].agentId === first.id && X.data.agentNotes.items[0].section === 'history', 'ręczna notatka trafia do Historii wybranego profilu');

  X.CHG.agentNotesProfile({ value: second.id });
  let secondScreen = X.screenAgentNotes();
  assert(secondScreen.includes('Kontekst z innych profili') && secondScreen.includes('Agent A odpowiada za koszykówkę.'), 'wybrany profil widzi również kontekst i notatki pozostałych agentów');
  assert(secondScreen.includes('Agent &lt;Kosz&gt;'), 'nazwa profilu jest bezpiecznie escapowana w HTML');

  X.CHG.agentNotesProfile({ value: first.id });
  const importedText = `Ustalenia ze spotkania. Ważna informacja o projekcie.\n<script>alert(1)</script>\n\n${'Szczegóły rozmowy i wcześniejsze decyzje. '.repeat(180)}`;
  const file = { name: 'rozmowa.md', size: new TextEncoder().encode(importedText).byteLength, text: async () => importedText };
  await X.CHG.agentNotesImportFile({ files: [file], value: '' });
  assert(X.state.agentNotesImport && X.state.agentNotesImport.text.length > 4_000, 'import .md odczytuje tekst dłuższy niż limit jednej wiadomości czatu');
  const sourcePreview = X.screenAgentNotes();
  assert(sourcePreview.includes('data-chg="agentNotesImportText"') && sourcePreview.includes('&lt;script&gt;alert(1)&lt;/script&gt;') && !sourcePreview.includes('<script>alert(1)</script>'), 'podgląd pozwala poprawiać tekst i bezpiecznie escapuje zawartość pliku');
  assert(X.data.agentNotes.items.length === 1, 'sam odczyt pliku nie zapisuje automatycznie żadnej notatki');

  ctx.window.FB = { auth: { currentUser: { getIdToken: async () => 'firebase-test-token' } } };
  let importRequest;
  const proposals = { history: [{ title: 'Decyzja projektowa', content: 'Ustalono kolejny etap projektu.' }], topics: [{ title: 'Budżet', content: 'Do omówienia pozostaje budżet.' }] };
  ctx.fetch = async (url, options) => {
    importRequest = { url, options };
    return { ok: true, status: 200, json: async () => ({ ok: true, reply: JSON.stringify(proposals), usage: { estimatedNeurons: 80 } }) };
  };
  await X.agentNotesExtract();
  const sent = JSON.parse(importRequest.options.body);
  assert(sent.context.notesImport.mode === 'agent_notes' && sent.messages[0].content.includes(importedText), 'AI otrzymuje kontekst importu i całą treść pliku');
  assert(sent.messages[0].content.length > 4_000, 'import AI omija limit 4 000 znaków pojedynczej wiadomości czatu');
  assert(X.state.agentNotesImport.proposals.history[0].title === 'Decyzja projektowa' && X.state.agentNotesImport.proposals.topics[0].title === 'Budżet', 'odpowiedź AI jest podzielona na historię i przyszłe tematy');
  assert(X.data.agentNotes.items.length === 1 && X.screenAgentNotes().includes('Podgląd przed zapisem'), 'propozycje AI wymagają podglądu i nie zapisują się przed zatwierdzeniem');

  X.CHG.agentNotesProposalField({ dataset: { section: 'history', index: '0', field: 'title' }, value: 'Poprawiony tytuł' });
  X.ACT.agentNotesImportSave();
  assert(X.data.agentNotes.items.length === 3 && X.data.agentNotes.items.some(note => note.title === 'Poprawiony tytuł' && note.agentId === first.id), 'zatwierdzenie zapisuje poprawioną propozycję do wybranego profilu');
  assert(X.data.agentNotes.items.some(note => note.section === 'topics' && note.title === 'Budżet'), 'propozycja z otwartym tematem trafia do osobnej sekcji');
  const persisted = JSON.parse(storage.get('lifeos.v1'));
  assert(persisted.agentNotes.items.length === 3, 'notatki są częścią zwykłego zapisu i synchronizowanego JSON Life OS');

  const longManualText = 'a'.repeat(25_001);
  X.state.agentNotesImport = { fileName: 'dluga-rozmowa.txt', profileId: first.id, text: longManualText, bytes: new TextEncoder().encode(longManualText).byteLength, proposals: null, busy: false, error: '' };
  const largeFilePreview = X.screenAgentNotes();
  assert(largeFilePreview.includes('Pojedynczy import do AI jest ograniczony') && largeFilePreview.includes('agentNotesImportAsNote'), 'limit AI jest odrębny od limitu długości pliku i pozwala zapisać dłuższy tekst jako notatkę');
  X.ACT.agentNotesImportAsNote();
  getElement('agentNoteTitle').value = 'Pełna rozmowa';
  getElement('agentNoteContent').value = longManualText;
  X.ACT.agentNoteSave({ dataset: { section: 'history' } });
  assert(X.data.agentNotes.items.some(note => note.title === 'Pełna rozmowa' && note.content.length === 25_001), 'ręczny zapis przyjmuje treść pliku dłuższą niż limit pojedynczej wiadomości czatu');

  X.CHG.agentNotesProfile({ value: second.id });
  const finalScreen = X.screenAgentNotes();
  assert(finalScreen.includes('Kontekst z innych profili') && finalScreen.includes('Budżet'), 'kontekst innych agentów pozostaje widoczny po przełączeniu profilu');
  assert(!finalScreen.includes('<script>'), 'zawartość importu i notatek jest escapowana przed wstawieniem do HTML');

  if (fails) process.exitCode = 1;
  else console.log('\nAGENT NOTES ALL PASS');
})().catch(error => { console.error(error); process.exitCode = 1; });

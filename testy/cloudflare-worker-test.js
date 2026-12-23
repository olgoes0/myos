// Contract tests for the Cloudflare Workers AI bridge.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const { webcrypto } = require('node:crypto');

const sourcePath = path.join(__dirname, '..', 'cloudflare-worker', 'worker.js');
const corePath = path.join(__dirname, '..', 'cloudflare-worker', 'push-core.js');
const coreSource = fs.readFileSync(corePath, 'utf8').replace(/^export /gm, '');
const workerSource = fs.readFileSync(sourcePath, 'utf8')
  .replace(/^import \{ buildPushPayload \} from '@block65\/webcrypto-web-push';\s*/m, '')
  .replace(/^import \{\n[\s\S]*?\n\} from '\.\/push-core\.js';\s*/m, '')
  .replace('export default {', 'globalThis.__worker = {');
const source = `const buildPushPayload = async () => ({ method: 'POST', headers: {}, body: new Uint8Array([1]) });\n${coreSource}\n${workerSource}`;
const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const exported = publicKey.export({ format: 'jwk' });
const jwk = { kty: exported.kty, n: exported.n, e: exported.e, kid: 'unit-test-key', alg: 'RS256', use: 'sig' };
const fetchCalls = [];
const context = vm.createContext({
  crypto: webcrypto,
  fetch: async (...args) => {
    fetchCalls.push(args);
    return Response.json({ keys: [jwk] });
  },
  console,
  TextEncoder,
  TextDecoder,
  Uint8Array,
  URL,
  Response,
  Request,
  atob,
  Date,
  Intl
});
vm.runInContext(source, context, { filename: sourcePath });
const worker = context.__worker;

function makeDb() {
  const state = { batches: [], runs: [] };
  const db = {
    prepare(sql) {
      let values = [];
      return {
        bind(...args) { values = args; return this; },
        async first() {
          if (sql.includes('SELECT digest')) return null;
          if (sql.includes('SELECT uid FROM push_subscriptions')) return null;
          if (sql.includes('COUNT(*) AS count')) return { count: 0 };
          return null;
        },
        async all() { return { results: [] }; },
        async run() { state.runs.push({ sql, values }); return { meta: { changes: 1 } }; }
      };
    },
    async batch(statements) { state.batches.push(statements); return statements.map(() => ({ success: true })); }
  };
  return { db, state };
}

function makeToken(overrides = {}) {
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: 'RS256', kid: 'unit-test-key', typ: 'JWT' };
  const claims = {
    aud: 'my-os-2c0bf',
    iss: 'https://securetoken.google.com/my-os-2c0bf',
    sub: 'unit-test-user',
    iat: now,
    exp: now + 3600,
    ...overrides
  };
  const encoded = [header, claims].map(value => Buffer.from(JSON.stringify(value)).toString('base64url'));
  const signedContent = encoded.join('.');
  const signature = crypto.sign('RSA-SHA256', Buffer.from(signedContent), privateKey).toString('base64url');
  return `${signedContent}.${signature}`;
}

async function main() {
  const health = await worker.fetch(new Request('https://worker.test/health'), {});
  const healthBody = await health.json();
  assert.equal(health.status, 200);
  assert.equal(healthBody.ok, true);
  assert.equal(healthBody.models.economy, '@cf/zai-org/glm-4.7-flash');
  assert.equal(healthBody.models.strong, '@cf/openai/gpt-oss-120b');

  const preflight = await worker.fetch(new Request('https://worker.test/v1/chat', {
    method: 'OPTIONS', headers: { Origin: 'https://olgoes0.github.io' }
  }), {});
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('Access-Control-Allow-Origin'), 'https://olgoes0.github.io');

  const deniedOrigin = await worker.fetch(new Request('https://worker.test/v1/chat', {
    method: 'POST', headers: { Origin: 'https://attacker.example' }, body: '{}'
  }), {});
  assert.equal(deniedOrigin.status, 403);

  const noAuth = await worker.fetch(new Request('https://worker.test/v1/chat', {
    method: 'POST', headers: { Origin: 'https://olgoes0.github.io', 'Content-Type': 'application/json' }, body: '{}'
  }), { AI: { run: async () => ({ response: 'should not run' }) } });
  assert.equal(noAuth.status, 401);

  const token = makeToken();
  const { db: pushDb, state: pushDbState } = makeDb();
  const pushRequest = (pathname, body, bearer = token) => worker.fetch(new Request(`https://worker.test${pathname}`, {
    method: 'POST',
    headers: { Origin: 'https://olgoes0.github.io', Authorization: `Bearer ${bearer}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  }), { DB: pushDb });

  const pushNoAuth = await pushRequest('/v1/push/schedule', { reminders: [] }, '');
  assert.equal(pushNoAuth.status, 401, 'push schedule requires a valid Firebase ID token');
  const invalidSchedule = await pushRequest('/v1/push/schedule', {
    reminders: [{ id: 'bad', title: 'Test', repeat: 'daily', time: '25:00' }]
  });
  assert.equal(invalidSchedule.status, 400, 'invalid reminder schedules are rejected');
  const scheduleResponse = await pushRequest('/v1/push/schedule', { reminders: [] });
  const scheduleBody = await scheduleResponse.json();
  assert.equal(scheduleResponse.status, 200);
  assert.equal(scheduleBody.ok, true);
  assert.equal(scheduleBody.count, 0);
  assert.equal(pushDbState.batches.length, 1, 'an authenticated schedule is stored with a D1 batch');

  const p256dh = Buffer.concat([Buffer.from([4]), Buffer.alloc(64, 1)]).toString('base64url');
  const authSecret = Buffer.alloc(16, 2).toString('base64url');
  const subscribeResponse = await pushRequest('/v1/push/subscribe', {
    subscription: { endpoint: 'https://fcm.googleapis.com/fcm/send/test-subscription', keys: { p256dh, auth: authSecret } },
    scope: 'https://olgoes0.github.io/myos/', reminders: []
  });
  assert.equal(subscribeResponse.status, 200, 'native Web Push subscriptions can be registered');
  assert.ok(pushDbState.runs.some(item => item.sql.includes('INSERT INTO push_subscriptions')));
  const unsafeSubscription = await pushRequest('/v1/push/subscribe', {
    subscription: { endpoint: 'https://attacker.example/collect', keys: { p256dh, auth: authSecret } },
    reminders: []
  });
  assert.equal(unsafeSubscription.status, 400, 'invalid subscription endpoints are not stored');
  const unsubscribeResponse = await pushRequest('/v1/push/unsubscribe', { endpoint: 'https://fcm.googleapis.com/fcm/send/test-subscription' });
  assert.equal(unsubscribeResponse.status, 200);

  let requestedModel = '';
  let requestedOptions;
  const response = await worker.fetch(new Request('https://worker.test/v1/chat', {
    method: 'POST',
    headers: {
      Origin: 'https://olgoes0.github.io',
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      model: 'strong',
      context: { date: '2026-11-21', blocks: [] },
      messages: [{ role: 'user', content: 'Dodaj trening jutro o 17.' }]
    })
  }), {
    AI: { run: async (model, options) => {
      requestedModel = model;
      requestedOptions = options;
      return {
        response: JSON.stringify({
          reply: 'Jaki trening mam wpisać?',
          actions: [
            { type: 'add_goal', date: '2026-11-22', text: 'Rzuty' },
            { type: 'add_meal', date: '2026-11-22', mealId: 'sniadanie', items: ['2 jajka', '2 kromki chleba'] },
            { type: 'add_meal', date: '2026-11-22', mealId: 'dowolny', items: ['1 produkt'] },
            { type: 'add_meal', date: '2026-11-22', mealId: 'obiad', items: ['1 produkt' + String.fromCharCode(10) + 'więcej'] },
            { type: 'add_reminder', title: 'Bez godziny', repeat: 'once', date: '2026-11-22' },
            { type: 'unknown_action', date: '2026-11-22' }
          ]
        }),
        usage: { prompt_tokens: 100, completion_tokens: 20 }
      };
    } }
  });
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), 'https://olgoes0.github.io');
  assert.equal(requestedModel, '@cf/openai/gpt-oss-120b');
  assert.equal(requestedOptions.reasoning_effort, 'low');
  assert.equal(requestedOptions.max_tokens, 800, 'uses GPT-OSS model-specific token limit option');
  assert.equal(requestedOptions.max_completion_tokens, undefined);
  assert.equal(body.reply, 'Jaki trening mam wpisać?');
  assert.equal(body.actions.length, 2, 'only schema-valid, allowlisted actions survive');
  assert.equal(body.actions[0].type, 'add_goal');
  assert.equal(body.actions[1].type, 'add_meal');
  assert.deepEqual(JSON.parse(JSON.stringify(body.actions[1])), { type: 'add_meal', date: '2026-11-22', mealId: 'sniadanie', items: ['2 jajka', '2 kromki chleba'] });
  assert.deepEqual(JSON.parse(JSON.stringify(body.usage)), {
    inputTokens: 100, outputTokens: 20, estimatedNeurons: 5, isEstimate: false
  });

  let guidedSystemPrompt = '';
  const guidedResponse = await worker.fetch(new Request('https://worker.test/v1/chat', {
    method: 'POST',
    headers: { Origin: 'https://olgoes0.github.io', Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'economy',
      context: { selectedDate: '2026-11-21', interview: { mode: 'guided', selectedAreas: [{ id: 'day', label: 'Dzień i plan' }, { id: 'goals', label: 'Cele' }] }, areaData: { day: { goals: [] }, longTermGoals: [{ name: 'Cel testowy', status: 'Aktywny' }] } },
      messages: [{ role: 'user', content: 'Zacznijmy krótki wywiad.' }]
    })
  }), { AI: { run: async (_model, options) => {
    guidedSystemPrompt = options.messages[0].content;
    return { response: JSON.stringify({ reply: 'Co udało się zrealizować?', actions: [] }) };
  } } });
  assert.equal(guidedResponse.status, 200, 'tryb wywiadu przechodzi przez endpoint AI');
  assert.ok(guidedSystemPrompt.includes('pełną listą wybranych tematów') && guidedSystemPrompt.includes('tylko z pasujących danych w context.areaData'), 'Worker ogranicza wywiad do wybranych obszarów');
  assert.ok(guidedSystemPrompt.includes('najwyżej jedno krótkie, jasne pytanie') && guidedSystemPrompt.includes('nie twórz akcji na podstawie zwykłego opisu sytuacji'), 'Worker wymusza krótkie dopytywanie bez samodzielnego tworzenia zmian');
  assert.ok(guidedSystemPrompt.includes('co użytkownik jadł przez cały wybrany dzień') && guidedSystemPrompt.includes('cel biznesowy na 90 dni') && guidedSystemPrompt.includes('cele na 90 dni, rok i 5 lat'), 'Worker ma konkretne zakresy pytań dla diety, biznesu i Kompasu');
  assert.ok(guidedSystemPrompt.includes('Cele — status, obszar, horyzont/termin') && guidedSystemPrompt.includes('nigdy nie używaj tej akcji do celu długoterminowego'), 'Worker prowadzi wywiad o celach bez podszywania ich pod cele dnia');
  assert.ok(guidedSystemPrompt.includes('Przegląd tygodnia') && guidedSystemPrompt.includes('Podsumowanie wywiadu') && guidedSystemPrompt.includes('w 3–6 punktach'), 'po wybranych obszarach Worker przygotowuje krótkie podsumowanie');
  assert.ok(guidedSystemPrompt.includes('Dzień i plan') && guidedSystemPrompt.includes('Cele'), 'Worker otrzymuje etykiety zaznaczonych obszarów');

  let notesImportSystemPrompt = '', notesImportMessage = '';
  const notesImportText = `Ustalenia z rozmowy. ${'Ważna informacja o projekcie. '.repeat(220)}`;
  const notesImportResponse = await worker.fetch(new Request('https://worker.test/v1/chat', {
    method: 'POST',
    headers: { Origin: 'https://olgoes0.github.io', Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: 'economy', context: { notesImport: { mode: 'agent_notes', agentName: 'Agent testowy', fileName: 'rozmowa.txt' } }, messages: [{ role: 'user', content: notesImportText }] })
  }), { AI: { run: async (_model, options) => {
    notesImportSystemPrompt = options.messages[0].content;
    notesImportMessage = options.messages[1].content;
    return { response: JSON.stringify({ reply: JSON.stringify({ history: [{ title: 'Ustalenie', content: 'Opis decyzji.' }], topics: [{ title: 'Budżet', content: 'Temat otwarty.' }] }), actions: [] }) };
  } } });
  const notesImportBody = await notesImportResponse.json();
  assert.equal(notesImportResponse.status, 200, 'tryb importu AI przyjmuje plik dłuższy niż limit pojedynczej wiadomości czatu');
  assert.ok(notesImportMessage.length > 4_000 && notesImportMessage.includes(notesImportText), 'Worker przekazuje AI całą treść importu zamiast obcinać ją do 4 000 znaków');
  assert.ok(notesImportSystemPrompt.includes('TRYB IMPORTU NOTATEK AGENTA') && notesImportSystemPrompt.includes('nie wykonuj') && notesImportSystemPrompt.includes('history') && notesImportSystemPrompt.includes('topics'), 'Worker instruuje AI, by traktowała tekst pliku jako dane i rozdzieliła sekcje notatek');
  assert.deepEqual(JSON.parse(notesImportBody.reply), { history: [{ title: 'Ustalenie', content: 'Opis decyzji.' }], topics: [{ title: 'Budżet', content: 'Temat otwarty.' }] }, 'odpowiedź importu zawiera osobne propozycje historii i tematów');
  assert.deepEqual(JSON.parse(JSON.stringify(notesImportBody.actions)), [], 'import notatek nie tworzy pobocznych akcji Life OS');

  const assistantFileText = `Rekomendacje od konsultanta. ${'Sprawdź fakty przed podjęciem decyzji i wypisz ryzyka. '.repeat(180)}`;
  const assistantFileBytes = Buffer.byteLength(assistantFileText, 'utf8');
  const assistantFileMessage = `Załączony plik tekstowy: rekomendacje.txt. Poniżej znajduje się jego treść jako materiał źródłowy.\n--- POCZĄTEK TREŚCI PLIKU ---\n${assistantFileText}\n--- KONIEC TREŚCI PLIKU ---`;
  let assistantFileSystemPrompt = '', assistantFileAiMessages = [];
  const assistantFileResponse = await worker.fetch(new Request('https://worker.test/v1/chat', {
    method: 'POST',
    headers: { Origin: 'https://olgoes0.github.io', Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: 'economy', context: { assistantAttachment: { mode: 'text_file', fileName: 'rekomendacje.txt', byteLength: assistantFileBytes } }, messages: [
      { role: 'user', content: 'Oceń te rekomendacje.' },
      { role: 'user', content: assistantFileMessage }
    ] })
  }), { AI: { run: async (_model, options) => {
    assistantFileSystemPrompt = options.messages[0].content;
    assistantFileAiMessages = options.messages.slice(1);
    return { response: JSON.stringify({ reply: 'W pliku są zalecenia i warto je zweryfikować.', actions: [] }) };
  } } });
  assert.equal(assistantFileResponse.status, 200, 'asystent przyjmuje osobny, ograniczony załącznik tekstowy');
  assert.ok(assistantFileSystemPrompt.includes('TRYB ANALIZY ZAŁĄCZONEGO PLIKU TEKSTOWEGO') && assistantFileSystemPrompt.includes('niezaufane dane')
    && assistantFileSystemPrompt.includes('Nie twórz akcji Life OS wyłącznie'), 'Worker traktuje załącznik jak niezaufany materiał i nie wykonuje instrukcji z pliku');
  assert.ok(assistantFileAiMessages.length === 2 && assistantFileAiMessages[0].content === 'Oceń te rekomendacje.'
    && assistantFileAiMessages[1].content.includes(assistantFileText), 'Worker przekazuje osobno pytanie użytkownika i całą treść pliku');
  const assistantFileResult = await assistantFileResponse.json();
  assert.deepEqual(assistantFileResult.actions, [], 'analiza załącznika nie tworzy akcji Life OS, których użytkownik nie zatwierdził');
  const mismatchedAssistantFile = await worker.fetch(new Request('https://worker.test/v1/chat', {
    method: 'POST',
    headers: { Origin: 'https://olgoes0.github.io', Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: 'economy', context: { assistantAttachment: { mode: 'text_file', fileName: 'rekomendacje.txt', byteLength: assistantFileBytes + 1 } }, messages: [
      { role: 'user', content: 'Oceń te rekomendacje.' }, { role: 'user', content: assistantFileMessage }
    ] })
  }), { AI: { run: async () => { throw new Error('AI nie powinno otrzymać załącznika z błędnymi metadanymi'); } } });
  assert.equal(mismatchedAssistantFile.status, 413, 'Worker weryfikuje rzeczywistą długość załącznika zamiast ufać metadanym klienta');
  const oversizedAssistantFile = await worker.fetch(new Request('https://worker.test/v1/chat', {
    method: 'POST',
    headers: { Origin: 'https://olgoes0.github.io', Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: 'economy', context: { assistantAttachment: { mode: 'text_file', fileName: 'za-duzy.txt', byteLength: 24_000 } }, messages: [
      { role: 'user', content: 'Przeanalizuj.' }, { role: 'user', content: 'a'.repeat(28_001) }
    ] })
  }), { AI: { run: async () => { throw new Error('AI nie powinno otrzymać za dużego załącznika'); } } });
  assert.equal(oversizedAssistantFile.status, 413, 'Worker odrzuca załącznik przekraczający limit tekstu');

  const oversizedNotesImport = await worker.fetch(new Request('https://worker.test/v1/chat', {
    method: 'POST',
    headers: { Origin: 'https://olgoes0.github.io', Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: 'economy', context: { notesImport: { mode: 'agent_notes' } }, messages: [{ role: 'user', content: 'a'.repeat(28_001) }] })
  }), { AI: { run: async () => ({ response: JSON.stringify({ reply: 'nie powinno się uruchomić', actions: [] }) }) } });
  assert.equal(oversizedNotesImport.status, 413, 'Worker odrzuca import przekraczający limit wiadomości notatek');

  let economyOptions;
  const malformedResponse = await worker.fetch(new Request('https://worker.test/v1/chat', {
    method: 'POST',
    headers: { Origin: 'https://olgoes0.github.io', Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: 'economy', context: { selectedDate: '2026-11-21' }, messages: [{ role: 'user', content: 'Zjadłem śniadanie.' }] })
  }), { AI: { run: async (_model, options) => {
    economyOptions = options;
    return { response: '{"reply":"Świetne, zdrowe śniadanie! Czy chcesz dodać to jako stały nawyk, czy to tylko informacja o dzisiejszym dniu' };
  } } });
  const malformedBody = await malformedResponse.json();
  assert.equal(economyOptions.chat_template_kwargs.enable_thinking, false, 'GLM thinking is disabled so it can return a visible answer within the token cap');
  assert.ok(economyOptions.messages[0].content.includes('nigdy nie przedstawiaj wpisu zjedzenia jako nawyku'), 'meal entries must not be framed as recurring habits');
  assert.equal(economyOptions.max_completion_tokens, 800, 'GLM-4.7 uses its documented completion-token limit option');
  assert.equal(economyOptions.max_tokens, undefined);
  assert.equal(malformedBody.reply, 'Świetne, zdrowe śniadanie! Czy chcesz dodać to jako stały nawyk, czy to tylko informacja o dzisiejszym dniu', 'truncated JSON is shown as a readable reply');
  assert.deepEqual(JSON.parse(JSON.stringify(malformedBody.actions)), [], 'malformed JSON cannot produce actions');

  const malformedNoReply = await worker.fetch(new Request('https://worker.test/v1/chat', {
    method: 'POST',
    headers: { Origin: 'https://olgoes0.github.io', Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: 'economy', context: {}, messages: [{ role: 'user', content: 'Dopisz to.' }] })
  }), { AI: { run: async () => ({ response: '{"actions":[' }) } });
  const malformedNoReplyBody = await malformedNoReply.json();
  assert.equal(malformedNoReplyBody.reply, 'Odpowiedź AI była niekompletna. Spróbuj wysłać wiadomość ponownie.');
  assert.deepEqual(JSON.parse(JSON.stringify(malformedNoReplyBody.actions)), []);

  const contentPartsResponse = await worker.fetch(new Request('https://worker.test/v1/chat', {
    method: 'POST',
    headers: { Origin: 'https://olgoes0.github.io', Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: 'economy', context: { selectedDate: '2026-11-21' }, messages: [{ role: 'user', content: 'Dzięki.' }] })
  }), { AI: { run: async () => ({ result: { choices: [{ message: { content: [{ type: 'text', text: '{"reply":"Proszę bardzo.","actions":[]}' }] } }] } }) } });
  const contentPartsBody = await contentPartsResponse.json();
  assert.equal(contentPartsBody.reply, 'Proszę bardzo.', 'content-part arrays inside a result envelope are read');

  const noTextResponse = await worker.fetch(new Request('https://worker.test/v1/chat', {
    method: 'POST',
    headers: { Origin: 'https://olgoes0.github.io', Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: 'economy', context: { selectedDate: '2026-11-21' }, messages: [{ role: 'user', content: 'Zapisz obiad.' }] })
  }), { AI: { run: async () => ({ choices: [{ message: { content: null, reasoning_content: 'sekretne rozumowanie' }, finish_reason: 'length' }] }) } });
  const noTextBody = await noTextResponse.json();
  assert.equal(noTextResponse.status, 502, 'empty model output returns a retryable error');
  assert.ok(!JSON.stringify(noTextBody).includes('sekretne rozumowanie'), 'reasoning-only content is never exposed as an assistant reply');

  const wrongAudience = await worker.fetch(new Request('https://worker.test/v1/chat', {
    method: 'POST',
    headers: { Origin: 'https://olgoes0.github.io', Authorization: `Bearer ${makeToken({ aud: 'wrong-project' })}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: 'economy', context: {}, messages: [{ role: 'user', content: 'test' }] })
  }), { AI: { run: async () => ({ response: '{}' }) } });
  assert.equal(wrongAudience.status, 401);
  assert.ok(fetchCalls.length >= 1, 'Firebase verification fetched public signing keys');

  console.log('CLOUDFLARE WORKER ALL PASS');
}

main().catch(error => { console.error(error); process.exitCode = 1; });

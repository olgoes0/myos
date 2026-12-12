// Contract tests for the Cloudflare Workers AI bridge.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const { webcrypto } = require('node:crypto');

const sourcePath = path.join(__dirname, '..', 'cloudflare-worker', 'worker.js');
const source = fs.readFileSync(sourcePath, 'utf8').replace('export default {', 'globalThis.__worker = {');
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
  assert.equal(body.reply, 'Jaki trening mam wpisać?');
  assert.equal(body.actions.length, 2, 'only schema-valid, allowlisted actions survive');
  assert.equal(body.actions[0].type, 'add_goal');
  assert.equal(body.actions[1].type, 'add_meal');
  assert.deepEqual(JSON.parse(JSON.stringify(body.actions[1])), { type: 'add_meal', date: '2026-11-22', mealId: 'sniadanie', items: ['2 jajka', '2 kromki chleba'] });
  assert.deepEqual(JSON.parse(JSON.stringify(body.usage)), {
    inputTokens: 100, outputTokens: 20, estimatedNeurons: 5, isEstimate: false
  });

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

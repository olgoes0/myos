'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash, webcrypto } = require('node:crypto');
if (!globalThis.crypto) globalThis.crypto = webcrypto;

const corePromise = import('../cloudflare-worker/push-core.js');
const timeZone = 'Europe/Warsaw';

function makeDueDb(rows, subscriptions) {
  const statements = [];
  return {
    statements,
    db: {
      prepare(sql) {
        let values = [];
        return {
          bind(...args) { values = args; return this; },
          async first() { statements.push({ type: 'first', sql, values }); return null; },
          async all() {
            statements.push({ type: 'all', sql, values });
            if (sql.includes('FROM reminders WHERE enabled = 1 AND next_at IS NOT NULL AND next_at < ?')) return { results: [] };
            if (sql.includes('FROM reminders WHERE enabled = 1 AND next_at IS NOT NULL AND next_at <= ?')) return { results: rows };
            if (sql.includes('FROM push_subscriptions WHERE uid')) return { results: subscriptions };
            return { results: [] };
          },
          async run() { statements.push({ type: 'run', sql, values }); return { meta: { changes: 1 } }; }
        };
      }
    }
  };
}

function dueRow(now) {
  return {
    uid: 'user-1', reminder_id: 'once-1', title: 'Test', body: '', time: '09:30', repeat: 'once', date: '2026-11-21',
    days_json: '[]', time_zone: 'UTC', enabled: 1, next_at: now, next_key: 'once:2026-11-21'
  };
}

function subscription(index) {
  return {
    endpoint_hash: `endpoint-hash-${index}`, endpoint: `https://fcm.googleapis.com/fcm/send/test-${index}`,
    p256dh: 'test-key', auth: 'test-auth', scope: 'https://olgoes0.github.io/myos/'
  };
}

test('rejects invalid dates, wall-clock times, and IANA time zones', async () => {
  const { isValidDate, zonedDateTimeToUtc } = await corePromise;
  assert.equal(isValidDate('2026-02-30'), false);
  assert.equal(zonedDateTimeToUtc('2026-11-21', '24:00', 'UTC'), null);
  assert.equal(zonedDateTimeToUtc('2026-11-21', '09:30', 'No/Such_Zone'), null);
});

test('calculates one-time occurrences within the five-minute delivery grace period', async () => {
  const { findNextOccurrence, zonedDateTimeToUtc } = await corePromise;
  const at = zonedDateTimeToUtc('2026-11-21', '09:30', 'UTC');
  const reminder = { id: 'once-1', title: 'Test', body: '', repeat: 'once', date: '2026-11-21', time: '09:30', timeZone: 'UTC', enabled: true };
  assert.equal(findNextOccurrence(reminder, at + 6 * 60 * 1000, 5 * 60 * 1000), null);
  assert.equal(findNextOccurrence(reminder, at - 4 * 60 * 1000, 5 * 60 * 1000).key, 'once:2026-11-21');
  assert.equal(findNextOccurrence(reminder, at + 1, 0), null);
});

test('daily reminders respect the selected IANA timezone and DST', async () => {
  const { findNextOccurrence, zonedDateTimeToUtc } = await corePromise;
  const at = zonedDateTimeToUtc('2026-11-21', '09:30', timeZone);
  const reminder = { id: 'daily-1', repeat: 'daily', time: '09:30', timeZone, enabled: true };
  assert.equal(findNextOccurrence(reminder, at, 0).key, 'daily:2026-11-21');
  assert.equal(findNextOccurrence(reminder, at + 6 * 60 * 1000, 0).key, 'daily:2026-11-22');
  assert.equal(zonedDateTimeToUtc('2026-03-29', '02:30', timeZone), null);
});

test('weekly reminders use Monday-based day numbers and retain recurrence', async () => {
  const { findNextOccurrence, nextOccurrenceAfter, zonedDateTimeToUtc } = await corePromise;
  const at = zonedDateTimeToUtc('2026-11-23', '08:00', timeZone); // Monday
  const reminder = { id: 'weekly-1', repeat: 'weekly', days: [0, 4], time: '08:00', timeZone, enabled: true };
  assert.equal(findNextOccurrence(reminder, at, 0).key, 'weekly:2026-11-23');
  assert.equal(nextOccurrenceAfter(reminder, '2026-11-23').key, 'weekly:2026-11-27'); // Friday
});

test('validates and normalizes reminder lists before storing them', async () => {
  const { normalizeReminders, MAX_REMINDERS } = await corePromise;
  const safe = normalizeReminders([{
    id: 'daily_1', title: '  Woda  ', body: ' Szklanka ', repeat: 'daily', time: '08:00', timeZone,
    days: [4, 0, 4], enabled: true
  }]);
  assert.deepEqual(safe[0], {
    id: 'daily_1', title: 'Woda', body: 'Szklanka', time: '08:00', repeat: 'daily', date: '', days: [], timeZone, enabled: true
  });
  assert.throws(() => normalizeReminders([{ id: 'x', title: 'Test', repeat: 'weekly', time: '08:00', days: [] }]), /dni tygodnia/);
  assert.throws(() => normalizeReminders(Array.from({ length: MAX_REMINDERS + 1 }, (_, i) => ({
    id: `r${i}`, title: 'Test', repeat: 'daily', time: '08:00', timeZone
  }))), /maksymalnie/);
});

test('limits Web Push endpoints to known browser push services', async () => {
  const { allowedPushEndpoint, normalizeSubscription } = await corePromise;
  assert.equal(allowedPushEndpoint('https://fcm.googleapis.com/fcm/send/token'), true);
  assert.equal(allowedPushEndpoint('https://updates.push.services.mozilla.com/wpush/v2/token'), true);
  assert.equal(allowedPushEndpoint('https://attacker.example/collect'), false);
  assert.equal(allowedPushEndpoint('http://fcm.googleapis.com/fcm/send/token'), false);
  assert.throws(() => normalizeSubscription({ endpoint: 'https://attacker.example/', keys: {} }), /subskrypcja/);
});

test('syncing the same reminder schedule is idempotent and avoids D1 writes', async () => {
  const { syncReminderSchedule, normalizeReminders } = await corePromise;
  let batches = 0;
  const reminders = [{ id: 'r1', title: 'Woda', time: '08:00', repeat: 'daily', timeZone }];
  const digest = createHash('sha256').update(JSON.stringify(normalizeReminders(reminders))).digest('hex');
  const db = {
    prepare(sql) { return { bind: () => ({ first: async () => sql.includes('SELECT digest') ? { digest } : null }) }; },
    batch: async () => { batches++; }
  };
  const result = await syncReminderSchedule(db, 'user-1', reminders, Date.now());
  assert.deepEqual(result, { unchanged: true, count: 1 });
  assert.equal(batches, 0);
});

test('stores changed schedules in a bounded D1 batch with next-fire timestamps', async () => {
  const { syncReminderSchedule } = await corePromise;
  const batches = [];
  const db = {
    prepare(sql) {
      const statement = { sql, values: [], bind(...values) { this.values = values; return this; }, first: async () => null };
      return statement;
    },
    batch: async statements => { batches.push(statements); }
  };
  const reminders = [
    { id: 'once-1', title: 'Jednorazowe', time: '10:00', repeat: 'once', date: '2027-01-01', timeZone: 'UTC' },
    { id: 'daily-1', title: 'Codzienne', time: '08:00', repeat: 'daily', timeZone: 'UTC' }
  ];
  const now = Date.UTC(2026, 10, 21, 7, 0);
  const result = await syncReminderSchedule(db, 'user-1', reminders, now);
  assert.deepEqual(result, { unchanged: false, count: 2 });
  assert.equal(batches.length, 1);
  assert.equal(batches[0].length, 3, 'delete, bulk insert, and schedule digest are batched together');
  const insert = batches[0][1];
  assert.equal(insert.values.length, 26, 'each reminder binds exactly 13 values');
  assert.ok(insert.values[10] > now, 'one-time reminder gets a future next-fire timestamp');
  assert.ok(insert.values[23] > now, 'daily reminder gets a future next-fire timestamp');
});

test('splits the 50-reminder schedule into D1 inserts below the bind-variable limit', async () => {
  const { syncReminderSchedule, MAX_REMINDERS, MAX_REMINDERS_PER_INSERT } = await corePromise;
  const batches = [];
  const db = {
    prepare(sql) {
      const statement = { sql, values: [], bind(...values) { this.values = values; return this; }, first: async () => null };
      return statement;
    },
    batch: async statements => { batches.push(statements); }
  };
  const reminders = Array.from({ length: MAX_REMINDERS }, (_, i) => ({
    id: `once-${i}`, title: `Jednorazowe ${i}`, time: '10:00', repeat: 'once', date: '2027-01-01', timeZone: 'UTC'
  }));
  const now = Date.UTC(2026, 10, 21, 7, 0);
  const result = await syncReminderSchedule(db, 'user-1', reminders, now);
  assert.deepEqual(result, { unchanged: false, count: MAX_REMINDERS });
  assert.equal(batches.length, 1);
  const statements = batches[0];
  const inserts = statements.filter(statement => statement.sql.startsWith('INSERT INTO reminders ('));
  assert.equal(inserts.length, Math.ceil(MAX_REMINDERS / MAX_REMINDERS_PER_INSERT));
  assert.ok(inserts.every(statement => statement.values.length <= MAX_REMINDERS_PER_INSERT * 13));
  assert.equal(inserts.reduce((count, statement) => count + statement.values.length / 13, 0), MAX_REMINDERS);
  assert.equal(statements[0].sql, 'DELETE FROM reminders WHERE uid = ?');
  assert.ok(statements.at(-1).sql.includes('INSERT INTO reminder_schedule_versions'));
});

test('sends each due subscription once and advances a one-time reminder', async () => {
  const { runReminderSweep, zonedDateTimeToUtc } = await corePromise;
  const now = zonedDateTimeToUtc('2026-11-21', '09:30', 'UTC');
  const fake = makeDueDb([dueRow(now)], [subscription(1)]);
  let payloadBuilt = 0, sentCount = 0;
  const result = await runReminderSweep({
    db: fake.db, now, vapid: { subject: 'mailto:test@example.com', publicKey: 'public', privateKey: 'private' },
    buildPushPayload: async () => { payloadBuilt++; return { method: 'POST', headers: {}, body: 'encrypted' }; },
    sendFetch: async () => { sentCount++; return { ok: true, status: 201 }; }
  });
  assert.equal(result.sent, 1);
  assert.equal(result.processed, 1);
  assert.equal(payloadBuilt, 1);
  assert.equal(sentCount, 1);
  assert.ok(fake.statements.some(item => item.type === 'run' && item.sql.includes('UPDATE push_deliveries SET status') && item.values.includes('sent')));
  assert.ok(fake.statements.some(item => item.type === 'run' && item.sql.includes('enabled = 0')));
});

test('caps each Cron at two push attempts and leaves remaining devices for retry', async () => {
  const { runReminderSweep, MAX_PUSHES_PER_INVOCATION, zonedDateTimeToUtc } = await corePromise;
  const now = zonedDateTimeToUtc('2026-11-21', '09:30', 'UTC');
  const fake = makeDueDb([dueRow(now)], [subscription(1), subscription(2), subscription(3)]);
  let sentCount = 0;
  const result = await runReminderSweep({
    db: fake.db, now, vapid: { subject: 'mailto:test@example.com', publicKey: 'public', privateKey: 'private' },
    buildPushPayload: async () => ({ method: 'POST', headers: {}, body: 'encrypted' }),
    sendFetch: async () => { sentCount++; return { ok: true, status: 201 }; }
  });
  assert.equal(MAX_PUSHES_PER_INVOCATION, 2);
  assert.equal(result.sent, 2);
  assert.equal(sentCount, 2);
  assert.ok(fake.statements.some(item => item.type === 'run' && item.sql.includes('claim_until = NULL')));
  assert.ok(!fake.statements.some(item => item.type === 'run' && item.sql.includes('enabled = 0')));
});

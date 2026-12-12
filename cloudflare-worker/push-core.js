const MAX_REMINDERS = 50;
// 13 bound values per reminder; keep each D1 INSERT under SQLite's variable limit.
const MAX_REMINDERS_PER_INSERT = 5;
const MAX_SUBSCRIPTIONS_PER_USER = 10;
const MAX_PUSHES_PER_INVOCATION = 2;
const GRACE_MS = 5 * 60 * 1000;
const CLAIM_MS = 2 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const DELIVERY_RETENTION_MS = 30 * DAY_MS;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const formatterCache = new Map();
const textEncoder = new TextEncoder();

function parseDate(date, time) {
  if (typeof date !== 'string' || !DATE_RE.test(date) || typeof time !== 'string' || !TIME_RE.test(time)) return null;
  const [year, month, day] = date.split('-').map(Number);
  const [hour, minute] = time.split(':').map(Number);
  const normalized = new Date(0);
  normalized.setUTCHours(hour, minute, 0, 0);
  normalized.setUTCFullYear(year, month - 1, day);
  if (normalized.getUTCFullYear() !== year || normalized.getUTCMonth() !== month - 1 || normalized.getUTCDate() !== day) return null;
  return { year, month, day, hour, minute };
}

function zonedParts(timestamp, timeZone) {
  let formatter = formatterCache.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-GB', {
      timeZone,
      calendar: 'gregory',
      numberingSystem: 'latn',
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
    });
    formatterCache.set(timeZone, formatter);
  }
  const parts = formatter.formatToParts(new Date(timestamp));
  const out = {};
  for (const part of parts) if (part.type !== 'literal') out[part.type] = Number(part.value);
  return out;
}

function dateKey({ year, month, day }) {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function shiftDate(date, days) {
  if (typeof date !== 'string' || !DATE_RE.test(date)) return null;
  const [year, month, day] = date.split('-').map(Number);
  const shifted = new Date(0);
  shifted.setUTCHours(0, 0, 0, 0);
  shifted.setUTCFullYear(year, month - 1, day + days);
  return dateKey({ year: shifted.getUTCFullYear(), month: shifted.getUTCMonth() + 1, day: shifted.getUTCDate() });
}

// Convert a wall-clock time in an IANA zone to UTC, including DST changes.
// Nonexistent wall-clock times (for example, 02:30 during spring-forward) are skipped.
function zonedDateTimeToUtc(date, time, timeZone) {
  const desired = parseDate(date, time);
  if (!desired) return null;
  try {
    const start = new Date(0);
    start.setUTCHours(desired.hour, desired.minute, 0, 0);
    start.setUTCFullYear(desired.year, desired.month - 1, desired.day);
    let guess = start.getTime();
    const desiredAsUtc = guess;
    for (let i = 0; i < 5; i++) {
      const got = zonedParts(guess, timeZone);
      const gotDate = new Date(0);
      gotDate.setUTCHours(got.hour, got.minute, 0, 0);
      gotDate.setUTCFullYear(got.year, got.month - 1, got.day);
      const correction = desiredAsUtc - gotDate.getTime();
      if (correction === 0) break;
      guess += correction;
    }
    const resolved = zonedParts(guess, timeZone);
    if (resolved.year !== desired.year || resolved.month !== desired.month || resolved.day !== desired.day ||
        resolved.hour !== desired.hour || resolved.minute !== desired.minute) return null;
    return guess;
  } catch (error) {
    return null;
  }
}

function isValidDate(value) {
  return typeof value === 'string' && DATE_RE.test(value) && !!parseDate(value, '00:00');
}

function isValidTimeZone(value) {
  if (typeof value !== 'string' || !value || value.length > 64) return false;
  try {
    zonedParts(Date.now(), value);
    return true;
  } catch (error) {
    return false;
  }
}

function weekdayIndex(date) {
  const [year, month, day] = date.split('-').map(Number);
  const utc = new Date(0);
  utc.setUTCHours(0, 0, 0, 0);
  utc.setUTCFullYear(year, month - 1, day);
  return (utc.getUTCDay() + 6) % 7; // Monday = 0
}

function validateReminder(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Nieprawidłowe przypomnienie.');
  if (typeof value.id !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(value.id)) throw new Error('Nieprawidłowe ID przypomnienia.');
  if (typeof value.title !== 'string' || !value.title.trim() || value.title.length > 200) throw new Error('Nieprawidłowy tytuł przypomnienia.');
  if (typeof value.time !== 'string' || !TIME_RE.test(value.time)) throw new Error('Nieprawidłowa godzina przypomnienia.');
  const repeat = value.repeat || 'once';
  if (!['once', 'daily', 'weekly'].includes(repeat)) throw new Error('Nieprawidłowe powtarzanie przypomnienia.');
  const date = value.date || '';
  if (repeat === 'once' && !isValidDate(date)) throw new Error('Jednorazowe przypomnienie wymaga prawidłowej daty.');
  const days = repeat === 'weekly' ? [...new Set(Array.isArray(value.days) ? value.days : [])].sort((a, b) => a - b) : [];
  if (repeat === 'weekly' && (!days.length || days.length > 7 || days.some(day => !Number.isInteger(day) || day < 0 || day > 6))) {
    throw new Error('Tygodniowe przypomnienie wymaga wybranych dni tygodnia.');
  }
  const timeZone = value.timeZone || 'Europe/Warsaw';
  if (!isValidTimeZone(timeZone)) throw new Error('Nieprawidłowa strefa czasowa przypomnienia.');
  if (value.body !== undefined && value.body !== null && typeof value.body !== 'string') throw new Error('Nieprawidłowa treść przypomnienia.');
  return {
    id: value.id,
    title: value.title.trim().slice(0, 80),
    body: String(value.body || '').trim().slice(0, 180),
    time: value.time,
    repeat,
    date: repeat === 'once' ? date : '',
    days,
    timeZone,
    enabled: value.enabled !== false
  };
}

function normalizeReminders(values) {
  if (!Array.isArray(values) || values.length > MAX_REMINDERS) throw new Error(`Można zsynchronizować maksymalnie ${MAX_REMINDERS} przypomnień.`);
  const reminders = values.map(validateReminder);
  const ids = new Set();
  for (const reminder of reminders) {
    if (ids.has(reminder.id)) throw new Error('Lista zawiera powtórzone ID przypomnienia.');
    ids.add(reminder.id);
  }
  return reminders;
}

function occurrence(reminder, date) {
  const scheduledAt = zonedDateTimeToUtc(date, reminder.time, reminder.timeZone);
  if (scheduledAt === null) return null;
  return { date, scheduledAt, key: `${reminder.repeat}:${date}` };
}

function findNextOccurrence(reminder, afterMs, graceMs = 0) {
  if (!reminder || !reminder.enabled) return null;
  if (reminder.repeat === 'once') {
    const next = occurrence(reminder, reminder.date);
    return next && next.scheduledAt >= afterMs - graceMs ? next : null;
  }
  let today;
  try { today = dateKey(zonedParts(afterMs, reminder.timeZone)); } catch (error) { return null; }
  for (let offset = 0; offset <= 14; offset++) {
    const date = shiftDate(today, offset);
    if (reminder.repeat === 'weekly' && !reminder.days.includes(weekdayIndex(date))) continue;
    const next = occurrence(reminder, date);
    if (next && next.scheduledAt >= afterMs - graceMs) return next;
  }
  return null;
}

function nextOccurrenceAfter(reminder, currentDate) {
  if (!reminder || !reminder.enabled || reminder.repeat === 'once') return null;
  for (let offset = 1; offset <= 14; offset++) {
    const date = shiftDate(currentDate, offset);
    if (reminder.repeat === 'weekly' && !reminder.days.includes(weekdayIndex(date))) continue;
    const next = occurrence(reminder, date);
    if (next) return next;
  }
  return null;
}

function rowToReminder(row) {
  return {
    id: row.reminder_id,
    title: row.title,
    body: row.body || '',
    time: row.time,
    repeat: row.repeat,
    date: row.date || '',
    days: JSON.parse(row.days_json || '[]'),
    timeZone: row.time_zone || 'Europe/Warsaw',
    enabled: row.enabled === 1 || row.enabled === true
  };
}

function rowToSubscription(row) {
  return {
    endpoint: row.endpoint,
    keys: { p256dh: row.p256dh, auth: row.auth }
  };
}

async function sha256Hex(value) {
  const digest = await crypto.subtle.digest('SHA-256', textEncoder.encode(value));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

function allowedPushEndpoint(value) {
  if (typeof value !== 'string' || value.length > 2048) return false;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443')) return false;
    const host = url.hostname.toLowerCase();
    return host === 'fcm.googleapis.com' ||
      host === 'push.services.mozilla.com' || host === 'updates.push.services.mozilla.com' ||
      host === 'web.push.apple.com' || host.endsWith('.notify.windows.com');
  } catch (error) {
    return false;
  }
}

function decodeBase64Url(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]+$/.test(value)) return null;
  try {
    const padded = value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - value.length % 4) % 4);
    const binary = atob(padded);
    return Uint8Array.from(binary, char => char.charCodeAt(0));
  } catch (error) {
    return null;
  }
}

function normalizeSubscription(value, scope = '') {
  if (!value || typeof value !== 'object' || Array.isArray(value) || !allowedPushEndpoint(value.endpoint)) {
    throw new Error('Nieprawidłowa subskrypcja Web Push.');
  }
  const p256dh = value.keys && value.keys.p256dh;
  const auth = value.keys && value.keys.auth;
  const publicKey = decodeBase64Url(p256dh), authSecret = decodeBase64Url(auth);
  if (!publicKey || publicKey.length !== 65 || publicKey[0] !== 4 || !authSecret || authSecret.length < 16 || authSecret.length > 32) {
    throw new Error('Klucze subskrypcji Web Push są nieprawidłowe.');
  }
  let safeScope = '';
  if (typeof scope === 'string' && scope.length <= 512) {
    try {
      const parsed = new URL(scope);
      if (parsed.protocol === 'https:' && !parsed.username && !parsed.password) safeScope = parsed.href;
    } catch (error) { /* invalid scope is replaced by the service-worker default */ }
  }
  return { endpoint: value.endpoint, p256dh, auth, scope: safeScope };
}

async function syncReminderSchedule(db, uid, values, now = Date.now()) {
  const reminders = normalizeReminders(values);
  const digest = await sha256Hex(JSON.stringify(reminders));
  const current = await db.prepare('SELECT digest FROM reminder_schedule_versions WHERE uid = ?').bind(uid).first();
  if (current && current.digest === digest) return { unchanged: true, count: reminders.length };

  const statements = [db.prepare('DELETE FROM reminders WHERE uid = ?').bind(uid)];
  for (let offset = 0; offset < reminders.length; offset += MAX_REMINDERS_PER_INSERT) {
    const chunk = reminders.slice(offset, offset + MAX_REMINDERS_PER_INSERT);
    const rowValues = [];
    const placeholders = chunk.map(() => '(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)');
    for (const reminder of chunk) {
      const next = findNextOccurrence(reminder, now, GRACE_MS);
      rowValues.push(
        uid, reminder.id, reminder.title, reminder.body, reminder.time, reminder.repeat,
        reminder.date || null, JSON.stringify(reminder.days), reminder.timeZone, reminder.enabled ? 1 : 0,
        next ? next.scheduledAt : null, next ? next.key : null, now
      );
    }
    statements.push(db.prepare(`INSERT INTO reminders (
      uid, reminder_id, title, body, time, repeat, date, days_json, time_zone, enabled,
      next_at, next_key, claim_until, updated_at
    ) VALUES ${placeholders.join(', ')}`).bind(...rowValues));
  }
  statements.push(db.prepare(`INSERT INTO reminder_schedule_versions (uid, digest, updated_at) VALUES (?, ?, ?)
    ON CONFLICT(uid) DO UPDATE SET digest = excluded.digest, updated_at = excluded.updated_at`).bind(uid, digest, now));
  await db.batch(statements);
  return { unchanged: false, count: reminders.length };
}

async function registerPushSubscription(db, uid, value, scope = '', now = Date.now()) {
  const subscription = normalizeSubscription(value, scope);
  const endpointHash = await sha256Hex(subscription.endpoint);
  const existing = await db.prepare('SELECT uid FROM push_subscriptions WHERE endpoint_hash = ?').bind(endpointHash).first();
  if (!existing || existing.uid !== uid) {
    const countRow = await db.prepare('SELECT COUNT(*) AS count FROM push_subscriptions WHERE uid = ?').bind(uid).first();
    if (Number(countRow && countRow.count || 0) >= MAX_SUBSCRIPTIONS_PER_USER) {
      throw new Error(`Można włączyć powiadomienia na maksymalnie ${MAX_SUBSCRIPTIONS_PER_USER} urządzeniach.`);
    }
  }
  await db.prepare(`INSERT INTO push_subscriptions (endpoint_hash, uid, endpoint, p256dh, auth, scope, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(endpoint_hash) DO UPDATE SET uid = excluded.uid, endpoint = excluded.endpoint,
      p256dh = excluded.p256dh, auth = excluded.auth, scope = excluded.scope, updated_at = excluded.updated_at`)
    .bind(endpointHash, uid, subscription.endpoint, subscription.p256dh, subscription.auth, subscription.scope, now, now).run();
  return { endpointHash };
}

async function unregisterPushSubscription(db, uid, endpoint) {
  if (!allowedPushEndpoint(endpoint)) throw new Error('Nieprawidłowy adres subskrypcji.');
  const endpointHash = await sha256Hex(endpoint);
  const result = await db.prepare('DELETE FROM push_subscriptions WHERE endpoint_hash = ? AND uid = ?').bind(endpointHash, uid).run();
  return { removed: Number(result && result.meta && result.meta.changes || 0) > 0 };
}

async function markDelivery(db, uid, reminderId, occurrenceKey, endpointHash, status, now) {
  await db.prepare(`UPDATE push_deliveries SET status = ?, lease_until = NULL, updated_at = ?
    WHERE uid = ? AND reminder_id = ? AND occurrence_key = ? AND endpoint_hash = ?`)
    .bind(status, now, uid, reminderId, occurrenceKey, endpointHash).run();
}

async function releaseReminderClaim(db, row, now, claimUntil) {
  await db.prepare(`UPDATE reminders SET claim_until = NULL, updated_at = ?
    WHERE uid = ? AND reminder_id = ? AND next_at = ? AND claim_until = ?`)
    .bind(now, row.uid, row.reminder_id, row.next_at, claimUntil).run();
}

async function advanceReminder(db, row, reminder, now, claimUntil) {
  const currentDate = String(row.next_key || '').split(':').at(-1);
  const next = nextOccurrenceAfter(reminder, currentDate);
  if (!next) {
    await db.prepare(`UPDATE reminders SET enabled = 0, next_at = NULL, next_key = NULL, claim_until = NULL, updated_at = ?
      WHERE uid = ? AND reminder_id = ? AND next_at = ? AND claim_until = ?`)
      .bind(now, row.uid, row.reminder_id, row.next_at, claimUntil).run();
    return;
  }
  await db.prepare(`UPDATE reminders SET next_at = ?, next_key = ?, claim_until = NULL, updated_at = ?
    WHERE uid = ? AND reminder_id = ? AND next_at = ? AND claim_until = ?`)
    .bind(next.scheduledAt, next.key, now, row.uid, row.reminder_id, row.next_at, claimUntil).run();
}

async function skipExpiredOccurrences(db, now) {
  const expired = await db.prepare(`SELECT uid, reminder_id, title, body, time, repeat, date, days_json, time_zone, enabled, next_at, next_key
    FROM reminders WHERE enabled = 1 AND next_at IS NOT NULL AND next_at < ?
      AND (claim_until IS NULL OR claim_until < ?) ORDER BY next_at ASC LIMIT 50`)
    .bind(now - GRACE_MS, now).all();
  for (const row of expired && expired.results || []) {
    const reminder = rowToReminder(row);
    const next = findNextOccurrence(reminder, now, 0);
    if (!next) {
      await db.prepare(`UPDATE reminders SET enabled = 0, next_at = NULL, next_key = NULL, claim_until = NULL, updated_at = ?
        WHERE uid = ? AND reminder_id = ? AND next_at = ? AND (claim_until IS NULL OR claim_until < ?)`)
        .bind(now, row.uid, row.reminder_id, row.next_at, now).run();
    } else {
      await db.prepare(`UPDATE reminders SET next_at = ?, next_key = ?, claim_until = NULL, updated_at = ?
        WHERE uid = ? AND reminder_id = ? AND next_at = ? AND (claim_until IS NULL OR claim_until < ?)`)
        .bind(next.scheduledAt, next.key, now, row.uid, row.reminder_id, row.next_at, now).run();
    }
  }
  return (expired && expired.results || []).length;
}

async function claimDelivery(db, row, occurrenceKey, subscription, now) {
  const previous = await db.prepare(`SELECT status, lease_until FROM push_deliveries
    WHERE uid = ? AND reminder_id = ? AND occurrence_key = ? AND endpoint_hash = ?`)
    .bind(row.uid, row.reminder_id, occurrenceKey, subscription.endpoint_hash).first();
  if (previous && (previous.status === 'sent' || previous.status === 'gone')) return 'done';
  if (previous && previous.status === 'sending' && Number(previous.lease_until) > now) return 'pending';
  const result = await db.prepare(`INSERT INTO push_deliveries (uid, reminder_id, occurrence_key, endpoint_hash, status, lease_until, updated_at)
    VALUES (?, ?, ?, ?, 'sending', ?, ?)
    ON CONFLICT(uid, reminder_id, occurrence_key, endpoint_hash) DO UPDATE SET
      status = 'sending', lease_until = excluded.lease_until, updated_at = excluded.updated_at
    WHERE push_deliveries.status NOT IN ('sent', 'gone')
      AND (push_deliveries.lease_until IS NULL OR push_deliveries.lease_until <= ?)`)
    .bind(row.uid, row.reminder_id, occurrenceKey, subscription.endpoint_hash, now + CLAIM_MS, now, now).run();
  return Number(result && result.meta && result.meta.changes || 0) === 1 ? 'claimed' : 'pending';
}

async function runReminderSweep({ db, now = Date.now(), vapid, buildPushPayload, sendFetch = fetch }) {
  if (!db) throw new Error('Brak bindingu D1 o nazwie DB.');
  if (!vapid || !vapid.publicKey || !vapid.privateKey || !vapid.subject) return { skipped: true, sent: 0, due: 0 };
  await skipExpiredOccurrences(db, now);
  const dueRows = await db.prepare(`SELECT uid, reminder_id, title, body, time, repeat, date, days_json, time_zone, enabled, next_at, next_key
    FROM reminders WHERE enabled = 1 AND next_at IS NOT NULL AND next_at <= ? AND next_at >= ?
      AND (claim_until IS NULL OR claim_until < ?) ORDER BY next_at ASC LIMIT 20`)
    .bind(now, now - GRACE_MS, now).all();
  const rows = dueRows && dueRows.results || [];
  let sent = 0, processed = 0;
  for (const row of rows) {
    if (sent >= MAX_PUSHES_PER_INVOCATION) break;
    const claimUntil = now + CLAIM_MS;
    const claim = await db.prepare(`UPDATE reminders SET claim_until = ?
      WHERE uid = ? AND reminder_id = ? AND enabled = 1 AND next_at = ?
        AND (claim_until IS NULL OR claim_until < ?)`)
      .bind(claimUntil, row.uid, row.reminder_id, row.next_at, now).run();
    if (Number(claim && claim.meta && claim.meta.changes || 0) !== 1) continue;
    processed++;

    const reminder = rowToReminder(row);
    const occurrenceKey = row.next_key;
    if (typeof occurrenceKey !== 'string' || !occurrenceKey) {
      await releaseReminderClaim(db, row, now, claimUntil);
      continue;
    }
    const subscriptionRows = await db.prepare(`SELECT endpoint_hash, endpoint, p256dh, auth, scope FROM push_subscriptions WHERE uid = ?`)
      .bind(row.uid).all();
    const subscriptions = subscriptionRows && subscriptionRows.results || [];
    if (!subscriptions.length) {
      await advanceReminder(db, row, reminder, now, claimUntil);
      continue;
    }

    let pending = false;
    let exhaustedBatch = false;
    for (const subscription of subscriptions) {
      if (sent >= MAX_PUSHES_PER_INVOCATION) {
        pending = true;
        exhaustedBatch = true;
        break;
      }
      const delivery = await claimDelivery(db, row, occurrenceKey, subscription, now);
      if (delivery === 'done') continue;
      if (delivery === 'pending') { pending = true; continue; }

      sent++;
      try {
        const payload = await buildPushPayload({
          data: JSON.stringify({
            title: reminder.title,
            body: reminder.body || `Czas: ${reminder.title}`,
            reminderId: reminder.id,
            occurrenceKey,
            url: subscription.scope || ''
          }),
          options: { ttl: 3600, urgency: 'high' }
        }, rowToSubscription(subscription), vapid);
        const response = await sendFetch(subscription.endpoint, { ...payload, redirect: 'manual' });
        if (response.status === 404 || response.status === 410) {
          await db.prepare('DELETE FROM push_subscriptions WHERE endpoint_hash = ? AND uid = ?')
            .bind(subscription.endpoint_hash, row.uid).run();
          await markDelivery(db, row.uid, row.reminder_id, occurrenceKey, subscription.endpoint_hash, 'gone', now);
        } else if (response.ok) {
          await markDelivery(db, row.uid, row.reminder_id, occurrenceKey, subscription.endpoint_hash, 'sent', now);
        } else {
          await markDelivery(db, row.uid, row.reminder_id, occurrenceKey, subscription.endpoint_hash, 'retry', now);
          pending = true;
        }
      } catch (error) {
        await markDelivery(db, row.uid, row.reminder_id, occurrenceKey, subscription.endpoint_hash, 'retry', now);
        pending = true;
      }
    }

    if (pending) await releaseReminderClaim(db, row, now, claimUntil);
    else await advanceReminder(db, row, reminder, now, claimUntil);
    if (exhaustedBatch) break;
  }
  return { skipped: false, sent, due: rows.length, processed };
}

async function prunePushDeliveries(db, now = Date.now()) {
  const result = await db.prepare('DELETE FROM push_deliveries WHERE updated_at < ?').bind(now - DELIVERY_RETENTION_MS).run();
  return Number(result && result.meta && result.meta.changes || 0);
}

export {
  CLAIM_MS,
  DELIVERY_RETENTION_MS,
  GRACE_MS,
  MAX_PUSHES_PER_INVOCATION,
  MAX_REMINDERS,
  MAX_REMINDERS_PER_INSERT,
  MAX_SUBSCRIPTIONS_PER_USER,
  allowedPushEndpoint,
  dateKey,
  findNextOccurrence,
  isValidDate,
  normalizeReminders,
  normalizeSubscription,
  nextOccurrenceAfter,
  parseDate,
  prunePushDeliveries,
  registerPushSubscription,
  runReminderSweep,
  shiftDate,
  syncReminderSchedule,
  unregisterPushSubscription,
  weekdayIndex,
  zonedDateTimeToUtc
};

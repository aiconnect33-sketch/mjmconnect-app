# Out for Work reminders: setup

Sends two phone notifications for Out for Work, and ends "Not coming back to
the office today" outings at closing time:

1. **10 minutes before a planned outing starts:** *"📅 Your work outing
   starts at 2:00 PM. Public Bank — bank-in cheques. Running late or not
   going? Tap to change."* Tapping it opens Time Off → 💼 Work with the
   Change panel open, so the time can be moved later or the outing
   cancelled before it starts. (Only for outings planned at least 10 minutes
   ahead. If the time is moved later, the reminder comes again 10 minutes
   before the new time.) At the start time itself nothing is sent; the
   outing simply begins.
2. **At the Back by time, only if they haven't tapped I'm Back:** *"⏰ Still
   out for work? Public Bank: you planned to be back by 4:00 PM. Back
   already? Tap I'm Back. Need more time? Set a new back-by time."* Sent once
   per Back by time. If they set a new one, they get one more reminder at
   that time if still out.
3. **"Not coming back to the office today"** outings get their Time In at
   closing time (4:30 PM; 12:00 PM on Saturday), Malaysia time. The app does
   this too when the person opens it; this makes sure it happens even if
   they don't.

Notifications go only to the staff member who's out, on devices where they
allowed MJMConnect notifications (the same `push_subscriptions` that get
announcements). Nothing goes to HR.

The same function also sends the **Event Day Off** notifications (see
"Event Day Off notifications" below): "You've been given an Event Day Off",
"Your Event Day Off was moved" (HR changed the date) and the two "expires
soon" reminders (10 days and 3 days before "Must be used by").

It also handles **personal Time Off planned ahead** (Time Off → 🚶 Personal
with a later time): *"🚶 Your Time Off starts at 3:00 PM. Clinic appointment.
Not going, or need a different time? Tap to change or cancel."* 10 minutes
before, and at the planned time the trip starts by itself (it becomes a
normal Time Off record, charged from then). Needs the two columns in
`docs/timeoff-plan-ahead.sql`; until then those steps report `planError` and
everything else keeps working.

A small timed job (pg_cron) calls the `work-outing-reminders` Edge Function
every minute. Each call only sends what's due and marks it as sent, so
nothing is ever sent twice.

## One-time setup

Do these in order. Steps 2 and 3 need the SQL from step 1.

### 1. Run the SQL

In the Supabase dashboard → **SQL Editor**, run
`docs/work-outings-plan-ahead.sql` once.

### 2. Deploy the Edge Function

1. **Edge Functions** → **Deploy a new function** → **Via Editor**.
2. Name it exactly `work-outing-reminders`.
3. Paste in the code from the **Edge Function code** section below.
4. Click **Deploy**.
5. Open the function → **Settings** → turn off **"Verify JWT with legacy
   secret"** → **Save changes** (same as every Edge Function in this app).

No new secrets: it uses the `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY`
already added for `send-announcement-push`.

### 3. Switch on the every-minute timer

1. **Database** → **Extensions**: enable **pg_cron** and **pg_net** (search
   for each, then toggle it on).
2. **SQL Editor**: run

```sql
select cron.schedule(
  'work-outing-reminders',
  '* * * * *',
  $cron$
    select net.http_post(
      url := 'https://hbxzbowkucpqlhxdomap.supabase.co/functions/v1/work-outing-reminders',
      headers := '{"Content-Type": "application/json"}'::jsonb,
      body := '{}'::jsonb
    );
  $cron$
);
```

To check it's running: **SQL Editor** →
`select status, return_message, start_time from cron.job_run_details order by start_time desc limit 5;`
should show `succeeded` every minute.

To switch it off later: `select cron.unschedule('work-outing-reminders');`

### Test it

1. On a phone with MJMConnect notifications enabled, go to Time Off →
   💼 Work, type a purpose, change **Time Out** to 12 minutes from now and
   set a **Back by** 2 minutes after that, then tap **📅 Plan Work
   Outing**.
2. About 2 minutes later (10 minutes before the start) you get *"Your work
   outing starts at …"*. Tapping it opens the Change panel.
3. Leave it: it starts by itself at the planned time. Don't tap I'm Back:
   within a minute of the Back by time you get *"Still out for work?"*.

## Still out? Before the charge goes up

Run `docs/timeoff-still-out.sql` once, then redeploy this function with
the code below. **50 minutes into a personal Time Off**, if they still
haven't tapped I'm Back: *"🚶 Still out? Bank. Tap I'm Back before 3:18 PM
to keep it at 1h."* Sent once per trip. (At 1h 45m the 2-hour limit
reminder below still goes out.)

## Birthday notification

Run `docs/staff-directory-birthday.sql` once, then redeploy this function
with the code below. From **6:00 AM** Malaysia time on a staff member's
birthday (as HR entered it in admin → Staff Directory), they get *"🎂 Happy
Birthday, Caren Yii! Wishing you a wonderful day ahead."* Sent once, and
not at all if they've already opened the app that day (they've had the
gift box).

## Forgot to tap I'm Back (personal Time Off)

Run `docs/timeoff-fix-request.sql` once, then redeploy this function with
the code below (Edge Functions → `work-outing-reminders` → Code → paste →
Deploy). It adds:

- **1h 45m into a personal Time Off**, if they still haven't tapped I'm
  Back: *"🚶 Still out? Bank. You've been out 1h 45m. Back already? Tap I'm
  Back now. The 2-hour limit is in 15 min."* Sent once per trip.
- **When HR decides** on an "Ask HR to fix my Time In" request (admin →
  Time Off Report): *"✓ Time In fixed. HR set your Time In for "Bank" to
  10:40 AM (2h charged)."* or *"Time In request not approved …"*.

## Event Day Off notifications

Added after the timer above was already running. To switch them on:

1. **SQL Editor**: run `docs/event-day-off-notify.sql` once.
2. **Edge Functions → work-outing-reminders → Code**: replace all the code
   with the code below and click **Deploy** (keep "Verify JWT with legacy
   secret" off). The every-minute timer stays as it is.

What gets sent, only to the staff member the credit belongs to, on phones
where MJMConnect notifications are on:

- **Right after HR grants it:** *"🏆 You've been given an Event Day Off.
  Annual Dinner 2026. Use by 31 Jan 2027. Tap to choose your day."*
- **When HR changes the date** (admin page → Event Day Off → ✎): *"📅 Your
  Event Day Off was moved. HR changed it from Sat 28 Nov to Fri 4 Dec."*,
  or, if HR let them pick again, *"📅 Pick a new day for your Event Day
  Off."*
- **Two reminders before "Must be used by"**, at 9:00 AM, only while no
  day has been picked yet:
  - **10 days before:** *"⏳ Your Event Day Off expires in 10 days."*
    (skipped if it was granted less than 10 days before that date);
  - **3 days before:** *"⏳ Final reminder: your Event Day Off expires in 3
    days."* (skipped if it was granted 3 days or less before that date).

  None are sent when there's no use-by date. The final reminder needs the
  `expiry_final_notified_at` column (in `docs/event-day-off-notify.sql`).
- **9:00 AM, 2 days before the day they picked:** *"📅 Reminder: your Event
  Day Off is on Tue 8 Dec. Enjoy your day off! Need a different day? You
  can change it until Mon 7 Dec."* Only if the day was picked at least 3
  days ahead. If the date is changed (by them or by HR), the reminder
  follows the new date. Needs the `day_reminded_for` column.

Tapping any of them opens Time Off → 🏆 Event Day Off with that credit
highlighted.

To check: the reply in `net._http_response` (see "Test it") now also shows
`edoGranted`, `edoMoved`, `edoExpiring` and `edoComingUp`. If it shows an `edoError`, the
SQL in step 1 hasn't been run yet (work outing reminders keep working
either way).

## Edge Function code

```typescript
// supabase/functions/work-outing-reminders/index.ts
//
// Called every minute by pg_cron (see docs/work-outing-reminders-setup.md).
// Each run:
//   1. "Your work outing starts at 2:00 PM" -- 10 minutes before a planned
//      outing (planned_time_out set) starts, so a delay can be fixed in
//      time. Sent once (start_notified_at; the app clears it when the time
//      out is moved later). Nothing is sent at the start itself -- the
//      outing just begins by itself.
//   2. "Still out for work?" -- outings past their back_by time that nobody
//      has tapped I'm Back on yet. Sent once per back_by (back_by_notified_at
//      is cleared by the app whenever Back by changes).
//   3. Ends "Not coming back to the office today" outings at closing time
//      (4:30 PM, Saturday 12:00 PM, Malaysia time).
// Event Day Off (docs/event-day-off-notify.sql), only to that staff member:
//   4. "You've been given an Event Day Off" -- once, right after HR grants it.
//   5. "Your Event Day Off was moved" -- once per date change made by HR.
//   6. "Your Event Day Off expires in 10 days", then "Final reminder: ...
//      expires in 3 days" -- from 9:00 AM Malaysia time, while no day has
//      been picked yet. Each sent once (expiry_notified_at /
//      expiry_final_notified_at, both cleared when the use-by date changes).
//   7. "Reminder: your Event Day Off is on Tue 8 Dec" -- 9:00 AM, 2 days
//      before the picked day (if it was picked at least 3 days ahead).
//      Follows the date if it's changed (day_reminded_for).
//   Steps 4-7 run in their own try, so a problem there (e.g. that SQL not
//   run yet) never stops the work-outing steps.
// Personal Time Off (docs/timeoff-plan-ahead.sql): 8. "starts at" reminder,
//   9. a planned trip starting by itself.
// Forgot I'm Back (docs/timeoff-fix-request.sql), only to that staff member:
//  10. "Still out?" -- 1h 45m into a personal trip nobody has tapped I'm Back
//      on (still_out_notified_at), 15 minutes before the 2-hour limit.
//  11. "Time In fixed" / "Time In request not approved" -- once, after HR
//      decides on their request (fix_notified_at).
// "Still out?" before the charge goes up (docs/timeoff-still-out.sql):
//  13. 50 minutes into a personal trip nobody has tapped I'm Back on: "Tap
//      I'm Back before 3:18 PM to keep it at 1h." Once (hour_notified_at).
//      The 2h step is covered by 10 (1h 45m, the 2-hour limit).
// Birthday (docs/staff-directory-birthday.sql), only to that staff member:
//  12. "🎂 Happy Birthday, Caren!" -- from 6:00 AM Malaysia time on their
//      birthday (29 Feb: 28 Feb in other years), once (birthday_pushed_on).
//      Not sent if they've already opened the app and seen the gift box
//      that day (birthday_wished_on).
// Every step is idempotent -- each row is claimed with a conditional PATCH
// before sending -- so an extra or overlapping call never sends twice. That's
// also why no secret is needed: calling it early or often only sends what is
// already due.
//
// Shares VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY with send-announcement-push
// (same project, same secret store -- nothing new to add).
// SUPABASE_URL/SUPABASE_ANON_KEY come from the environment variables every
// Edge Function gets automatically -- do NOT hardcode the anon key here.

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;
const VAPID_SUBJECT = 'mailto:noreply@mjmconnect.app';

const VAPID_PUBLIC_KEY = Deno.env.get('VAPID_PUBLIC_KEY') || '';
const VAPID_PRIVATE_KEY = Deno.env.get('VAPID_PRIVATE_KEY') || '';

const MY_OFFSET_MS = 8 * 60 * 60 * 1000; // Malaysia is UTC+8 all year
const LATE_LIMIT_MS = 60 * 60 * 1000;    // don't send a "still out" reminder more than 1h late
const HEADS_UP_MS = 10 * 60 * 1000;      // planned outing reminder: 10 minutes before it starts
const STILL_OUT_MS = 105 * 60 * 1000;    // personal Time Off "Still out?": 1h 45m in
const TRIP_CAP_MS = 120 * 60 * 1000;     // ...but not once the 2h limit has passed

function corsHeaders() {
  return { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type' };
}

function b64urlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function b64urlDecode(str: string): Uint8Array {
  str = str.replace(/-/g, '+').replace(/_/g, '/');
  while (str.length % 4) str += '=';
  const binary = atob(str);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function concatBytes(...arrays: Uint8Array[]): Uint8Array {
  const total = arrays.reduce((sum, a) => sum + a.length, 0);
  const result = new Uint8Array(total);
  let offset = 0;
  for (const a of arrays) { result.set(a, offset); offset += a.length; }
  return result;
}

async function hmacSha256(keyBytes: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, data));
}

// RFC 8292 -- signs a short-lived JWT identifying this server to the push
// service, using the VAPID keypair.
async function createVapidAuthHeader(endpoint: string): Promise<string> {
  const pubBytes = b64urlDecode(VAPID_PUBLIC_KEY); // 65 bytes: 0x04 || X(32) || Y(32)
  const jwk = {
    kty: 'EC', crv: 'P-256',
    x: b64urlEncode(pubBytes.slice(1, 33)),
    y: b64urlEncode(pubBytes.slice(33, 65)),
    d: VAPID_PRIVATE_KEY,
    ext: true,
  };
  const privateKey = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);

  const aud = new URL(endpoint).origin;
  const exp = Math.floor(Date.now() / 1000) + 12 * 60 * 60;
  const encoder = new TextEncoder();
  const headerB64 = b64urlEncode(encoder.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const payloadB64 = b64urlEncode(encoder.encode(JSON.stringify({ aud, exp, sub: VAPID_SUBJECT })));
  const signingInput = `${headerB64}.${payloadB64}`;

  const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, privateKey, encoder.encode(signingInput));
  const jwt = `${signingInput}.${b64urlEncode(new Uint8Array(signature))}`;
  return `vapid t=${jwt}, k=${VAPID_PUBLIC_KEY}`;
}

// RFC 8291 -- encrypts the notification payload for one subscriber, using
// their p256dh/auth keys plus a fresh ephemeral ECDH keypair per message.
async function encryptPayload(p256dhB64: string, authB64: string, plaintext: Uint8Array): Promise<Uint8Array> {
  const subscriberPublicKeyBytes = b64urlDecode(p256dhB64); // 65 bytes
  const authSecret = b64urlDecode(authB64); // 16 bytes

  const ephemeralKeyPair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const ephemeralPublicKeyRaw = new Uint8Array(await crypto.subtle.exportKey('raw', ephemeralKeyPair.publicKey));

  const subscriberPublicKey = await crypto.subtle.importKey('raw', subscriberPublicKeyBytes, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const ecdhSecret = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: subscriberPublicKey }, ephemeralKeyPair.privateKey, 256));

  const encoder = new TextEncoder();
  const prkKey = await hmacSha256(authSecret, ecdhSecret);
  const keyInfo = concatBytes(encoder.encode('WebPush: info'), new Uint8Array([0]), subscriberPublicKeyBytes, ephemeralPublicKeyRaw);
  const ikm = (await hmacSha256(prkKey, concatBytes(keyInfo, new Uint8Array([1])))).slice(0, 32);

  const salt = crypto.getRandomValues(new Uint8Array(16));
  const prk = await hmacSha256(salt, ikm);

  const cek = (await hmacSha256(prk, concatBytes(encoder.encode('Content-Encoding: aes128gcm'), new Uint8Array([0, 1])))).slice(0, 16);
  const nonce = (await hmacSha256(prk, concatBytes(encoder.encode('Content-Encoding: nonce'), new Uint8Array([0, 1])))).slice(0, 12);

  const paddedPlaintext = concatBytes(plaintext, new Uint8Array([2])); // padding delimiter, no extra padding
  const cekKey = await crypto.subtle.importKey('raw', cek, { name: 'AES-GCM' }, false, ['encrypt']);
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce, tagLength: 128 }, cekKey, paddedPlaintext));

  const rsBytes = new Uint8Array(4);
  new DataView(rsBytes.buffer).setUint32(0, 4096, false); // record size, big-endian
  const recordHeader = concatBytes(salt, rsBytes, new Uint8Array([ephemeralPublicKeyRaw.length]), ephemeralPublicKeyRaw);
  return concatBytes(recordHeader, ciphertext);
}

async function sendWebPush(subscription: { endpoint: string; p256dh: string; auth: string }, payloadObj: unknown, ttlSeconds = 900) {
  const encoder = new TextEncoder();
  const body = await encryptPayload(subscription.p256dh, subscription.auth, encoder.encode(JSON.stringify(payloadObj)));
  const authorization = await createVapidAuthHeader(subscription.endpoint);

  const pushHeaders = new Headers();
  pushHeaders.set('authorization', authorization);
  pushHeaders.set('content-encoding', 'aes128gcm');
  pushHeaders.set('ttl', String(ttlSeconds)); // a reminder is no use hours late

  const res = await fetch(subscription.endpoint, {
    method: 'POST',
    headers: pushHeaders,
    body,
  });
  if (!res.ok) {
    const err = new Error(`Push failed: ${res.status}`) as Error & { statusCode?: number };
    err.statusCode = res.status;
    throw err;
  }
}

function authHeaders(extra: Record<string, string> = {}) {
  return { apikey: ANON_KEY, Authorization: 'Bearer ' + ANON_KEY, ...extra };
}

async function rest(method: string, path: string, body?: unknown) {
  const res = await fetch(SUPABASE_URL + '/rest/v1/' + path, {
    method,
    headers: authHeaders(body ? { 'Content-Type': 'application/json', Prefer: 'return=representation' } : {}),
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(method + ' ' + path.split('?')[0] + ' failed: ' + res.status);
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

// "2:30 PM" in Malaysia time.
function myClock(iso: string): string {
  const d = new Date(new Date(iso).getTime() + MY_OFFSET_MS);
  let h = d.getUTCHours();
  const m = d.getUTCMinutes();
  const ap = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return h + ':' + String(m).padStart(2, '0') + ' ' + ap;
}

// Closing time (as a UTC Date) on the Malaysia day of `iso`.
function closingFor(iso: string): Date {
  const local = new Date(new Date(iso).getTime() + MY_OFFSET_MS);
  const sat = local.getUTCDay() === 6;
  const utc = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate(), sat ? 12 : 16, sat ? 0 : 30) - MY_OFFSET_MS;
  return new Date(utc);
}

function short(s: string, n: number) { s = String(s || ''); return s.length > n ? s.slice(0, n - 1) + '…' : s; }

async function pushTo(email: string, payload: { title: string; body: string; url: string; tag: string }, ttlSeconds = 900) {
  const subs = await rest('GET', 'push_subscriptions?user_email=eq.' + encodeURIComponent(String(email).toLowerCase()) + '&select=endpoint,p256dh,auth');
  let sent = 0;
  for (const s of (Array.isArray(subs) ? subs : [])) {
    try {
      await sendWebPush({ endpoint: s.endpoint, p256dh: s.p256dh, auth: s.auth }, payload, ttlSeconds);
      sent++;
    } catch (err) {
      const statusCode = (err as { statusCode?: number })?.statusCode;
      if (statusCode === 404 || statusCode === 410) {
        await fetch(SUPABASE_URL + '/rest/v1/push_subscriptions?endpoint=eq.' + encodeURIComponent(s.endpoint), { method: 'DELETE', headers: authHeaders() });
      }
    }
  }
  return sent;
}

type Outing = { id: number; staff_email: string; purpose: string; time_out: string; back_by: string | null; rest_of_day: boolean; created_at?: string };

type Credit = { id: number; staff_email: string; reason: string; expires_at: string | null; redeemed_date: string | null; created_at: string; hr_change_from: string | null; hr_change_to: string | null };

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// Today's date in Malaysia, "YYYY-MM-DD".
function myToday(now: Date): string { return new Date(now.getTime() + MY_OFFSET_MS).toISOString().slice(0, 10); }
// The Malaysia date of a timestamp, "YYYY-MM-DD".
function myDateOf(iso: string): string { return new Date(new Date(iso).getTime() + MY_OFFSET_MS).toISOString().slice(0, 10); }
function addDays(ymd: string, n: number): string { return new Date(Date.parse(ymd + 'T00:00:00Z') + n * DAY_MS).toISOString().slice(0, 10); }
function daysBetween(a: string, b: string): number { return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / DAY_MS); }
// "Sat 28 Nov" (withYear: "31 Jan 2027").
function dayLabel(ymd: string, withYear = false): string {
  const d = new Date(ymd + 'T00:00:00Z');
  return withYear
    ? d.getUTCDate() + ' ' + MONTHS[d.getUTCMonth()] + ' ' + d.getUTCFullYear()
    : WEEKDAYS[d.getUTCDay()] + ' ' + d.getUTCDate() + ' ' + MONTHS[d.getUTCMonth()];
}

const EDO_TTL = 24 * 60 * 60; // still worth showing hours later (phone off overnight)
const EDO_FIRST_DAYS = 10;   // first reminder: 10 days before "Must be used by"
const EDO_FINAL_DAYS = 3;    // final reminder: 3 days before
const EDO_REMIND_HOUR = 9;    // 9:00 AM Malaysia time
const EDO_DAY_BEFORE = 2;    // "your Event Day Off is on …": 2 days before the picked day

async function eventDayOffSteps(now: Date, result: Record<string, number>) {
  const sel = '&select=id,staff_email,reason,expires_at,redeemed_date,created_at,hr_change_from,hr_change_to';

  // 4. Just granted. Only credits from the last day -- never a backlog.
  const since = encodeURIComponent(new Date(now.getTime() - DAY_MS).toISOString());
  const granted: Credit[] = await rest('GET', 'event_day_off_credits?granted_notified_at=is.null&created_at=gte.' + since + sel) || [];
  for (const c of granted) {
    const claimed = await rest('PATCH', 'event_day_off_credits?id=eq.' + c.id + '&granted_notified_at=is.null', { granted_notified_at: now.toISOString() });
    if (!claimed || !claimed.length || !c.staff_email) continue;
    result.edoGranted++;
    result.sent += await pushTo(c.staff_email, {
      title: '🏆 You’ve been given an Event Day Off',
      body: short(c.reason, 80) + '.' + (c.expires_at ? ' Use by ' + dayLabel(c.expires_at, true) + '.' : '') + ' Tap to choose your day.',
      url: './?open=edo&credit=' + c.id, tag: 'edo-given-' + c.id,
    }, EDO_TTL);
  }

  // 5. Date changed by HR.
  const changed: Credit[] = await rest('GET', 'event_day_off_credits?hr_changed_at=not.is.null&hr_change_notified_at=is.null' + sel) || [];
  for (const c of changed) {
    const claimed = await rest('PATCH', 'event_day_off_credits?id=eq.' + c.id + '&hr_change_notified_at=is.null', { hr_change_notified_at: now.toISOString() });
    if (!claimed || !claimed.length || !c.staff_email) continue;
    result.edoMoved++;
    const from = c.hr_change_from ? dayLabel(c.hr_change_from) : '';
    result.sent += await pushTo(c.staff_email, c.hr_change_to
      ? { title: '📅 Your Event Day Off was moved', body: 'HR changed it' + (from ? ' from ' + from : '') + ' to ' + dayLabel(c.hr_change_to) + '. Tap to see it.', url: './?open=edo&credit=' + c.id, tag: 'edo-moved-' + c.id }
      : { title: '📅 Pick a new day for your Event Day Off', body: 'HR cleared the date' + (from ? ' (was ' + from + ')' : '') + '. Tap to choose a new day.', url: './?open=edo&credit=' + c.id, tag: 'edo-moved-' + c.id },
      EDO_TTL);
  }

  // 6. Reminders before "Must be used by", while no day has been picked.
  //    From 9:00 AM Malaysia time:
  //    - first: 10 days before (sent while 4-10 days are left, so a missed
  //      run still catches up), only if granted at least 10 days before;
  //    - final: 3 days before (sent while 0-3 days are left), only if granted
  //      more than 3 days before (otherwise "given" was just sent).
  const today = myToday(now);
  const myHour = new Date(now.getTime() + MY_OFFSET_MS).getUTCHours();
  if (myHour >= EDO_REMIND_HOUR) {
    const reminders = [
      { col: 'expiry_notified_at', from: EDO_FINAL_DAYS + 1, to: EDO_FIRST_DAYS, minNotice: EDO_FIRST_DAYS, final: false },
      { col: 'expiry_final_notified_at', from: 0, to: EDO_FINAL_DAYS, minNotice: EDO_FINAL_DAYS + 1, final: true },
    ];
    for (const rm of reminders) {
      const due: Credit[] = await rest('GET', 'event_day_off_credits?redeemed_date=is.null&' + rm.col + '=is.null'
        + '&expires_at=gte.' + addDays(today, rm.from) + '&expires_at=lte.' + addDays(today, rm.to) + sel) || [];
      for (const c of due) {
        if (daysBetween(myDateOf(c.created_at), c.expires_at!) < rm.minNotice) continue;
        const claimed = await rest('PATCH', 'event_day_off_credits?id=eq.' + c.id + '&' + rm.col + '=is.null&redeemed_date=is.null', { [rm.col]: now.toISOString() });
        if (!claimed || !claimed.length || !c.staff_email) continue;
        result.edoExpiring++;
        const left = daysBetween(today, c.expires_at!);
        const when = left <= 0 ? 'today' : left === 1 ? 'tomorrow' : 'in ' + left + ' days';
        result.sent += await pushTo(c.staff_email, {
          title: rm.final ? '⏳ Final reminder: your Event Day Off expires ' + when : '⏳ Your Event Day Off expires ' + when,
          body: short(c.reason, 60) + ': pick a day off on or before ' + dayLabel(c.expires_at!) + ', or it can’t be used. Tap to choose your day.',
          url: './?open=edo&credit=' + c.id, tag: 'edo-expiry-' + c.id,
        }, EDO_TTL);
      }
    }

    // 7. The picked day off is coming up: 2 days before (or the day before,
    //    if a run was missed). Only if it was picked at least 3 days ahead.
    //    day_reminded_for holds the date reminded about, so when the date
    //    changes (by the staff member or HR) the new one is reminded again.
    const coming: (Credit & { redeemed_at: string | null; day_reminded_for: string | null })[] = await rest('GET',
      'event_day_off_credits?redeemed_date=gte.' + addDays(today, 1) + '&redeemed_date=lte.' + addDays(today, EDO_DAY_BEFORE)
      + '&select=id,staff_email,reason,redeemed_date,redeemed_at,day_reminded_for') || [];
    for (const c of coming) {
      const day = c.redeemed_date!;
      if (c.day_reminded_for === day) continue;
      if (c.redeemed_at && daysBetween(myDateOf(c.redeemed_at), day) < EDO_DAY_BEFORE + 1) continue;
      const claimed = await rest('PATCH', 'event_day_off_credits?id=eq.' + c.id + '&redeemed_date=eq.' + day
        + '&or=(day_reminded_for.is.null,day_reminded_for.neq.' + day + ')', { day_reminded_for: day });
      if (!claimed || !claimed.length || !c.staff_email) continue;
      result.edoComingUp++;
      const left = daysBetween(today, day);
      result.sent += await pushTo(c.staff_email, {
        title: '📅 Reminder: your Event Day Off is ' + (left === 1 ? 'tomorrow, ' : 'on ') + dayLabel(day),
        body: short(c.reason, 70) + '. Enjoy your day off! Need a different day? '
          + (left === 1 ? 'You can still change it today.' : 'You can change it until ' + dayLabel(addDays(day, -1)) + '.'),
        url: './?open=edo&credit=' + c.id, tag: 'edo-day-' + c.id,
      }, EDO_TTL);
    }
  }
}

// 8-9. Personal Time Off planned ahead (time_off_reminders; see
//      docs/timeoff-plan-ahead.sql and js/timeoff-plan.js).
type Plan = { id: number; staff_name: string; staff_email: string; reason: string; planned_date: string; planned_time: string; created_at: string | null; start_reminded_at: string | null };
function planAt(p: Plan): Date { return new Date(p.planned_date + 'T' + String(p.planned_time).slice(0, 5) + ':00+08:00'); }

async function personalPlanSteps(now: Date, result: Record<string, number>) {
  const today = myToday(now);
  const plans: Plan[] = await rest('GET', 'time_off_reminders?used=eq.false&planned_date=gte.' + addDays(today, -1) + '&planned_date=lte.' + today
    + '&select=id,staff_name,staff_email,reason,planned_date,planned_time,created_at,start_reminded_at') || [];
  for (const p of plans) {
    const at = planAt(p), ms = at.getTime() - now.getTime();
    // 8. "Your Time Off starts at 3:00 PM" -- 10 minutes before, only if it
    //    was planned at least 10 minutes ahead. A changed time clears
    //    start_reminded_at, so the new time is reminded again.
    if (ms > 0) {
      if (ms > HEADS_UP_MS || p.start_reminded_at) continue;
      if (p.created_at && new Date(p.created_at).getTime() > at.getTime() - HEADS_UP_MS) continue;
      const claimed = await rest('PATCH', 'time_off_reminders?id=eq.' + p.id + '&used=eq.false&start_reminded_at=is.null', { start_reminded_at: now.toISOString() });
      if (!claimed || !claimed.length) continue;
      result.personalSoon++;
      result.sent += await pushTo(p.staff_email, {
        title: '🚶 Your Time Off starts at ' + myClock(at.toISOString()),
        body: short(p.reason, 80) + '. Not going, or need a different time? Tap to change or cancel.',
        url: './?open=timeoff', tag: 'to-start-' + p.id,
      });
      continue;
    }
    // 9. Start time reached: it becomes a normal Time Off record. The app does
    //    the same when it's opened; claiming (used false -> true) first means
    //    only one of them ever does. Never back-dated into an earlier day, and
    //    not while they're already out (it waits until that one ends).
    if (myDateOf(at.toISOString()) !== today) { await rest('PATCH', 'time_off_reminders?id=eq.' + p.id + '&used=eq.false', { used: true }); continue; }
    const openP = await rest('GET', 'time_off_records?staff_email=eq.' + encodeURIComponent(p.staff_email) + '&time_in=is.null&entry_type=neq.voided&entry_type=neq.cancel_pending&select=id&limit=1') || [];
    if (openP.length) continue;
    const openW = await rest('GET', 'work_outings?staff_email=eq.' + encodeURIComponent(p.staff_email) + '&time_in=is.null&entry_type=neq.voided&time_out=lte.' + encodeURIComponent(now.toISOString()) + '&select=id&limit=1') || [];
    if (openW.length) continue;
    const claimed = await rest('PATCH', 'time_off_reminders?id=eq.' + p.id + '&used=eq.false', { used: true });
    if (!claimed || !claimed.length) continue;
    await rest('POST', 'time_off_records', { staff_name: p.staff_name, staff_email: p.staff_email, reason: p.reason, time_out: at.toISOString(), planned_time_out: at.toISOString() });
    result.personalStarted++;
  }
}

// 10-11. Forgot to tap I'm Back on personal Time Off.
type Trip = { id: number; staff_email: string; reason: string; time_out: string; time_in: string | null; fix_time_in: string | null; fix_status: string | null; duration_minutes: number | null };
async function personalFixSteps(now: Date, result: Record<string, number>) {
  // 10. 1h 45m in and still out: one reminder, 15 minutes before the limit.
  const from = encodeURIComponent(new Date(now.getTime() - TRIP_CAP_MS).toISOString());
  const to = encodeURIComponent(new Date(now.getTime() - STILL_OUT_MS).toISOString());
  const out: Trip[] = await rest('GET', 'time_off_records?time_in=is.null&entry_type=neq.voided&entry_type=neq.cancel_pending&fix_status=is.null&still_out_notified_at=is.null'
    + '&time_out=gte.' + from + '&time_out=lte.' + to + '&select=id,staff_email,reason,time_out,time_in,fix_time_in,fix_status,duration_minutes') || [];
  for (const r of out) {
    const claimed = await rest('PATCH', 'time_off_records?id=eq.' + r.id + '&still_out_notified_at=is.null&time_in=is.null', { still_out_notified_at: now.toISOString() });
    if (!claimed || !claimed.length) continue;
    result.personalStillOut++;
    result.sent += await pushTo(r.staff_email, {
      title: '🚶 Still out? ' + short(r.reason, 40),
      body: "You've been out 1h 45m. Back already? Tap I'm Back now. The 2-hour limit is in 15 min.",
      url: './?open=timeoff', tag: 'to-still-' + r.id,
    });
  }
  // 11. HR decided on a "fix my Time In" request (in the last day).
  const since = encodeURIComponent(new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString());
  const decided: Trip[] = await rest('GET', 'time_off_records?fix_status=in.(approved,rejected)&fix_notified_at=is.null&fix_reviewed_at=gte.' + since
    + '&select=id,staff_email,reason,time_out,time_in,fix_time_in,fix_status,duration_minutes') || [];
  for (const r of decided) {
    const claimed = await rest('PATCH', 'time_off_records?id=eq.' + r.id + '&fix_notified_at=is.null', { fix_notified_at: now.toISOString() });
    if (!claimed || !claimed.length) continue;
    result.personalFixed++;
    const ok = r.fix_status === 'approved' && r.time_in;
    const hrs = Math.max(1, Math.ceil((r.duration_minutes || 0) / 60));
    result.sent += await pushTo(r.staff_email, ok ? {
      title: '✓ Time In fixed',
      body: 'HR set your Time In for "' + short(r.reason, 40) + '" to ' + myClock(r.time_in!) + ' (' + hrs + 'h charged).',
      url: './?open=timeoff', tag: 'to-fix-' + r.id,
    } : {
      title: 'Time In request not approved',
      body: 'HR didn\'t approve the Time In you asked for "' + short(r.reason, 40) + '". Please open Time Off and request a cancellation.',
      url: './?open=timeoff', tag: 'to-fix-' + r.id,
    }, 24 * 60 * 60);
  }
}

// 13. 50 minutes out: tap I'm Back before the hour to stay at 1h charged.
async function personalHourStep(now: Date, result: Record<string, number>) {
  const from = encodeURIComponent(new Date(now.getTime() - 60 * 60 * 1000).toISOString());
  const to = encodeURIComponent(new Date(now.getTime() - 50 * 60 * 1000).toISOString());
  const out: Trip[] = await rest('GET', 'time_off_records?time_in=is.null&entry_type=neq.voided&entry_type=neq.cancel_pending&fix_status=is.null&hour_notified_at=is.null'
    + '&time_out=gt.' + from + '&time_out=lte.' + to + '&select=id,staff_email,reason,time_out,time_in,fix_time_in,fix_status,duration_minutes') || [];
  for (const r of out) {
    const claimed = await rest('PATCH', 'time_off_records?id=eq.' + r.id + '&hour_notified_at=is.null&time_in=is.null', { hour_notified_at: now.toISOString() });
    if (!claimed || !claimed.length) continue;
    result.personalHour++;
    const by = new Date(new Date(r.time_out).getTime() + 60 * 60 * 1000).toISOString();
    result.sent += await pushTo(r.staff_email, {
      title: '🚶 Still out? ' + short(r.reason, 40),
      body: "Tap I'm Back before " + myClock(by) + ' to keep it at 1h.',
      url: './?open=timeoff', tag: 'to-hour-' + r.id,
    }, 10 * 60);
  }
}

// 12. Birthday notification, from 6:00 AM Malaysia time.
async function birthdayStep(now: Date, result: Record<string, number>) {
  const local = new Date(now.getTime() + MY_OFFSET_MS);
  if (local.getUTCHours() < 6) return;
  const today = myToday(now), m = local.getUTCMonth() + 1, d = local.getUTCDate();
  const y = local.getUTCFullYear(), leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  const days = (m === 2 && d === 28 && !leap) ? '(28,29)' : '(' + d + ')';
  const notYet = '&or=(birthday_pushed_on.is.null,birthday_pushed_on.neq.' + today + ')';
  const people: { email: string; full_name: string | null; birthday_wished_on: string | null }[] = await rest('GET',
    'profiles?role=neq.pending&birth_month=eq.' + m + '&birth_day=in.' + days + notYet + '&select=email,full_name,birthday_wished_on') || [];
  for (const p of people) {
    const claimed = await rest('PATCH', 'profiles?email=eq.' + encodeURIComponent(p.email) + notYet, { birthday_pushed_on: today });
    if (!claimed || !claimed.length) continue;
    if (p.birthday_wished_on === today) continue; // already saw the gift box in the app
    result.birthdays++;
    result.sent += await pushTo(p.email, {
      title: '🎂 Happy Birthday, ' + short(p.full_name || 'there', 40) + '!',
      body: 'Wishing you a wonderful day ahead.',
      url: './', tag: 'bday-' + today,
    }, 18 * 60 * 60);
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders() });
  const now = new Date();
  const nowIso = encodeURIComponent(now.toISOString());
  const lateIso = encodeURIComponent(new Date(now.getTime() - LATE_LIMIT_MS).toISOString());
  const open = 'time_in=is.null&entry_type=neq.voided';
  const result: Record<string, number> = { startingSoon: 0, stillOut: 0, closed: 0, edoGranted: 0, edoMoved: 0, edoExpiring: 0, edoComingUp: 0, personalSoon: 0, personalStarted: 0, personalStillOut: 0, personalFixed: 0, personalHour: 0, birthdays: 0, sent: 0 };
  let edoError = '', planError = '', fixError = '', hourError = '', bdayError = '';

  try {
    // 1. Planned outings starting in the next 10 minutes. Only ones planned
    //    at least 10 minutes ahead (no reminder for something just keyed in),
    //    and never once the start time has passed.
    const soonIso = encodeURIComponent(new Date(now.getTime() + HEADS_UP_MS).toISOString());
    const starting: Outing[] = await rest('GET', 'work_outings?' + open + '&planned_time_out=not.is.null&start_notified_at=is.null'
      + '&time_out=gt.' + nowIso + '&time_out=lte.' + soonIso + '&select=id,staff_email,purpose,time_out,back_by,rest_of_day,created_at') || [];
    for (const r of starting) {
      if (r.created_at && new Date(r.created_at).getTime() > new Date(r.time_out).getTime() - HEADS_UP_MS) continue;
      const claimed = await rest('PATCH', 'work_outings?id=eq.' + r.id + '&start_notified_at=is.null', { start_notified_at: now.toISOString() });
      if (!claimed || !claimed.length) continue;
      result.startingSoon++;
      result.sent += await pushTo(r.staff_email, {
        title: '📅 Your work outing starts at ' + myClock(r.time_out),
        body: short(r.purpose, 80) + '. Running late or not going? Tap to change.',
        url: './?open=work-change', tag: 'wo-start-' + r.id,
      });
    }

    // 2. Still out after the back-by time.
    const late: Outing[] = await rest('GET', 'work_outings?' + open + '&rest_of_day=is.false&back_by_notified_at=is.null'
      + '&back_by=lte.' + nowIso + '&back_by=gte.' + lateIso + '&time_out=lte.' + nowIso + '&select=id,staff_email,purpose,time_out,back_by,rest_of_day') || [];
    for (const r of late) {
      const claimed = await rest('PATCH', 'work_outings?id=eq.' + r.id + '&back_by_notified_at=is.null&time_in=is.null', { back_by_notified_at: now.toISOString() });
      if (!claimed || !claimed.length) continue;
      result.stillOut++;
      result.sent += await pushTo(r.staff_email, {
        title: '⏰ Still out for work?',
        body: short(r.purpose, 80) + ': you planned to be back by ' + myClock(r.back_by!) + ". Back already? Tap I'm Back. Need more time? Set a new back-by time.",
        url: './?open=work', tag: 'wo-back-' + r.id,
      });
    }

    // 3. "Not coming back today" outings past closing time.
    const rest_: Outing[] = await rest('GET', 'work_outings?' + open + '&rest_of_day=is.true&time_out=lte.' + nowIso + '&select=id,staff_email,purpose,time_out,back_by,rest_of_day') || [];
    for (const r of rest_) {
      let end = closingFor(r.time_out);
      if (end.getTime() < new Date(r.time_out).getTime()) end = new Date(r.time_out);
      if (now.getTime() < end.getTime()) continue;
      const mins = Math.max(0, Math.round((end.getTime() - new Date(r.time_out).getTime()) / 60000));
      const done = await rest('PATCH', 'work_outings?id=eq.' + r.id + '&time_in=is.null', { time_in: end.toISOString(), duration_minutes: mins });
      if (done && done.length) result.closed++;
    }

    // 4-7. Event Day Off.
    try { await eventDayOffSteps(now, result); } catch (e) { edoError = String(e); }

    // 8-9. Personal Time Off planned ahead.
    try { await personalPlanSteps(now, result); } catch (e) { planError = String(e); }

    // 10-11. Forgot I'm Back: "Still out?" and HR's decision.
    try { await personalFixSteps(now, result); } catch (e) { fixError = String(e); }

    // 12. Birthday notification.
    try { await birthdayStep(now, result); } catch (e) { bdayError = String(e); }

    // 13. 50 minutes out: tap I'm Back before the hour (own try: needs
    //     docs/timeoff-still-out.sql).
    try { await personalHourStep(now, result); } catch (e) { hourError = String(e); }

    return new Response(JSON.stringify({ ok: true, ...result, ...(edoError ? { edoError } : {}), ...(planError ? { planError } : {}), ...(fixError ? { fixError } : {}), ...(bdayError ? { bdayError } : {}), ...(hourError ? { hourError } : {}) }), { headers: { 'Content-Type': 'application/json', ...corsHeaders() } });
  } catch (e) {
    return new Response(JSON.stringify({ ok: false, error: String(e), ...result }), { status: 200, headers: { 'Content-Type': 'application/json', ...corsHeaders() } });
  }
});
```

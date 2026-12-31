import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { stripVTControlCharacters } from 'node:util';
import { Log, LogLevel, Miniflare, convertV4MiniflareOptions } from 'miniflare';

test('the board requires a redeemable code sent to the owner and protects each session', async (t) => {
  const origin = 'https://board-auth.test';
  const owner = 'owner@example.com';
  const deliveries = [];
  const log = new class extends Log {
    log(message) {
      const text = stripVTControlCharacters(message);
      if (text.includes('send_email binding called')) deliveries.push(text);
    }
  }(LogLevel.INFO);
  const worker = new Miniflare(convertV4MiniflareOptions({
    log,
    compatibilityDate: '2026-11-16',
    compatibilityFlags: ['nodejs_compat'],
    modules: true,
    scriptPath: 'dist/task_board_starter/index.js',
    d1Databases: ['DB'],
    bindings: {
      AUTH_MODE: 'board',
      BOARD_ORIGIN: origin,
      OWNER_EMAIL: owner,
      OTP_SIGNING_KEY: crypto.randomUUID() + crypto.randomUUID(),
      LOGIN_FROM: 'tasks@sender.example.com',
    },
    email: { send_email: [{ name: 'LOGIN_EMAIL', destination_address: owner }] },
    serviceBindings: {
      ASSETS: (request) => new Response(new URL(request.url).pathname),
    },
  }));
  t.after(() => worker.dispose());

  const db = await worker.getD1Database('DB');
  for (const name of ['0001_board.sql', '0002_board_auth.sql', '0003_task_order.sql']) {
    const sql = await readFile('migrations/' + name, 'utf8');
    await db.batch(sql.split(';').map((part) => part.trim()).filter(Boolean).map((part) => db.prepare(part)));
  }

  const get = (path, session) => worker.dispatchFetch(origin + path, {
    redirect: 'manual',
    headers: session ? { Cookie: session } : {},
  });
  const submit = (path, fields, cookie, formOrigin = origin) => worker.dispatchFetch(origin + path, {
    method: 'POST',
    redirect: 'manual',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Origin: formOrigin,
      ...(cookie ? { Cookie: cookie } : {}),
    },
    body: new URLSearchParams(fields),
  });
  const findCookie = (response, prefix) => {
    const cookie = response.headers.getSetCookie().find((cookie) => cookie.startsWith(prefix));
    assert.ok(cookie);
    assert.match(cookie, /; Secure; HttpOnly; SameSite=Lax$/);
    return cookie.split(';')[0];
  };
  const allowNextSend = () => db.prepare('UPDATE login_delivery_budget SET next_send_at = 0').run();
  const challenge = async () => {
    const deliveredBefore = deliveries.length;
    const response = await submit('/auth/request-code', { email: owner });
    assert.equal(response.status, 303);
    assert.equal(response.headers.get('Location'), '/login/code');
    for (let attempt = 0; attempt < 50 && deliveries.length === deliveredBefore; attempt++) await delay(20);
    assert.equal(deliveries.length, deliveredBefore + 1);
    const mail = deliveries[deliveredBefore];
    assert.equal(mail.match(/^To: (.+)$/m)?.[1], owner);
    const file = mail.match(/^Text: (.+)$/m)?.[1];
    assert.ok(file);
    return {
      code: (await readFile(file, 'utf8')).match(/\b\d{6}\b/)[0],
      cookie: findCookie(response, '__Host-sd_tasks_challenge='),
    };
  };

  const root = await get('/');
  assert.equal(root.status, 303);
  assert.equal(root.headers.get('Location'), '/login');
  assert.equal((await get('/api/board')).status, 401);
  assert.equal((await get('/assets/index.js')).status, 303);
  assert.equal((await get('/logo.svg')).status, 200);
  const login = await get('/login');
  assert.match(await login.text(), /<img[^>]+alt="[^"]+"/);
  assert.match(login.headers.get('Content-Security-Policy'), /form-action 'self'/);
  assert.equal(login.headers.get('Referrer-Policy'), 'same-origin');

  const crossOrigin = await submit('/auth/request-code', { email: owner }, null, 'https://elsewhere.test');
  assert.equal(crossOrigin.status, 403);

  for (const email of ['unapproved@example.net', 'another@example.com']) {
    const rejected = await submit('/auth/request-code', { email });
    assert.equal(rejected.status, 303);
    assert.equal(rejected.headers.get('Location'), '/login/code');
    const dummy = findCookie(rejected, '__Host-sd_tasks_challenge=');
    assert.equal((await submit('/auth/verify-code', { code: '123456' }, dummy)).status, 400);
  }
  assert.equal(deliveries.length, 0);

  const first = await challenge();
  assert.equal((await submit('/auth/request-code', { email: owner })).status, 429);
  assert.equal(deliveries.length, 1);
  assert.equal((await submit('/auth/verify-code', { code: first.code })).status, 400);

  const wrong = first.code === '654321' ? '123456' : '654321';
  for (let attempt = 0; attempt < 5; attempt++) {
    assert.equal((await submit('/auth/verify-code', { code: wrong }, first.cookie)).status, 400);
  }
  assert.equal((await submit('/auth/verify-code', { code: first.code }, first.cookie)).status, 400);

  await allowNextSend();
  const expired = await challenge();
  await db.prepare('UPDATE login_challenges SET expires_at = 0').run();
  assert.equal((await submit('/auth/verify-code', { code: expired.code }, expired.cookie)).status, 400);

  await allowNextSend();
  const good = await challenge();
  const results = await Promise.all(Array.from({ length: 2 }, () =>
    submit('/auth/verify-code', { code: good.code }, good.cookie),
  ));
  assert.deepEqual(results.map((result) => result.status).sort(), [303, 400]);
  const session = findCookie(results.find((result) => result.status === 303), '__Host-sd_tasks_session=');
  const signedIn = await get('/', session);
  assert.equal(signedIn.status, 200);
  assert.equal(signedIn.headers.get('Referrer-Policy'), 'same-origin');
  const board = await get('/api/board', session);
  assert.equal(board.status, 200);
  const { boardSignIn, today } = await board.json();
  assert.equal(boardSignIn, true);

  const taskId = crypto.randomUUID();
  const saveTask = (cookie) => worker.dispatchFetch(origin + '/api/tasks/' + taskId, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Origin: origin, Cookie: cookie },
    body: JSON.stringify({ title: 'Check sign-in', projectId: null, description: null, scheduledOn: today }),
  });
  assert.equal((await saveTask('')).status, 401);
  assert.equal((await saveTask(session)).status, 200);
  const reloaded = await (await get('/api/board', session)).json();
  assert.equal(reloaded.tasks.find((task) => task.id === taskId)?.title, 'Check sign-in');

  assert.equal((await submit('/auth/sign-out', {}, session, 'https://elsewhere.test')).status, 403);
  assert.equal((await submit('/auth/sign-out', {}, session)).status, 303);
  assert.equal((await get('/api/board', session)).status, 401);
});

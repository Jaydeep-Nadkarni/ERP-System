'use strict';
/** Checks a running ERP that was filled with demo data (deploy/vps/ci-test.sh). Never run it against the live server. */
const base = process.env.SMOKE_URL || 'http://127.0.0.1:4000';
const password = process.env.DEMO_PASSWORD;
let failed = 0;
const check = (name, ok, info) => { if (!ok) failed += 1; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || info === undefined ? '' : ` -> ${JSON.stringify(info).slice(0, 300)}`}`); };
async function call(method, path, { token, body, origin } = {}) {
  const r = await fetch(`${base}${path}`, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}), ...(origin ? { origin } : {}) }, body: body && JSON.stringify(body) });
  const text = await r.text();
  let json; try { json = JSON.parse(text); } catch { /* html */ }
  return { status: r.status, body: json, text };
}
const api = (m, p, o) => call(m, `/api/v1${p}`, o);
const login = (username, pw = password) => api('POST', '/auth/login', { body: { username, password: pw } });

(async () => {
  const health = await call('GET', '/api/health');
  check('health', health.status === 200 && health.body.db === 'up', health.body);
  const page = await call('GET', '/login');
  check('web app is served', page.status === 200 && /<div id="root">/.test(page.text));
  const asset = /src="(\/assets\/[^"]+\.js)"/.exec(page.text);
  check('web app script is served', !!asset && (await call('GET', asset[1])).status === 200);

  const HR = ['/hr/staff', '/hr/payroll', '/hr/salary-slips'];
  for (const p of HR) check(`${p} needs a sign-in`, (await api('GET', p)).status === 401);
  check('wrong password is refused', (await login('admin', 'wrong')).status === 401);
  const admin = (await login('admin')).body?.token;
  check('admin signs in', !!admin);
  for (const p of ['/auth/me', '/meta', '/notifications', '/production/entries', '/customer-pos', '/dispatches', '/inventory/stock', '/hr/staff', '/admin/users', '/auth/credentials']) {
    const r = await api('GET', p, { token: admin });
    check(`GET ${p}`, r.status === 200, r.body);
  }
  const store = (await login('store.user')).body?.token;
  check('store user signs in', !!store);
  for (const p of HR) check(`store user cannot see ${p}`, (await api('GET', p, { token: store })).status === 403);
  check('store user cannot see users', (await api('GET', '/admin/users', { token: store })).status === 403);

  const device = await api('POST', '/auth/credentials/device', { token: admin, body: { label: 'CI phone' } });
  check('fingerprint: turn on', device.status === 201 || /new password/i.test(device.body?.error?.message || ''), device.body);
  if (device.status === 201) {
    const { credentialId, secret } = device.body;
    check('fingerprint: sign in', (await api('POST', '/auth/login/device', { body: { credentialId, secret } })).status === 200);
    check('fingerprint: wrong key is refused', (await api('POST', '/auth/login/device', { body: { credentialId, secret: 'x'.repeat(43) } })).status === 401);
  }
  const options = await api('POST', '/auth/login/passkey/options', { origin: 'https://localhost' });
  check('fingerprint: website options', options.status === 200 && !!options.body.options?.challenge, options.body);

  console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

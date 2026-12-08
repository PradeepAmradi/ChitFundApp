const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { createServer } = require('node:http');
const { readFile } = require('node:fs/promises');
const { existsSync } = require('node:fs');
const { resolve, sep, extname } = require('node:path');
const { chromium } = require('playwright');

const root = resolve(__dirname, '..');
let server;
let browser;
let baseURL;

before(async () => {
    server = createServer(async (request, response) => {
        const path = resolve(root, '.' + new URL(request.url, 'http://localhost').pathname);
        if (!path.startsWith(root + sep)) return response.writeHead(403).end();
        try {
            const content = await readFile(path);
            response.writeHead(200, { 'Content-Type': {
                '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css'
            }[extname(path)] || 'application/octet-stream' });
            response.end(content);
        } catch (error) {
            response.writeHead(error.code === 'ENOENT' ? 404 : 500).end();
        }
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    baseURL = `http://127.0.0.1:${server.address().port}`;
    browser = await chromium.launch();
});

after(async () => {
    if (browser) await browser.close();
    if (server) await new Promise(resolve => server.close(resolve));
});

async function openExplorer(t, origin = baseURL) {
    const context = await browser.newContext();
    t.after(() => context.close());
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    t.after(() => assert.deepEqual(errors, []));
    await page.goto(`${origin}/api-docs.html`);
    await page.waitForSelector('[data-operation="login"]');
    return page;
}

async function execute(page, id) {
    const panel = page.locator(`[data-operation="${id}"]`);
    await panel.evaluate(node => { node.open = true; });
    await panel.locator('.execute').click();
    await page.waitForFunction(id => {
        const status = document.querySelector(`[data-operation="${id}"] .response-status`);
        return status.textContent && status.textContent !== 'Sending request...';
    }, id);
    return panel;
}

test('catalog covers the union of available Ktor and .NET routes', async t => {
    const page = await openExplorer(t);
    const actual = await page.evaluate(() => API_OPERATIONS.map(op => `${op.method} ${op.path}`).sort());
    const kotlinRoot = resolve(root, '../backend/src/jvmMain/kotlin/com/chitfund/backend');
    const ktor = [];
    for (const [file, prefix] of [
        ['plugins/Routing.kt', ''],
        ['routes/AuthRoutes.kt', '/api/v1/auth'],
        ['routes/OAuthRoutes.kt', '/api/v1/auth/oauth'],
        ['routes/UserRoutes.kt', '/api/v1/users'],
        ['routes/ChitRoutes.kt', '/api/v1/chits']
    ]) {
        let source = await readFile(resolve(kotlinRoot, file), 'utf8');
        if (!prefix) source = source.split('// API routes')[0];
        for (const match of source.matchAll(/\b(get|post|put)(?:\("([^"]+)"\))?\s*\{/g)) {
            ktor.push(`${match[1].toUpperCase()} ${prefix}${match[2] || ''}`);
        }
    }
    assert.equal(new Set(actual).size, actual.length, 'No duplicate operations');
    for (const route of ktor) assert.ok(actual.includes(route), `Missing Ktor operation: ${route}`);
    const dotnetRoot = resolve(root, '../backend/dotnet');
    await t.test('.NET route coverage', {
        skip: !existsSync(resolve(dotnetRoot, 'Program.cs')) && '.NET host sources are not present in this checkout'
    }, async () => {
    const program = await readFile(resolve(dotnetRoot, 'Program.cs'), 'utf8');
    const oauth = await readFile(resolve(dotnetRoot, 'OAuthRoutes.cs'), 'utf8');
    const dotnet = [];
    for (const [source, prefix] of [[program, ''], [oauth, '/api/v1/auth/oauth']]) {
        for (const match of source.matchAll(/\b(app|api|oauth)\.Map(Get|Post|Put)\("([^"]+)"\s*,/g)) {
            dotnet.push(`${match[2].toUpperCase()} ${prefix || (match[1] === 'api' ? '/api/v1' : '')}${match[3]}`);
        }
    }
    assert.match(oauth, /MapGet\("\/" \+ name,/);
    assert.match(oauth, /MapGet\("\/" \+ name \+ "\/callback",/);
    const providerList = oauth.match(/in new\[\] \{([^}]*)\}/)?.[1] ?? '';
    const providers = [...providerList.matchAll(/\("([^"]+)", "[^"]+"\)/g)].map(match => match[1]);
    assert.deepEqual(providers, ['google', 'microsoft']);
    for (const provider of providers) {
        dotnet.push(`GET /api/v1/auth/oauth/${provider}`, `GET /api/v1/auth/oauth/${provider}/callback`);
    }
    for (const route of dotnet) assert.ok(actual.includes(route), `Missing .NET operation: ${route}`);
    });
});

test('OTP and wrapped refresh responses authorize requests without sharing app tokens', async t => {
    const page = await openExplorer(t);
    await page.evaluate(() => localStorage.setItem('authToken', 'app-session'));
    await page.route('**/api/v1/**', async route => {
        const request = route.request();
        const path = new URL(request.url()).pathname;
        const auth = request.headers().authorization;
        let body;
        if (path.endsWith('/verify-otp')) {
            assert.equal(auth, undefined);
            body = { success: true, token: 'access-one', refreshToken: 'refresh-one' };
        } else if (path.endsWith('/refresh')) {
            assert.equal(auth, undefined);
            assert.deepEqual(request.postDataJSON(), { refreshToken: 'refresh-one' });
            body = { success: true, data: { accessToken: 'access-two', refreshToken: 'refresh-two' } };
        } else if (path.endsWith('/logout')) {
            assert.deepEqual(request.postDataJSON(), { refreshToken: 'refresh-two' });
            body = { success: true, message: 'Revoked' };
        } else {
            assert.equal(auth, 'Bearer access-two');
            body = { success: true, data: { name: 'Tester' } };
        }
        await route.fulfill({ contentType: 'application/json', body: JSON.stringify(body) });
    });
    await execute(page, 'verify-otp');
    assert.equal(await page.inputValue('#access-token'), 'access-one');
    const refresh = page.locator('[data-operation="refresh"]');
    await refresh.evaluate(node => { node.open = true; });
    await refresh.locator('.secondary').click();
    await execute(page, 'refresh');
    assert.equal(await page.inputValue('#refresh-token'), 'refresh-two');
    const profile = await execute(page, 'profile');
    assert.match(await profile.locator('.request-preview').textContent(), /Bearer <redacted>/);
    assert.doesNotMatch(await profile.locator('.request-preview').textContent(), /access-two/);
    assert.equal(await page.evaluate(() => localStorage.getItem('authToken')), 'app-session');
    const logout = page.locator('[data-operation="logout"]');
    await logout.evaluate(node => { node.open = true; });
    await logout.locator('.secondary').click();
    await execute(page, 'logout');
    assert.equal(await page.inputValue('#access-token'), '');
    assert.equal(await page.inputValue('#refresh-token'), '');
});

test('path and query encoding, JSON validation, and browser redirects', async t => {
    const page = await openExplorer(t);
    const requests = [];
    await page.route('**/api/v1/chits/**', async route => {
        requests.push({ url: route.request().url(), body: route.request().postDataJSON() });
        await route.fulfill({ status: 409, contentType: 'application/json', body: '{"success":false,"message":"Conflict"}' });
    });
    const join = page.locator('[data-operation="join"]');
    await join.evaluate(node => { node.open = true; });
    await page.fill('#join-id', 'fund /?#');
    await page.fill('#join-body', '{broken');
    await execute(page, 'join');
    assert.match(await join.locator('.response-status').textContent(), /valid JSON/);
    assert.equal(requests.length, 0);
    await page.fill('#join-body', '{"chitId":"{id}"}');
    await execute(page, 'join');
    assert.deepEqual(requests, [{ url: `${baseURL}/api/v1/chits/fund%20%2F%3F%23/join`, body: { chitId: 'fund /?#' } }]);
    assert.match(await join.locator('.response-status').textContent(), /HTTP 409/);
    const callback = page.locator('[data-operation="google-callback"]');
    await callback.evaluate(node => { node.open = true; });
    await page.fill('#google-callback-code', 'a+&b');
    await page.fill('#google-callback-state', 'test state');
    await execute(page, 'google-callback');
    const link = callback.locator('.response-body a');
    const url = new URL(await link.getAttribute('href'));
    assert.equal(url.searchParams.get('code'), 'a+&b');
    assert.equal(url.searchParams.get('state'), 'test state');
    assert.equal(await link.getAttribute('rel'), 'noopener noreferrer');
});

test('plain text, empty, unsafe HTML, and network error responses remain inspectable', async t => {
    const page = await openExplorer(t);
    for (const response of [
        { status: 200, contentType: 'text/plain', body: 'Chit Fund Backend API - Version 1.0' },
        { status: 204, body: '' },
        { status: 502, contentType: 'text/html', body: '<img src=x onerror="window.injected=true">' }
    ]) {
        await page.route('**/api', route => route.fulfill(response));
        const panel = await execute(page, 'api');
        assert.match(await panel.locator('.response-status').textContent(), new RegExp(`HTTP ${response.status}`));
        assert.equal(await panel.locator('.response-body').textContent(), response.body || '(empty body)');
        assert.equal(await page.evaluate(() => window.injected), undefined);
        assert.equal(await panel.locator('.response-body img').count(), 0);
        await page.unroute('**/api');
    }
    await page.route('**/health', route => route.abort());
    const health = await execute(page, 'health');
    assert.match(await health.locator('.response-status').textContent(), /Request failed/);
    assert.equal(await health.locator('.execute').isEnabled(), true);
});

test('backend switching clears tokens; filtering and layout work on mobile', async t => {
    const page = await openExplorer(t);
    await page.fill('#access-token', 'private-access');
    await page.fill('#refresh-token', 'private-refresh');
    await page.fill('#baseUrl', 'http://localhost:9090');
    assert.equal(await page.inputValue('#access-token'), '');
    assert.equal(await page.inputValue('#refresh-token'), '');
    await page.fill('#endpoint-search', 'members/review');
    assert.equal(await page.locator('.endpoint:visible').count(), 1);
    assert.equal(await page.locator('#operation-count').textContent(), '1 of 25 operations');
    await page.fill('#endpoint-search', 'no-such-operation');
    assert.equal(await page.locator('.operation-group:visible').count(), 0);
    await page.fill('#endpoint-search', '');
    for (const width of [1440, 768, 390, 320]) {
        await page.setViewportSize({ width, height: 900 });
        await page.locator('[data-operation="create-chit"]').evaluate(node => { node.open = true; });
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `Fits ${width}px`);
    }
    await page.reload();
    assert.equal(await page.inputValue('#access-token'), '');
    assert.equal(await page.inputValue('#baseUrl'), baseURL);
});

test('explorer executes real system and unauthorized API calls on either live host', {
    skip: !process.env.API_EXPLORER_ORIGIN
}, async t => {
    const origin = process.env.API_EXPLORER_ORIGIN;
    assert.ok(/^http:\/\/127\.0\.0\.1:\d+$/.test(origin), 'Only a local test backend is allowed');
    const page = await openExplorer(t, origin);
    for (const id of ['api', 'health', 'ready']) {
        const panel = await execute(page, id);
        assert.match(await panel.locator('.response-status').textContent(), /HTTP 200/);
    }
    const profile = await execute(page, 'profile');
    assert.match(await profile.locator('.response-status').textContent(), /HTTP 401/);
    assert.match(await profile.locator('.response-body').textContent(), /Authentication required/);
});

test('live OTP login, profile, chit creation, settlement ledger, refresh and logout work through the explorer', {
    skip: !process.env.API_EXPLORER_ORIGIN || !process.env.API_EXPLORER_OTP_LOG
}, async t => {
    const origin = process.env.API_EXPLORER_ORIGIN;
    assert.ok(/^http:\/\/127\.0\.0\.1:\d+$/.test(origin), 'Only a local test backend is allowed');
    const page = await openExplorer(t, origin);
    const login = await execute(page, 'login');
    assert.match(await login.locator('.response-status').textContent(), /HTTP 200/);
    const log = await readFile(process.env.API_EXPLORER_OTP_LOG, 'utf8');
    const otp = [...log.matchAll(/Generated OTP for tester@example\.com: (\d{6})/g)].at(-1)?.[1];
    assert.ok(otp, 'Isolated console-OTP backend issued a code');
    await page.locator('[data-operation="verify-otp"]').evaluate(node => { node.open = true; });
    await page.fill('#verify-otp-body', JSON.stringify({ email: 'tester@example.com', otp }));
    const verify = await execute(page, 'verify-otp');
    assert.match(await verify.locator('.response-status').textContent(), /HTTP 200/);
    assert.ok(await page.inputValue('#access-token'));
    const profile = await execute(page, 'profile');
    assert.match(await profile.locator('.response-status').textContent(), /HTTP 200/);
    const created = await execute(page, 'create-chit');
    assert.match(await created.locator('.response-status').textContent(), /HTTP 201/);
    const chit = JSON.parse(await created.locator('.response-body').textContent()).data;
    assert.ok(chit.id);
    const list = await execute(page, 'chits');
    assert.match(await list.locator('.response-status').textContent(), /HTTP 200/);
    const detail = page.locator('[data-operation="get-chit"]');
    await detail.evaluate(node => { node.open = true; });
    await page.fill('#get-chit-id', chit.id);
    await execute(page, 'get-chit');
    assert.match(await detail.locator('.response-status').textContent(), /HTTP 200/);
    for (const id of ['instalments', 'start']) {
        await page.locator(`[data-operation="${id}"]`).evaluate(node => { node.open = true; });
        await page.fill(`#${id}-id`, chit.id);
    }
    const ledger = JSON.parse(await (await execute(page, 'instalments')).locator('.response-body').textContent()).data;
    assert.deepEqual([ledger.payoutMethod, ledger.subscription, ledger.commission, ledger.maxDiscount, ledger.instalments.length],
        ['AUCTION', 1000000, 600000, 3600000, 12]);
    const start = await execute(page, 'start');
    assert.match(await start.locator('.response-status').textContent(), /HTTP 409/);
    assert.match(await start.locator('.response-body').textContent(), /All 12 members must be approved/);
    for (const id of ['refresh', 'logout']) {
        const panel = page.locator(`[data-operation="${id}"]`);
        await panel.evaluate(node => { node.open = true; });
        await panel.locator('.secondary').click();
        await execute(page, id);
        assert.match(await panel.locator('.response-status').textContent(), /HTTP 200/);
    }
    assert.equal(await page.inputValue('#access-token'), '');
});

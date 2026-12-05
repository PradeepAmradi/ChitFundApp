const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { createServer } = require('node:http');
const { readFile } = require('node:fs');
const { resolve, sep, extname } = require('node:path');
const { chromium } = require('playwright');

let server;
let browser;
let baseURL;

before(async () => {
    const root = resolve(__dirname, '..');
    const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
    server = createServer((request, response) => {
        const pathname = new URL(request.url, 'http://localhost').pathname;
        const file = resolve(root, `.${pathname === '/' ? '/index.html' : pathname}`);
        if (!file.startsWith(root + sep)) {
            response.writeHead(403).end();
            return;
        }
        readFile(file, (error, content) => {
            if (error) {
                response.writeHead(error.code === 'ENOENT' ? 404 : 500).end();
                return;
            }
            response.writeHead(200, { 'Content-Type': types[extname(file)] || 'application/octet-stream' });
            response.end(content);
        });
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    baseURL = `http://127.0.0.1:${server.address().port}`;
    browser = await chromium.launch();
});

after(async () => {
    if (browser) await browser.close();
    if (server) await new Promise(resolve => server.close(resolve));
});

async function openApp(t, width = 1440) {
    const context = await browser.newContext({ viewport: { width, height: 1000 } });
    t.after(() => context.close());
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    t.after(() => assert.deepEqual(errors, [], 'No uncaught browser errors'));
    await page.route('**/api/v1/**', route => route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ success: false, message: 'Backend unavailable in UX test' })
    }));
    await page.goto(baseURL);
    await page.waitForSelector('#login-section:not(.hidden)');
    return page;
}

async function signInToDemo(page) {
    await page.click('#mock-signin-btn');
    await page.waitForSelector('.dashboard-stats');
}

async function assertFitsViewport(page, label) {
    const dimensions = await page.evaluate(() => ({
        content: document.documentElement.scrollWidth,
        viewport: window.innerWidth
    }));
    assert.ok(dimensions.content <= dimensions.viewport, `${label}: ${JSON.stringify(dimensions)}`);
}

test('all workspace screens fit desktop, tablet, and narrow mobile viewports', async t => {
    for (const width of [1440, 900, 768, 600, 390, 320]) {
        const page = await openApp(t, width);
        await assertFitsViewport(page, `Sign in at ${width}px`);
        await signInToDemo(page);
        await assertFitsViewport(page, `Overview at ${width}px`);
        for (const name of ['chits', 'create-chit', 'settings']) {
            await page.click(`.nav-btn[data-page="${name}"] i`);
            await page.waitForFunction(name => document.querySelector(`.${name === 'chits' ? 'chit-list' : name}`), name);
            await assertFitsViewport(page, `${name} at ${width}px`);
            assert.equal(await page.locator(`[data-page="${name}"]`).getAttribute('aria-current'), 'page');
            assert.equal(await page.locator('#content-area').getAttribute('aria-busy'), 'false');
        }
        await page.click('[data-page="chits"]');
        await page.waitForSelector('.chit-card');
        await page.locator('.chit-card .btn-primary').first().click();
        await page.waitForSelector('.chit-details');
        await assertFitsViewport(page, `Details at ${width}px`);
        await page.evaluate(() => app.navigateToInviteMembers('chit-2'));
        await page.waitForSelector('.contacts-grid');
        await assertFitsViewport(page, `Invitations at ${width}px`);
    }
});

test('chit search and status filters combine and handle empty results', async t => {
    const page = await openApp(t);
    await signInToDemo(page);
    await page.evaluate(() => {
        const template = MOCK_DATA.chits[0];
        MOCK_DATA.chits = [
            { ...template, id: 'one', name: 'Family <Savings>', status: 'ACTIVE' },
            { ...template, id: 'two', name: 'Family future', status: 'OPEN' },
            { ...template, id: 'three', name: 'Office fund', status: 'OPEN' }
        ];
    });
    await page.click('[data-page="chits"]');
    await page.waitForSelector('#chit-search');
    await page.fill('#chit-search', '  FAMILY  ');
    assert.equal(await page.locator('#chit-results .chit-card').count(), 2);
    await page.selectOption('#chit-status', 'ACTIVE');
    assert.equal(await page.locator('#chit-results .chit-card').count(), 1);
    assert.equal(await page.locator('#chit-results h4').textContent(), 'Family <Savings>');
    assert.equal(await page.locator('#chit-result-count').textContent(), '1 of 3 chits');
    await page.fill('#chit-search', 'not found');
    assert.equal(await page.locator('#chit-results .chit-card').count(), 0);
    assert.equal(await page.locator('.search-empty h3').textContent(), 'No matching chits');
    await page.fill('#chit-search', '');
    await page.selectOption('#chit-status', '');
    assert.equal(await page.locator('#chit-results .chit-card').count(), 3);
});

test('creation preview uses rupees and submission stays disabled until the request finishes', async t => {
    const page = await openApp(t);
    await signInToDemo(page);
    await page.click('[data-page="create-chit"]');
    await page.fill('#chitName', 'Browser test fund');
    await page.fill('#fundAmount', '100000');
    await page.selectOption('#memberCount', '10');
    assert.match(await page.locator('#contribution-preview').textContent(), /10,000/);
    await page.selectOption('#memberCount', '20');
    assert.match(await page.locator('#contribution-preview').textContent(), /5,000/);
    await page.selectOption('#tenure', '12');
    await page.fill('#startMonth', '2030-01');
    await page.evaluate(() => {
        chitAPI.createChit = data => {
            window.submittedChit = data;
            return new Promise(resolve => { window.finishCreation = resolve; });
        };
    });
    await page.click('#create-chit-btn');
    assert.ok(await page.locator('#create-chit-btn').isDisabled());
    assert.deepEqual(await page.evaluate(() => window.submittedChit), {
        name: 'Browser test fund', fundAmount: 10000000, tenure: 12, memberCount: 20,
        startMonth: '2030-01', payoutMethod: 'RANDOM'
    });
    await page.evaluate(() => window.finishCreation({ success: false, message: 'Please try again' }));
    await page.waitForSelector('#create-chit-error:not(.hidden)');
    assert.equal(await page.locator('#create-chit-error').textContent(), 'Please try again');
    assert.ok(await page.locator('#create-chit-btn').isEnabled());
    assert.equal(await page.locator('#chitName').inputValue(), 'Browser test fund');
});

test('keyboard switches and workspace notifications remain usable, and API errors are not empty states', async t => {
    const page = await openApp(t);
    await signInToDemo(page);
    await page.evaluate(() => Utils.showError('Visible workspace error'));
    assert.ok(await page.locator('#main-error').isVisible());
    assert.equal(await page.locator('#main-error').textContent(), 'Visible workspace error');
    await page.click('[data-page="settings"] i');
    await page.waitForSelector('#settingsMockToggle');
    await page.evaluate(() => {
        app.testBackendConnection = async () => {};
        localStorage.setItem('authToken', 'test-live-token');
    });
    await page.focus('#settingsMockToggle');
    await page.keyboard.press('Space');
    await page.waitForFunction(() => API_CONFIG.useMockData === false);
    await page.waitForSelector('#loading-overlay', { state: 'detached' });
    assert.equal(await page.locator('#mockDataToggle').isChecked(), false);
    await page.evaluate(() => {
        chitAPI.getChits = async () => ({ success: false, message: 'Service unavailable' });
    });
    await page.click('[data-page="chits"] i');
    await page.waitForSelector('.chit-list .empty-state');
    assert.match(await page.locator('.empty-state h3').textContent(), /No Live Data Available/);
    assert.equal(await page.locator('#chit-search').count(), 0);
});

test('OTP sign-in, successful creation, and member invitations preserve their workflows', async t => {
    const page = await openApp(t, 390);
    await page.evaluate(() => ConfigManager.setMockData(true));
    await page.fill('#email', 'ux-test@example.com');
    await page.click('#send-otp-btn');
    await page.waitForSelector('#otp-form:not(.hidden)');
    await page.locator('.otp-digit').first().fill('1');
    assert.equal(await page.evaluate(() => document.activeElement.dataset.index), '1');
    await page.evaluate(() => {
        const input = document.querySelector('.otp-digit');
        const clipboard = new DataTransfer();
        clipboard.setData('text/plain', '123456');
        input.dispatchEvent(new ClipboardEvent('paste', { clipboardData: clipboard, bubbles: true }));
    });
    await page.waitForSelector('.dashboard-stats');
    await page.click('[data-page="create-chit"]');
    await page.fill('#chitName', 'Successful UX test');
    await page.fill('#fundAmount', '100000');
    await page.selectOption('#memberCount', '10');
    await page.selectOption('#tenure', '12');
    await page.fill('#startMonth', '2030-01');
    await page.click('#create-chit-btn');
    await page.waitForSelector('#create-chit-success:not(.hidden)');
    assert.equal(await page.locator('#contribution-preview').textContent(), 'Add your fund details');
    await page.waitForSelector('#chit-search');
    await page.fill('#chit-search', 'Successful UX test');
    assert.equal(await page.locator('#chit-results .chit-card').count(), 1);
    await page.locator('#chit-results .chit-card .btn-sm').click();
    await page.waitForSelector('#contacts-grid');
    await page.locator('#contacts-grid input:not(:disabled)').first().check();
    assert.equal(await page.locator('#selected-count').textContent(), '1');
    assert.ok(await page.locator('#send-invites-btn').isEnabled());
    await page.click('#send-invites-btn');
    await page.waitForFunction(() => document.querySelector('#main-success').textContent.includes('Successfully sent 1'));
    assert.ok(await page.locator('#main-success').isVisible());
    await page.waitForSelector('.chit-details');
    assert.match(page.url(), /#chit\//);
    await page.reload();
    await page.waitForSelector('.dashboard-stats');
    assert.equal(await page.locator('[data-page="dashboard"]').getAttribute('aria-current'), 'page');
});

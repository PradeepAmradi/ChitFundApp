const API_OPERATIONS = [
    { id: 'api', group: 'System', method: 'GET', path: '/api', description: 'Backend version (plain text).' },
    { id: 'health', group: 'System', method: 'GET', path: '/health', description: 'HTTP process health. A Python demo response is not backend health.' },
    { id: 'ready', group: 'System', method: 'GET', path: '/ready', description: 'Database and schema readiness; returns 503 when unavailable.' },
    { id: 'login', group: 'Authentication', method: 'POST', path: '/api/v1/auth/login',
        description: 'Send an OTP. Provide email OR a 10-digit Indian mobile, e.g. {"mobile": "9876543210"}. OTP_MODE=sms sends codes to mobiles only; one code per 30 seconds and five per hour per identity. Console OTPs require explicitly enabled development mode.',
        body: { email: 'tester@example.com' } },
    { id: 'verify-otp', group: 'Authentication', method: 'POST', path: '/api/v1/auth/verify-otp',
        description: 'Verify the OTP for the same email or mobile used at login. Captures access and refresh tokens.',
        body: { email: 'tester@example.com', otp: 'REPLACE_WITH_RECEIVED_OTP' }, capturesTokens: true },
    { id: 'refresh', group: 'Authentication', method: 'POST', path: '/api/v1/auth/refresh',
        description: 'Rotate a single-use refresh token. Captures the new token pair.',
        body: { refreshToken: 'REPLACE_WITH_REFRESH_TOKEN' }, capturesTokens: true, usesRefreshToken: true },
    { id: 'logout', group: 'Authentication', method: 'POST', path: '/api/v1/auth/logout',
        description: 'Revoke the supplied refresh token. Already-issued access tokens remain valid until expiry.',
        body: { refreshToken: 'REPLACE_WITH_REFRESH_TOKEN' }, usesRefreshToken: true },
    { id: 'providers', group: 'OAuth', method: 'GET', path: '/api/v1/auth/oauth/providers',
        description: 'List configured Google and Microsoft sign-in providers.' },
    ...['google', 'microsoft'].flatMap(provider => [
        { id: provider, group: 'OAuth', method: 'GET', path: `/api/v1/auth/oauth/${provider}`, browser: true,
            description: `Start ${provider} sign-in in a new tab. OAuth redirects require browser navigation, not fetch. Complete sign-in in the app; tokens are not automatically shared with this explorer.` },
        { id: `${provider}-callback`, group: 'OAuth', method: 'GET', path: `/api/v1/auth/oauth/${provider}/callback`, browser: true,
            description: 'Provider callback: normally invoked by the provider with a one-time code and matching state. Manual calls can test redirect/error behavior.',
            query: provider === 'microsoft' ? ['code', 'state', 'error', 'error_description'] : ['code', 'state', 'error'] }
    ]),
    { id: 'exchange', group: 'OAuth', method: 'POST', path: '/api/v1/auth/oauth/exchange',
        description: 'Exchange a one-time frontend OAuth code for tokens. Not the provider authorization code.',
        body: { code: 'REPLACE_WITH_EXCHANGE_CODE' }, capturesTokens: true },
    { id: 'profile', group: 'Users', method: 'GET', path: '/api/v1/users/profile', auth: true,
        description: 'Read the authenticated user profile.' },
    { id: 'update-profile', group: 'Users', method: 'PUT', path: '/api/v1/users/profile', auth: true,
        description: 'Set your display name (1-100 letters, spaces, dots, apostrophes or hyphens). Email and mobile cannot be changed here.',
        body: { name: 'Lakshmi Devi' } },
    { id: 'chits', group: 'Chits', method: 'GET', path: '/api/v1/chits', auth: true,
        description: 'List chits visible to the authenticated user.' },
    { id: 'create-chit', group: 'Chits', method: 'POST', path: '/api/v1/chits', auth: true,
        description: 'Create a chit. fundAmount is integer paise (10000000 = INR 1 lakh), range 1-50 lakh, divisible by memberCount. tenure must equal memberCount (6-50) so every member is prized once. payoutMethod: AUCTION, RANDOM or VOTING. commissionPercent: 0-7. AUCTION may set maxDiscountPercent (commission-30, default 30); RANDOM and VOTING may set discountSchedule, one paise amount per month between the commission and 30% of the fund.',
        body: { name: 'Test savings fund', fundAmount: 12000000, tenure: 12, memberCount: 12,
            startMonth: new Date().toISOString().slice(0, 7), payoutMethod: 'AUCTION', commissionPercent: 5, maxDiscountPercent: 30 } },
    { id: 'get-chit', group: 'Chits', method: 'GET', path: '/api/v1/chits/{id}', auth: true,
        description: 'Read a chit visible to the authenticated user. Supply its actual ID.' },
    { id: 'invite', group: 'Chits', method: 'POST', path: '/api/v1/chits/{id}/invite', auth: true,
        description: 'Moderator invites a registered email or mobile into an open chit. The example chitId placeholder is replaced with the path ID.',
        body: { chitId: '{id}', email: 'member@example.com' } },
    { id: 'join', group: 'Chits', method: 'POST', path: '/api/v1/chits/{id}/join', auth: true,
        description: 'Invited user accepts membership. The example chitId placeholder is replaced with the path ID.',
        body: { chitId: '{id}' } },
    { id: 'review', group: 'Chits', method: 'POST', path: '/api/v1/chits/{id}/members/review', auth: true,
        description: 'Moderator approves (true) or rejects (false) a joined member using their user ID. Repeated decisions return 409.',
        body: { memberId: 'REPLACE_WITH_MEMBER_USER_ID', approve: true } },
    { id: 'start', group: 'Settlement', method: 'POST', path: '/api/v1/chits/{id}/start', auth: true,
        description: 'Moderator starts an open chit once every seat holds an approved member; month 1 opens.',
        body: {} },
    { id: 'instalments', group: 'Settlement', method: 'GET', path: '/api/v1/chits/{id}/instalments', auth: true,
        description: 'Monthly ledger for the moderator or a member: discount, prize, share of discount, amount each member pays, and the open auction\'s highest bid. Amounts are paise.' },
    { id: 'bid', group: 'Settlement', method: 'POST', path: '/api/v1/chits/{id}/bids', auth: true,
        description: 'An approved, not yet prized member bids the discount (paise) they give up for the open month of a running auction chit. Each bid must beat the highest; 409 explains a refusal.',
        body: { discount: 600000 } },
    { id: 'settle', group: 'Settlement', method: 'POST', path: '/api/v1/chits/{id}/instalments/settle', auth: true,
        description: 'Moderator settles the open month: AUCTION picks the highest bid (ties by lot), RANDOM draws a lot, and VOTING needs {"memberId": "<chosen member user ID>"} unless one member remains. The last month closes the chit.',
        body: {} }
];

function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

function addField(parent, id, label, value = '', type = 'text') {
    const wrapper = element('div', 'field');
    const title = element('label', '', label);
    title.htmlFor = id;
    const input = element(type === 'textarea' ? 'textarea' : 'input');
    input.id = id;
    if (type !== 'textarea') input.type = type;
    input.value = value;
    input.spellcheck = false;
    wrapper.append(title, input);
    parent.append(wrapper);
    return input;
}

function backendUrl() {
    const url = new URL(document.getElementById('baseUrl').value.trim());
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
        throw new Error('Use an HTTP(S) backend URL without credentials, query parameters, or a fragment.');
    }
    return url.href.replace(/\/+$/, '');
}

function buildRequest(operation) {
    let path = operation.path;
    let pathId;
    if (path.includes('{id}')) {
        pathId = document.getElementById(`${operation.id}-id`).value.trim();
        if (!pathId || pathId === '.' || pathId === '..') throw new Error('Provide an actual chit ID.');
        path = path.replace('{id}', encodeURIComponent(pathId));
    }
    const base = backendUrl();
    const url = new URL(base + path);
    for (const name of operation.query || []) {
        const value = document.getElementById(`${operation.id}-${name}`).value.trim();
        if (value) url.searchParams.set(name, value);
    }
    const headers = {};
    let body;
    if (operation.body) {
        let data;
        try {
            data = JSON.parse(document.getElementById(`${operation.id}-body`).value);
        } catch {
            throw new Error('Request body must be valid JSON.');
        }
        if (data === null || typeof data !== 'object' || Array.isArray(data)) {
            throw new Error('Request body must be a JSON object.');
        }
        if (pathId && data.chitId === '{id}') data.chitId = pathId;
        body = JSON.stringify(data);
        headers['Content-Type'] = 'application/json';
    }
    const token = document.getElementById('access-token').value.trim().replace(/^Bearer\s+/i, '');
    if (operation.auth && token) headers.Authorization = `Bearer ${token}`;
    return { base, url: url.href, method: operation.method, headers, body };
}

function clearTokens(message = 'Tokens cleared. The app session is unchanged.') {
    document.getElementById('access-token').value = '';
    document.getElementById('refresh-token').value = '';
    document.getElementById('auth-status').textContent = message;
}

async function executeOperation(operation, panel, button) {
    const preview = panel.querySelector('.request-preview');
    const status = panel.querySelector('.response-status');
    const headers = panel.querySelector('.response-headers');
    const output = panel.querySelector('.response-body');
    status.className = 'response-status';
    preview.textContent = '';
    headers.textContent = '';
    output.textContent = '';
    let timeout;
    button.disabled = true;
    panel.setAttribute('aria-busy', 'true');
    try {
        const request = buildRequest(operation);
        const safeHeaders = { ...request.headers };
        if (safeHeaders.Authorization) safeHeaders.Authorization = 'Bearer <redacted>';
        preview.textContent = `${request.method} ${request.url}\n${JSON.stringify(safeHeaders, null, 2)}${request.body ? `\n\n${request.body}` : ''}`;
        if (operation.browser) {
            // A real link preserves browser OAuth navigation and prevents opener access.
            const link = element('a', '', 'Continue in a new tab');
            link.href = request.url;
            link.target = '_blank';
            link.rel = 'noopener noreferrer';
            output.append(link);
            status.textContent = 'Browser URL prepared. Follow the link to inspect redirects in a new tab.';
            return;
        }
        const controller = new AbortController();
        timeout = setTimeout(() => controller.abort(), 15000);
        status.textContent = 'Sending request...';
        const started = performance.now();
        const response = await fetch(request.url, {
            method: request.method, headers: request.headers, body: request.body,
            signal: controller.signal, credentials: 'omit', cache: 'no-store'
        });
        const text = await response.text();
        let data;
        try {
            data = JSON.parse(text);
        } catch {
            // /api, empty responses, and proxy errors need not be JSON.
            data = null;
        }
        status.textContent = `HTTP ${response.status} ${response.statusText} | ${Math.round(performance.now() - started)} ms`;
        status.classList.add(response.ok ? 'success' : 'error');
        headers.textContent = Array.from(response.headers, ([name, value]) => `${name}: ${value}`).join('\n');
        output.textContent = data === null ? (text || '(empty body)') : JSON.stringify(data, null, 2);
        const sameBackend = request.base === backendUrl();
        if (sameBackend && response.ok && data?.success === true && operation.capturesTokens) {
            const tokens = operation.id === 'refresh' ? data.data : data;
            const accessToken = operation.id === 'refresh' ? tokens?.accessToken : tokens?.token;
            if (typeof accessToken === 'string' && accessToken && typeof tokens.refreshToken === 'string' && tokens.refreshToken) {
                document.getElementById('access-token').value = accessToken;
                document.getElementById('refresh-token').value = tokens.refreshToken;
                document.getElementById('auth-status').textContent = 'Access and refresh tokens captured for this backend.';
            } else {
                document.getElementById('auth-status').textContent = 'Response did not include a complete token pair; existing tokens were not changed.';
            }
        }
        if (sameBackend && operation.id === 'logout' && response.ok && data?.success === true &&
            JSON.parse(request.body).refreshToken === document.getElementById('refresh-token').value) {
            clearTokens('Refresh token revoked and explorer tokens cleared. Issued access tokens remain valid until expiry.');
        }
    } catch (error) {
        status.classList.add('error');
        status.textContent = error.name === 'AbortError' ? 'Request timed out after 15 seconds.' : `Request failed: ${error.message}`;
        output.textContent = 'Check request inputs and backend availability. For network errors, also check browser CORS/CSP restrictions.';
    } finally {
        clearTimeout(timeout);
        button.disabled = false;
        panel.setAttribute('aria-busy', 'false');
    }
}

function renderOperation(operation) {
    const panel = element('details', `endpoint ${operation.method.toLowerCase()}`);
    panel.dataset.operation = operation.id;
    const summary = element('summary');
    summary.append(element('span', 'method', operation.method), element('code', 'endpoint-path', operation.path),
        element('span', 'auth-badge', operation.auth ? 'Bearer' : operation.browser ? 'Browser redirect' : 'Public'));
    const content = element('div', 'endpoint-body');
    content.append(element('p', 'description', operation.description));
    const form = element('form');
    if (operation.path.includes('{id}')) {
        addField(form, `${operation.id}-id`, 'id (path, required)').required = true;
    }
    for (const name of operation.query || []) addField(form, `${operation.id}-${name}`, `${name} (query, optional)`);
    if (operation.body) {
        const editor = addField(form, `${operation.id}-body`, 'Request body (application/json)', JSON.stringify(operation.body, null, 2), 'textarea');
        editor.required = true;
        if (operation.usesRefreshToken) {
            const useToken = element('button', 'secondary', 'Use captured refresh token');
            useToken.type = 'button';
            useToken.addEventListener('click', () => {
                const token = document.getElementById('refresh-token').value.trim();
                if (!token) {
                    content.querySelector('.response-status').textContent = 'Paste or capture a refresh token first.';
                    content.querySelector('.response-status').className = 'response-status error';
                    return;
                }
                editor.value = JSON.stringify({ refreshToken: token }, null, 2);
            });
            form.append(useToken);
        }
    }
    const button = element('button', 'execute', operation.browser ? 'Prepare browser URL' : 'Execute');
    button.type = 'submit';
    form.append(button);
    form.addEventListener('submit', event => {
        event.preventDefault();
        executeOperation(operation, content, button);
    });
    content.append(form, element('h3', '', 'Request'), element('pre', 'request-preview'),
        element('h3', '', 'Response'), element('p', 'response-status'));
    content.querySelector('.response-status').setAttribute('role', 'status');
    const responseHeaders = element('details', 'headers');
    responseHeaders.append(element('summary', '', 'Response headers (browser-visible)'), element('pre', 'response-headers'));
    content.append(responseHeaders, element('pre', 'response-body'));
    panel.append(summary, content);
    return panel;
}

document.addEventListener('DOMContentLoaded', () => {
    const base = document.getElementById('baseUrl');
    base.value = window.location.origin;
    base.addEventListener('input', () => clearTokens('Backend URL changed; tokens cleared to avoid sending them to another server.'));
    document.getElementById('clear-tokens').addEventListener('click', () => clearTokens());
    const root = document.getElementById('operations');
    for (const group of new Set(API_OPERATIONS.map(operation => operation.group))) {
        const section = element('section', 'operation-group');
        section.append(element('h2', '', group));
        for (const operation of API_OPERATIONS.filter(item => item.group === group)) section.append(renderOperation(operation));
        root.append(section);
    }
    const filter = () => {
        const query = document.getElementById('endpoint-search').value.trim().toLowerCase();
        let count = 0;
        for (const operation of API_OPERATIONS) {
            const panel = root.querySelector(`[data-operation="${operation.id}"]`);
            panel.hidden = !`${operation.group} ${operation.method} ${operation.path} ${operation.description}`.toLowerCase().includes(query);
            if (!panel.hidden) count++;
        }
        root.querySelectorAll('.operation-group').forEach(section => {
            section.hidden = !section.querySelector('.endpoint:not([hidden])');
        });
        document.getElementById('operation-count').textContent = `${count} of ${API_OPERATIONS.length} operations`;
    };
    document.getElementById('endpoint-search').addEventListener('input', filter);
    filter();
});

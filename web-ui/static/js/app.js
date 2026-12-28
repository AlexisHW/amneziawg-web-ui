// AmneziaWG panel
const $ = id => document.getElementById(id);

// Builds a DOM element. Text always goes in as text, so names cannot inject HTML.
function h(tag, props = {}, ...children) {
    const el = document.createElement(tag);
    for (const [key, value] of Object.entries(props)) {
        if (value === null || value === undefined || value === false) continue;
        if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
        else if (key in el && key !== 'list' && key !== 'form') el[key] = value;
        else el.setAttribute(key, value === true ? '' : value);
    }
    el.append(...children.flat().filter(c => c !== null && c !== undefined && c !== false));
    return el;
}

function icon(name) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    use.setAttribute('href', `#i-${name}`);
    svg.append(use);
    return svg;
}

const state = {
    servers: [],
    traffic: {},         // server id -> client id -> live numbers
    serverTraffic: {},
    range: localStorage.getItem('range') || '24h',
    trafficServer: '',
    search: '',
    collapsed: JSON.parse(localStorage.getItem('collapsedServers') || '{}'),
    updates: null,
    openClient: null,    // refreshes the client drawer while it is open
};
const RANGES = [['1h', '1 hour'], ['24h', '24 hours'], ['7d', '7 days'], ['30d', '30 days']];
const FULL_TUNNEL = '0.0.0.0/0, ::/0';

// ---- talking to the server ----

async function api(path, { method = 'GET', json, body } = {}) {
    const response = await fetch(path, {
        method,
        body: json !== undefined ? JSON.stringify(json) : body,
        headers: json !== undefined ? { 'Content-Type': 'application/json' } : {},
    });
    if (response.status === 401) {
        location.href = '/login';
        return new Promise(() => {});
    }
    const type = response.headers.get('Content-Type') || '';
    const data = type.includes('json') ? await response.json() : await response.text();
    if (!response.ok) throw new Error((data && data.error) || `The server answered ${response.status}`);
    return data;
}

function toast(message, isError = false) {
    const el = h('div', { className: `toast${isError ? ' error' : ''}` }, message);
    const box = $('toasts');
    box.append(el);
    // Popovers sit above open dialogs, plain elements do not.
    if (box.showPopover) {
        box.popover = 'manual';
        if (box.matches(':popover-open')) box.hidePopover();
        box.showPopover();
    }
    setTimeout(() => el.remove(), isError ? 7000 : 3000);
}

// Runs an action from a button: no double clicks, errors shown, success confirmed.
async function run(button, action, done) {
    if (button) button.disabled = true;
    try {
        await action();
        if (done) toast(done);
        return true;
    } catch (error) {
        toast(error.message, true);
        return false;
    } finally {
        if (button) button.disabled = false;
    }
}

// ---- formatting ----

function ago(epoch) {
    if (!epoch) return 'Never connected';
    const s = Math.max(0, Date.now() / 1000 - epoch);
    if (s < 60) return 'just now';
    if (s < 3600) return `${Math.floor(s / 60)} min ago`;
    if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
    const days = Math.floor(s / 86400);
    return days < 60 ? `${days} day${days > 1 ? 's' : ''} ago` : new Date(epoch * 1000).toLocaleDateString();
}
const dateTime = epoch => new Date(epoch * 1000).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
const protocolOf = s => !s.obfuscation_enabled ? 'WireGuard' : s.awg3_enabled ? 'AWG 3.1' : s.awg2_enabled ? 'AWG 2.0' : 'AWG 1.5';
const NO_TRAFFIC = { online: false, last_seen: null, endpoint: '', received_bytes: 0, sent_bytes: 0, rate_down: 0, rate_up: 0 };
const live = (serverId, clientId) => (state.traffic[serverId] || {})[clientId] || NO_TRAFFIC;
const findServer = id => state.servers.find(s => s.id === id);
const fileName = text => text.replace(/[^\p{L}\p{N}_-]+/gu, '_');

// ---- dialogs and menus ----

function openDialog({ title, body, foot, kind = '', onclose }) {
    const dialog = h('dialog', { className: kind },
        h('div', { className: 'dialog-head' }, h('h2', {}, title),
            h('button', { className: 'btn icon', type: 'button', ariaLabel: 'Close', onclick: () => dialog.close() }, icon('close'))),
        h('div', { className: 'dialog-body' }, body),
        foot && h('div', { className: 'dialog-foot' }, foot));
    dialog.addEventListener('click', e => { if (e.target === dialog) dialog.close(); });
    dialog.addEventListener('close', () => { dialog.remove(); if (onclose) onclose(); });
    document.body.append(dialog);
    dialog.showModal();
    return dialog;
}

function confirmAction(title, text, label, action) {
    const button = h('button', { className: 'btn danger', type: 'button',
        onclick: async () => { if (await run(button, action)) dialog.close(); } }, label);
    const dialog = openDialog({ title, body: h('p', {}, text),
        foot: [h('button', { className: 'btn', type: 'button', onclick: () => dialog.close() }, 'Cancel'), button] });
}

function openMenu(anchor, items) {
    document.querySelector('.menu')?.remove();
    const menu = h('div', { className: 'menu', role: 'menu' }, items.filter(Boolean).map(([label, action, danger]) =>
        h('button', { role: 'menuitem', className: danger ? 'danger' : '', onclick: () => { close(); action(); } }, label)));
    const outside = e => { if (!menu.contains(e.target)) close(); };
    const keys = e => {
        const buttons = [...menu.children];
        const move = { ArrowDown: 1, ArrowUp: -1 }[e.key];
        if (e.key === 'Escape') { close(); anchor.focus(); }
        if (move) { e.preventDefault(); buttons[(buttons.indexOf(document.activeElement) + move + buttons.length) % buttons.length].focus(); }
    };
    const close = () => {
        menu.remove();
        document.removeEventListener('pointerdown', outside);
        document.removeEventListener('keydown', keys);
        window.removeEventListener('scroll', close);
    };
    document.body.append(menu);
    const box = anchor.getBoundingClientRect();
    menu.style.right = `${Math.max(8, innerWidth - box.right)}px`;
    const below = box.bottom + 6 + menu.offsetHeight < innerHeight;
    menu.style.top = `${below ? box.bottom + 6 : Math.max(8, box.top - menu.offsetHeight - 6)}px`;
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', keys);
    window.addEventListener('scroll', close, { passive: true });
    menu.firstChild.focus();
}

function download(url) {
    const link = h('a', { href: url, download: '' });
    document.body.append(link);
    link.click();
    link.remove();
}

async function copyText(text, field) {
    try {
        await navigator.clipboard.writeText(text);
    } catch {
        // The clipboard API needs HTTPS; over plain HTTP select the field and copy that.
        field.focus();
        field.select();
        if (!document.execCommand('copy')) return toast('Copying is blocked here, select the text instead', true);
    }
    toast('Copied');
}

// ---- servers and clients ----

async function loadServers() {
    try {
        state.servers = await api('/api/servers');
        renderServers();
        renderNow();
        loadHistory();
    } catch (error) {
        $('servers').replaceChildren(h('p', { className: 'empty' }, `Could not load servers: ${error.message}`));
    }
}

const rank = client => {
    const t = live(client.server_id, client.id);
    return t.online ? Infinity : t.last_seen || 0;
};
function visibleClients(server) {
    const query = state.search.toLowerCase();
    return (server.clients || [])
        .filter(c => !query || [c.name, c.comment, c.client_ip].some(v => (v || '').toLowerCase().includes(query)))
        .sort((a, b) => {
            const [ra, rb] = [rank(a), rank(b)];
            return ra === rb ? a.name.localeCompare(b.name) : rb > ra ? 1 : -1;
        });
}

function renderServers() {
    const select = $('trafficServer');
    select.replaceChildren(h('option', { value: '' }, 'All servers'), ...state.servers.map(s => h('option', { value: s.id }, s.name)));
    if (!findServer(state.trafficServer)) state.trafficServer = '';
    select.value = state.trafficServer;
    select.hidden = state.servers.length < 2;

    if (!state.servers.length) {
        $('servers').replaceChildren(h('p', { className: 'empty' }, 'No servers yet. Create one to start adding clients.'));
        return;
    }
    $('servers').replaceChildren(...state.servers.map(server => {
        const running = server.status === 'running';
        const card = h('section', { className: `card server${state.collapsed[server.id] ? ' collapsed' : ''}`, id: `server-${server.id}` },
            h('div', { className: 'server-head' },
                h('div', { className: 'server-title' },
                    h('h3', {}, server.name, h('span', { className: 'tag' }, protocolOf(server)),
                        !running && h('span', { className: 'tag stopped' }, 'Stopped')),
                    h('div', { className: 'server-meta' },
                        h('span', { 'data-online': '' }), h('span', {}, `Port ${server.port}`), h('span', {}, server.subnet), h('span', { 'data-total': '' }))),
                h('button', { className: 'btn add', ariaLabel: 'Add client', onclick: () => editClient(server) }, icon('plus'), h('span', {}, 'Add client')),
                h('button', { className: 'btn icon', ariaLabel: `More for ${server.name}`, ariaHasPopup: 'menu', onclick: e => openMenu(e.currentTarget, [
                    ['Server details', () => showServer(server)],
                    ['Import client', () => importInto(server)],
                    ['Export server', () => download(`/api/servers/${server.id}/export`)],
                    running ? ['Stop server', () => confirmAction(`Stop ${server.name}?`, 'All its clients lose their connection until you start it again.', 'Stop server',
                        () => serverAction(server, 'stop'))] : ['Start server', () => run(null, () => serverAction(server, 'start'), 'Server started')],
                    ['Delete server', () => confirmAction(`Delete ${server.name}?`, `This also deletes its ${server.clients.length} clients. Their configs stop working for good.`, 'Delete server',
                        async () => { await api(`/api/servers/${server.id}`, { method: 'DELETE' }); await loadServers(); }), true],
                ]) }, icon('more')),
                h('button', { className: 'btn icon collapse', ariaLabel: 'Show or hide clients', ariaExpanded: String(!state.collapsed[server.id]), onclick: e => {
                    const collapsed = card.classList.toggle('collapsed');
                    e.currentTarget.ariaExpanded = String(!collapsed);
                    if (collapsed) state.collapsed[server.id] = true; else delete state.collapsed[server.id];
                    localStorage.setItem('collapsedServers', JSON.stringify(state.collapsed));
                } }, icon('chevron'))),
            h('div', { className: 'clients' }));
        return card;
    }));
    state.servers.forEach(renderClients);
    updateLive();
}

function serverAction(server, action) {
    return api(`/api/servers/${server.id}/${action}`, { method: 'POST' }).then(loadServers);
}

function renderClients(server) {
    const list = document.querySelector(`#server-${server.id} .clients`);
    if (!list) return;
    const clients = visibleClients(server);
    list.dataset.order = clients.map(c => c.id).join();
    if (!clients.length) {
        list.replaceChildren(h('p', { className: 'empty' }, state.search ? 'No client matches your search.' : 'No clients yet.'));
        return;
    }
    const amount = (name, key) => h('div', { className: 'amount' }, h('span', {}, icon(name), h('b', { [`data-${key}`]: '' })), h('small', { [`data-rate-${key}`]: '' }));
    list.replaceChildren(...clients.map(client => h('div', {
        className: `client${client.status === 'suspended' ? ' is-suspended' : ''}`, id: `client-${client.id}`,
        onclick: () => showClient(server.id, client.id),
    },
        h('div', {},
            h('div', { className: 'client-name' }, h('i', { className: 'dot' }), h('button', { type: 'button' }, client.name)),
            h('div', { className: 'client-sub' }, h('span', { className: 'mono' }, client.client_ip), client.comment ? ` · ${client.comment}` : '')),
        h('div', { className: 'client-state', 'data-state': '' }),
        amount('down', 'down'), amount('up', 'up'),
        h('button', { className: 'btn icon', title: 'QR code and config', ariaLabel: `QR code and config for ${client.name}`,
            onclick: e => { e.stopPropagation(); showConfig(server.id, client.id); } }, icon('qr')))));
}

function clientState(client, t) {
    if (client.status === 'suspended') return 'Suspended';
    if (t.online) return 'Online';
    return t.last_seen ? `Seen ${ago(t.last_seen)}` : 'Never connected';
}

// Refreshes numbers in place every few seconds, without rebuilding the page.
function updateLive() {
    for (const server of state.servers) {
        const card = $(`server-${server.id}`);
        if (!card) continue;
        const list = card.querySelector('.clients');
        const order = visibleClients(server).map(c => c.id).join();
        if (list.dataset.order !== undefined && list.dataset.order !== order && !list.contains(document.activeElement)) renderClients(server);
        const totals = state.serverTraffic[server.id];
        card.querySelector('[data-online]').textContent = `${totals ? totals.online : 0} of ${server.clients.length} online`;
        card.querySelector('[data-total]').textContent = totals ? `${formatBytes(totals.received_bytes)} down, ${formatBytes(totals.sent_bytes)} up` : '';
        for (const client of server.clients) {
            const row = $(`client-${client.id}`);
            if (!row) continue;
            const t = live(server.id, client.id);
            const set = (name, text) => { row.querySelector(`[data-${name}]`).textContent = text; };
            row.classList.toggle('is-online', t.online);
            row.querySelector('.dot').classList.toggle('on', t.online);
            set('state', clientState(client, t));
            set('down', formatBytes(t.received_bytes));
            set('up', formatBytes(t.sent_bytes));
            set('rate-down', t.online ? formatRate(t.rate_down) : '');
            set('rate-up', t.online ? formatRate(t.rate_up) : '');
        }
    }
    renderNow();
    if (state.openClient) state.openClient();
}

function renderNow() {
    const servers = Object.values(state.serverTraffic);
    const sum = key => servers.reduce((total, s) => total + s[key], 0);
    $('nowOnline').textContent = sum('online');
    $('nowOnlineOf').textContent = `of ${state.servers.reduce((n, s) => n + s.clients.length, 0)} online`;
    $('nowDown').textContent = formatRate(sum('rate_down'));
    $('nowUp').textContent = formatRate(sum('rate_up'));
}

// ---- traffic history ----

let historyRequest = 0;
async function loadHistory() {
    const request = ++historyRequest;
    const box = $('trafficChart');
    box.firstChild?.classList?.add('loading');
    try {
        const query = new URLSearchParams({ range: state.range });
        if (state.trafficServer) query.set('server_id', state.trafficServer);
        const data = await api(`/api/traffic/history?${query}`);
        if (request !== historyRequest) return;   // a newer range was picked meanwhile
        renderTrafficChart(box, data);
        renderTopClients(data.clients);
    } catch (error) {
        box.replaceChildren(h('p', { className: 'empty' }, `Could not load traffic history: ${error.message}`));
    }
}

function renderTopClients(byClient) {
    const names = {};
    for (const server of state.servers) for (const client of server.clients) names[client.id] = { server, client };
    const top = Object.entries(byClient).filter(([id]) => names[id])
        .map(([id, [down, up]]) => ({ ...names[id], total: down + up }))
        .filter(c => c.total > 0).sort((a, b) => b.total - a.total).slice(0, 6);
    $('topClients').replaceChildren(...(top.length ? top.map(({ server, client, total }) => h('li', {},
        h('button', { type: 'button', onclick: () => showClient(server.id, client.id) },
            h('span', {}, client.name), h('b', {}, formatBytes(total)), h('i', { style: `width:${total / top[0].total * 100}%` }))))
        : [h('li', { className: 'hint' }, 'No traffic in this period yet.')]));
}

function setupRanges(container, current, onpick) {
    container.replaceChildren(...RANGES.map(([value, label]) => h('button', { type: 'button', ariaPressed: String(value === current), title: label, onclick: e => {
        for (const button of container.children) button.ariaPressed = String(button === e.currentTarget);
        onpick(value);
    } }, value)));
}

// ---- one client ----

function showClient(serverId, clientId) {
    const server = findServer(serverId);
    const client = server?.clients.find(c => c.id === clientId);
    if (!client) return;
    const facts = h('dl', { className: 'facts' });
    const chart = h('div', { style: 'min-height:210px' });
    const ranges = h('div', { className: 'segmented', role: 'group', ariaLabel: 'Time range' });
    const connection = connectionSection(serverId, clientId);

    const refresh = () => {
        const t = live(serverId, clientId);
        const row = (label, value, className) => value && h('div', {}, h('dt', {}, label), h('dd', { className: className || '' }, value));
        facts.replaceChildren(...[
            row('Status', clientState(client, t)),
            row('Downloaded', formatBytes(t.received_bytes) + (t.online ? ` (${formatRate(t.rate_down)})` : '')),
            row('Uploaded', formatBytes(t.sent_bytes) + (t.online ? ` (${formatRate(t.rate_up)})` : '')),
            row('Tunnel IP', client.client_ip, 'mono'),
            row('Created', dateTime(client.created_at)),
            row('Suspends', client.suspend_at && client.status !== 'suspended' && dateTime(client.suspend_at)),
            row('Comment', client.comment),
        ].filter(Boolean));
    };
    const loadChart = async range => {
        try {
            const data = await api(`/api/traffic/history?${new URLSearchParams({ range, client_id: clientId })}`);
            if (chart.isConnected) renderTrafficChart(chart, data, { height: 190 });
        } catch (error) {
            chart.replaceChildren(h('p', { className: 'empty' }, error.message));
        }
    };
    const base = `/api/servers/${serverId}/clients/${clientId}`;
    const suspended = client.status === 'suspended';
    const closing = action => async () => { await action(); dialog.close(); await loadServers(); };
    const dialog = openDialog({ title: client.name, kind: 'drawer', onclose: () => { state.openClient = null; },
        body: [
            h('div', { className: 'actions' },
                h('button', { className: 'btn primary', onclick: () => showConfig(serverId, clientId) }, icon('qr'), 'QR code and config'),
                h('button', { className: 'btn', onclick: () => { dialog.close(); editClient(server, client); } }, 'Edit')),
            facts,
            connection.element,
            h('div', { className: 'card-head' }, h('h3', {}, 'Traffic'), h('div', { className: 'spacer' }), ranges),
            chart,
        ],
        foot: [
            suspended
                ? h('button', { className: 'btn', onclick: e => run(e.currentTarget, closing(() => api(`${base}/activate`, { method: 'POST' })), 'Client can connect again') }, 'Activate')
                : h('button', { className: 'btn', onclick: () => confirmAction(`Suspend ${client.name}?`, 'It is disconnected at once and cannot connect until you activate it. Its config stays valid.', 'Suspend',
                    closing(() => api(`${base}/suspend`, { method: 'POST' }))) }, 'Suspend'),
            h('button', { className: 'btn danger', onclick: () => confirmAction(`Delete ${client.name}?`, 'Its config stops working for good.', 'Delete client',
                closing(() => api(base, { method: 'DELETE' }))) }, 'Delete'),
        ] });
    state.openClient = () => { refresh(); connection.refresh(); };
    state.openClient();
    setupRanges(ranges, '24h', loadChart);
    loadChart('24h');
}

// Where the client connects from, and on request whether it sits behind CGNAT.
const VERDICTS = { yes: 'Behind CGNAT', likely: 'Probably behind CGNAT', possible: 'Possibly behind CGNAT', no: 'No sign of CGNAT', unknown: 'Can’t tell' };

function connectionSection(serverId, clientId) {
    const base = `/api/servers/${serverId}/clients/${clientId}/connection`;
    const facts = h('dl', { className: 'facts' });
    const recent = h('div');
    const result = h('div', { className: 'check-result', ariaLive: 'polite' });
    const button = h('button', { className: 'btn', type: 'button', onclick: () => {
        result.replaceChildren(h('p', { className: 'hint' }, 'Measuring the path to this client, about 6 seconds…'));
        run(button, async () => showResult(await api(`${base}/check`, { method: 'POST' }))).then(ok => { if (!ok) result.replaceChildren(); refresh(); });
    } }, 'Check connection');
    const element = h('section', { className: 'connection-info' },
        h('div', { className: 'card-head' }, h('h3', {}, 'Connection'), h('div', { className: 'spacer' }), button), facts, result, recent);
    let info = null, loadedFor = null;

    const table = (head, rows) => h('div', { className: 'table-scroll' }, h('table', {},
        h('thead', {}, h('tr', {}, head.map(text => h('th', {}, text)))),
        h('tbody', {}, rows.map(cells => h('tr', {}, cells.map(cell => h('td', {}, cell)))))));
    const row = (label, value, className) => value && h('div', {}, h('dt', {}, label), h('dd', { className: className || '' }, value));

    function showResult(r) {
        const mobile = info?.line === 'mobile';
        const system = { windows: 'Windows computer', apple: mobile ? 'iPhone or iPad' : 'iPhone, iPad or Mac', linux: mobile ? 'Android phone' : 'Android or Linux',
            other: mobile ? 'Phone or tablet' : 'Phone, Mac or Linux' }[r.system];
        const start = r.arrival_ttl && [64, 128, 255].find(n => n >= r.arrival_ttl);
        result.replaceChildren(...[
            h('p', {}, h('b', {}, VERDICTS[r.verdict]), '. ', r.reasons.join(' ')),
            h('dl', { className: 'facts' }, [
                row('Latency through the VPN', r.latency_ms != null && `${r.latency_ms} ms${r.loss_percent ? `, ${r.loss_percent}% lost` : ''}`),
                row('Latency to public address', r.public_hop && `${r.public_hop.ms} ms, ${r.public_hop.hop} hops`),
                row('Hops on the way here', start && String(start - r.arrival_ttl)),
                row('Device, best guess', system),
            ].filter(Boolean)),
            r.path.length > 0 && h('details', {}, h('summary', {}, 'Path to the client'),
                table(['Hop', 'Router', 'Delay'], r.path.map(hop => [String(hop.hop), hop.ip, `${hop.ms} ms`]))),
        ].filter(Boolean));
    }

    async function load() {
        try { info = await api(base); } catch { return; }
        draw();
    }
    function draw() {
        const t = live(serverId, clientId);
        const provider = info && [info.provider, info.asn && `AS${info.asn}`, info.country].filter(Boolean).join(', ');
        facts.replaceChildren(...[
            row(t.online ? 'Connects from' : 'Last connected from', t.endpoint || info?.endpoint || (info && 'Not seen yet'), 'mono'),
            row('Provider', info?.local ? 'Private network' : provider),
            row('Line', { mobile: 'Mobile network', fixed: 'Fixed line' }[info?.line]),
            row('Host name', info?.hostname),
            row('Last handshake', t.last_handshake_at && ago(t.last_handshake_at)),
            row('Same address as', info?.shared_with.join(', ')),
        ].filter(Boolean));
        const open = recent.querySelector('details')?.open;
        recent.replaceChildren(...(info?.addresses.length ? [h('details', { open: Boolean(open) }, h('summary', {}, `Recent addresses (${info.addresses.length})`),
            table(['Address', 'Ports', 'First seen', 'Last seen'], info.addresses.map(a => [a.ip, String(a.ports), dateTime(a.first_seen), dateTime(a.last_seen)])))] : []));
    }
    function refresh() {
        const t = live(serverId, clientId);
        button.disabled = !t.online || button.disabled && result.textContent.startsWith('Measuring');
        button.title = t.online ? '' : 'The client has to be online';
        if (loadedFor !== t.endpoint) { loadedFor = t.endpoint; load(); }
        draw();
    }
    return { element, refresh };
}

async function showConfig(serverId, clientId) {
    const server = findServer(serverId);
    const client = server.clients.find(c => c.id === clientId);
    let config;
    if (!await run(null, async () => { config = await api(`/api/servers/${serverId}/clients/${clientId}/config-both`); })) return;
    const qr = h('div', { className: 'qr' });
    const text = h('textarea', { rows: 12, readOnly: true, value: config.clean_config, ariaLabel: 'Config' });
    let qrDrawn = false;
    if (config.clean_config.length <= 2300) {
        try {
            new QRCode(qr, { text: config.clean_config, width: 560, height: 560,
                correctLevel: config.clean_config.length > 1000 ? QRCode.CorrectLevel.L : QRCode.CorrectLevel.M });
            qrDrawn = true;
        } catch { /* too large, explained below */ }
    }
    const savePng = () => {
        const canvas = qr.querySelector('canvas');
        h('a', { href: canvas.toDataURL('image/png'), download: `${fileName(client.name)}-qr.png` }).click();
    };
    const base = `/api/servers/${serverId}/clients/${clientId}`;
    openDialog({ title: `Config for ${client.name}`,
        body: [
            qrDrawn ? qr : h('p', { className: 'form-error' }, 'This config is too large for a QR code. Download the file instead.'),
            qrDrawn && h('p', { className: 'hint', style: 'text-align:center' }, 'Scan with the AmneziaWG or AmneziaVPN app'),
            h('details', {}, h('summary', {}, 'Config as text'), text,
                h('div', { className: 'actions', style: 'margin-top:10px' },
                    h('button', { className: 'btn', onclick: () => copyText(text.value, text) }, 'Copy'),
                    h('button', { className: 'btn', onclick: () => { text.value = text.value === config.clean_config ? config.full_config : config.clean_config; } }, 'With or without comments'))),
        ],
        foot: [
            h('button', { className: 'btn', onclick: () => download(`${base}/export`) }, 'Export JSON'),
            qrDrawn && h('button', { className: 'btn', onclick: savePng }, 'Save QR image'),
            h('button', { className: 'btn primary', onclick: () => download(`${base}/config`) }, 'Download .conf'),
        ] });
}

function field(label, input, hint) {
    return h('label', { className: 'field' }, label, input, hint && h('small', {}, hint));
}
function check(label, input, hint) {
    return h('label', { className: 'check' }, input, h('span', {}, label, hint && h('small', {}, hint)));
}

async function editClient(server, client = null) {
    let defaults = {};
    try { defaults = await api('/api/default-i-settings'); } catch { /* only used for hints */ }
    const local = epoch => { const d = new Date(epoch * 1000); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
    const name = h('input', { value: client?.name || '', required: true, autocomplete: 'off' });
    const comment = h('input', { value: client?.comment || '', autocomplete: 'off' });
    const allowed = h('input', { value: client?.allowed_ips || FULL_TUNNEL, className: 'mono', autocapitalize: 'none', spellcheck: false });
    const suspendAt = h('input', { type: 'datetime-local', value: client?.suspend_at ? local(client.suspend_at) : '' });
    const cookies = h('select', {}, h('option', { value: 'inherit' }, 'Same as the server'), h('option', { value: 'true' }, 'Disabled'), h('option', { value: 'false' }, 'Enabled'));
    cookies.value = client?.disable_cookies === true ? 'true' : client?.disable_cookies === false ? 'false' : 'inherit';
    const useI = h('input', { type: 'checkbox', checked: client?.apply_i_settings || false });
    const packets = [1, 2, 3, 4, 5].map(n => h('input', { value: client?.i_settings?.[`i${n}`] || '', className: 'mono',
        placeholder: n === 1 && defaults.i1 ? 'Empty uses the built-in packet' : 'Not sent', autocapitalize: 'none', spellcheck: false }));
    const packetFields = h('div', { className: 'fields', hidden: !useI.checked }, packets.map((input, i) => field(`I${i + 1}`, input)));
    useI.addEventListener('change', () => { packetFields.hidden = !useI.checked; });

    const save = async () => {
        const iSettings = {};
        if (useI.checked) packets.forEach((input, i) => { if (input.value.trim()) iSettings[`i${i + 1}`] = input.value.trim(); });
        if (useI.checked && !iSettings.i1 && defaults.i1) iSettings.i1 = defaults.i1;
        const allowedIps = allowed.value.trim() || FULL_TUNNEL;
        const base = `/api/servers/${server.id}/clients`;
        let id = client?.id;
        if (client) {
            await api(`${base}/${id}`, { method: 'PUT', json: { name: name.value.trim(), comment: comment.value.trim() } });
            await api(`${base}/${id}/allowed-ips`, { method: 'PUT', json: { allowed_ips: allowedIps } });
            await api(`${base}/${id}/i-settings`, { method: 'PUT', json: { apply_i_settings: useI.checked, i_settings: iSettings } });
        } else {
            const created = await api(base, { method: 'POST', json: { name: name.value.trim(), comment: comment.value.trim(),
                allowed_ips: allowedIps, apply_i_settings: useI.checked, i_settings: iSettings } });
            id = created.client.id;
        }
        const cookieValue = cookies.value === 'inherit' ? null : cookies.value === 'true';
        if (cookieValue !== (client?.disable_cookies ?? null)) await api(`${base}/${id}/disable-cookies`, { method: 'PUT', json: { disable_cookies: cookieValue } });
        const suspendValue = suspendAt.value ? new Date(suspendAt.value).toISOString() : null;
        if (suspendValue || client?.suspend_at) await api(`${base}/${id}/suspend-time`, { method: 'PUT', json: { suspend_at: suspendValue } });
        dialog.close();
        await loadServers();
        if (!client) showConfig(server.id, id);
    };
    const submit = h('button', { className: 'btn primary', type: 'submit', 'form': 'clientForm' }, client ? 'Save changes' : 'Add client');
    submit.setAttribute('form', 'clientForm');
    const form = h('form', { id: 'clientForm', className: 'fields', onsubmit: e => {
        e.preventDefault();
        run(submit, save, client ? 'Changes saved' : 'Client added');
    } },
        field('Name', name),
        field('Comment', comment),
        field('Traffic sent through the VPN', allowed, `Address ranges, separated by commas. ${FULL_TUNNEL} is everything.`),
        field('Suspend automatically on', suspendAt, 'Leave empty to never suspend.'),
        h('details', { open: useI.checked || cookies.value !== 'inherit' }, h('summary', {}, 'Advanced'),
            h('div', { className: 'fields' },
                server.awg3_enabled && field('Handshake cookies', cookies, 'Only written to this client’s config.'),
                check('Send signature packets (I1–I5)', useI, 'Imitates another protocol before each handshake.'),
                packetFields)),
        client && h('p', { className: 'hint' }, 'Name and comment change only here. For anything else to take effect, import the new config on the device.'));
    const dialog = openDialog({ title: client ? `Edit ${client.name}` : `Add client to ${server.name}`, body: form, kind: 'drawer',
        foot: [h('button', { className: 'btn', type: 'button', onclick: () => dialog.close() }, 'Cancel'), submit] });
    if (!client) name.focus();
}

// ---- one server ----

async function showServer(server) {
    let info, raw;
    if (!await run(null, async () => {
        [info, raw] = await Promise.all([api(`/api/servers/${server.id}/info`), api(`/api/servers/${server.id}/config`)]);
    })) return;
    const row = (label, value, mono) => h('div', {}, h('dt', {}, label), h('dd', { className: mono ? 'mono' : '' }, String(value)));
    const known = Object.values(PARAMS).flat().map(([id]) => id);
    const order = key => known.includes(key) ? known.indexOf(key) : known.length;
    const text = h('textarea', { rows: 14, readOnly: true, value: raw.config_content, ariaLabel: 'Server config' });
    openDialog({ title: server.name, kind: 'wide',
        body: [
            h('dl', { className: 'facts' }, row('Protocol', protocolOf(server)), row('Status', info.status), row('Endpoint', `${info.endpoint}:${info.port}`, true),
                row('Subnet', info.subnet, true), row('DNS', info.dns.join(', '), true), row('MTU', info.mtu), row('Interface', info.interface, true),
                row('Created', dateTime(info.created_at))),
            h('div', {}, h('h3', {}, 'Public key'), h('p', { className: 'mono', style: 'overflow-wrap:anywhere' }, info.public_key)),
            info.obfuscation_enabled && h('div', {}, h('h3', {}, 'Obfuscation'),
                h('dl', { className: 'facts', style: 'margin-top:8px' }, Object.entries(info.obfuscation_params || {}).sort((a, b) => order(a[0]) - order(b[0])).map(([k, v]) => row(k, v, true)),
                    info.disable_cookies && row('DisableCookies', 'on', true))),
            h('details', {}, h('summary', {}, 'Full config (contains private keys)'), text,
                h('button', { className: 'btn', style: 'margin-top:10px', onclick: () => copyText(text.value, text) }, 'Copy')),
        ],
        foot: h('button', { className: 'btn', onclick: () => download(`/api/servers/${server.id}/config/download`) }, 'Download .conf') });
}

const PARAMS = {
    base: [['Jc', 'Junk packets'], ['Jmin', 'Smallest junk'], ['Jmax', 'Largest junk'], ['S1', 'S1'], ['S2', 'S2']],
    v2: [['S3', 'S3'], ['S4', 'S4']],
    headers: [['H1', 'H1'], ['H2', 'H2'], ['H3', 'H3'], ['H4', 'H4']],
    v3: [['ContentPaddingAddition', 'Content padding'], ['RekeyAfterTime', 'Rekey after, s'], ['RekeyTimeout', 'Rekey timeout, s'], ['KeepaliveTimeout', 'Keepalive timeout, s']],
};
const random = (min, max) => min + crypto.getRandomValues(new Uint32Array(1))[0] % (max - min + 1);

function randomParams(protocol) {
    const s1 = random(15, 150);
    let s2 = random(15, 150);
    while (s2 === s1 + 56) s2 = random(15, 150);
    // One value from each quarter of the range, so the four never collide.
    const quarter = 500_000_000;
    const headers = [0, 1, 2, 3].map(i => i * quarter + random(1000, quarter - 1)).sort(() => random(0, 1) - 0.5);
    return {
        Jc: random(4, 12), Jmin: random(8, 40), Jmax: random(60, 160), S1: s1, S2: s2, S3: random(15, 64), S4: random(12, 32),
        H1: headers[0], H2: headers[1], H3: headers[2], H4: headers[3],
        ContentPaddingAddition: '10-50', RekeyAfterTime: '100-120', RekeyTimeout: '5-15', KeepaliveTimeout: '20-40',
    };
}

function checkParams(p, mtu, protocol) {
    const minS = protocol === '3.1' ? 12 : 15;
    const errors = [];
    if (!(p.Jmin < p.Jmax && p.Jmax <= mtu)) errors.push(`Junk sizes: smallest must be below largest, and largest at most the MTU (${mtu}).`);
    for (const key of ['S1', 'S2']) if (!(p[key] >= minS && p[key] <= 150)) errors.push(`${key} must be between ${minS} and 150.`);
    if (p.S1 + 56 === p.S2) errors.push('S2 must not equal S1 + 56.');
    if ('S3' in p && !(p.S3 >= 12 && p.S3 <= 256)) errors.push('S3 must be between 12 and 256.');
    if ('S4' in p && !(p.S4 >= 12 && p.S4 <= 32)) errors.push('S4 must be between 12 and 32.');
    if (new Set([p.H1, p.H2, p.H3, p.H4]).size < 4) errors.push('H1 to H4 must all differ.');
    return errors;
}

function newServer() {
    const ports = state.servers.map(s => Number(s.port));
    let subnet = 0;
    while (state.servers.some(s => s.subnet.startsWith(`10.${subnet}.0.`))) subnet++;
    const name = h('input', { required: true, autocomplete: 'off', placeholder: 'Home' });
    const protocol = h('select', {}, h('option', { value: '3.1' }, 'AWG 3.1 (strongest, needs a recent app)'), h('option', { value: '2.0' }, 'AWG 2.0'),
        h('option', { value: '1.5' }, 'AWG 1.5 (oldest apps)'), h('option', { value: 'none' }, 'Plain WireGuard'));
    const port = h('input', { type: 'number', min: 1, max: 65535, required: true, value: ports.length ? Math.max(...ports) + 1 : 51820 });
    const net = h('input', { required: true, className: 'mono', value: `10.${subnet}.0.0/24`, pattern: '(\\d{1,3}\\.){3}\\d{1,3}/\\d{1,2}', title: 'For example 10.0.0.0/24' });
    // A server already behind a DNS name suggests the same one: it outlives a changing home IP.
    const endpoint = h('input', { className: 'mono', autocapitalize: 'none', spellcheck: false,
        value: state.servers.map(s => s.endpoint).find(e => e && /[a-z]/i.test(e)) || '', placeholder: $('publicIp').textContent });
    const dns = h('input', { required: true, className: 'mono', value: '1.1.1.1, 8.8.8.8' });
    const mtu = h('input', { type: 'number', min: 1280, max: 1440, required: true, value: 1280 });
    const autoStart = h('input', { type: 'checkbox', checked: true });
    const trailers = h('input', { type: 'checkbox' });
    const noCookies = h('input', { type: 'checkbox' });
    const hpk = h('input', { className: 'mono', placeholder: 'Generated when empty', autocapitalize: 'none', spellcheck: false });
    const inputs = {};
    const group = key => h('div', { className: 'fields four', 'data-group': key }, PARAMS[key].map(([id, label]) => field(label, inputs[id] = h('input', { className: 'mono' }))));
    const groups = { base: group('base'), v2: group('v2'), headers: group('headers'),
        v3: h('div', { className: 'fields' }, group('v3'), field('Header protection key', hpk),
            check('Random trailers', trailers, 'Pads packets to a random size. Sets S1 to S4 equal, which this needs.'),
            check('Disable handshake cookies', noCookies, 'Removes the protection against handshake floods.')) };
    const fill = () => { for (const [key, value] of Object.entries(randomParams(protocol.value))) inputs[key].value = value; syncTrailers(); };
    const syncTrailers = () => { if (trailers.checked) for (const key of ['S1', 'S2', 'S3', 'S4']) inputs[key].value = Math.min(32, Math.max(12, Number(inputs.S4.value))); };
    trailers.addEventListener('change', syncTrailers);
    const advanced = h('details', {}, h('summary', {}, 'Obfuscation parameters'),
        h('div', { className: 'fields' }, h('p', { className: 'hint' }, 'Drawn at random for this server. You rarely need to change them.'),
            groups.base, groups.v2, groups.headers, groups.v3, h('div', {}, h('button', { className: 'btn', type: 'button', onclick: fill }, 'Draw new values'))));
    const showGroups = () => {
        advanced.hidden = protocol.value === 'none';
        groups.v2.hidden = !['2.0', '3.1'].includes(protocol.value);
        groups.v3.hidden = protocol.value !== '3.1';
    };
    protocol.addEventListener('change', showGroups);
    showGroups();
    fill();

    const error = h('p', { className: 'form-error', role: 'alert', hidden: true });
    const save = async () => {
        const version = protocol.value;
        const body = { name: name.value.trim(), port: Number(port.value), subnet: net.value.trim(), mtu: Number(mtu.value), dns: dns.value,
            endpoint: endpoint.value.trim(), auto_start: autoStart.checked, obfuscation: version !== 'none',
            awg2: ['2.0', '3.1'].includes(version), awg3: version === '3.1', disable_cookies: version === '3.1' && noCookies.checked };
        if (body.obfuscation) {
            const used = ['base', 'headers', ...(body.awg2 ? ['v2'] : []), ...(body.awg3 ? ['v3'] : [])];
            const params = body.obfuscation_params = {};
            for (const [id] of used.flatMap(key => PARAMS[key])) {
                const value = inputs[id].value.trim();
                params[id] = /^\d+$/.test(value) ? Number(value) : value;
            }
            if (body.awg3) Object.assign(params, { HeaderProtectionKey: hpk.value.trim(), RandomTrailers: trailers.checked ? 'on' : 'off' });
            const problems = checkParams(params, body.mtu, version);
            if (problems.length) {
                advanced.open = true;
                error.hidden = false;
                error.textContent = problems.join(' ');
                throw new Error('Check the obfuscation parameters');
            }
        }
        await api('/api/servers', { method: 'POST', json: body });
        dialog.close();
        await loadServers();
    };
    const submit = h('button', { className: 'btn primary', type: 'submit' }, 'Create server');
    submit.setAttribute('form', 'serverForm');
    const dialog = openDialog({ title: 'New server', kind: 'wide',
        body: h('form', { id: 'serverForm', className: 'fields', onsubmit: e => { e.preventDefault(); error.hidden = true; run(submit, save, 'Server created'); } },
            h('div', { className: 'fields two' }, field('Name', name), field('Protocol', protocol),
                field('UDP port', port, 'Must also be published by the container and forwarded by your router.'),
                field('Address clients connect to', endpoint, 'A DNS name or IP. Empty uses the detected public IP.'),
                field('Tunnel subnet', net), field('DNS for clients', dns), field('MTU', mtu, '1280 works everywhere. 1420 is faster on most networks.')),
            check('Start now and after every restart', autoStart), advanced, error),
        foot: [h('button', { className: 'btn', type: 'button', onclick: () => dialog.close() }, 'Cancel'), submit] });
    name.focus();
}

// ---- import and export ----

function pickFile(url) {
    const input = $('importFile');
    input.value = '';
    input.onchange = () => {
        if (!input.files[0]) return;
        const body = new FormData();
        body.append('file', input.files[0]);
        run(null, async () => {
            const result = await api(url, { method: 'POST', body });
            toast(result.message || 'Imported');
            await loadServers();
        });
    };
    input.click();
}
const importInto = server => pickFile(`/api/import/client/${server.id}`);

// ---- logs ----

async function showLogs() {
    let logs;
    if (!await run(null, async () => { logs = await api('/api/logs/list'); })) return;
    const select = h('select', { ariaLabel: 'Log' }, logs.map(l => h('option', { value: l.path }, `${l.name} (${l.size_human})`)));
    const text = h('pre', { tabIndex: 0 });
    const load = () => run(null, async () => {
        const data = await api(`/api/logs/view?lines=200&path=${encodeURIComponent(select.value)}`);
        text.textContent = data.lines || 'This log is empty.';
        text.scrollTop = text.scrollHeight;
    });
    select.addEventListener('change', load);
    openDialog({ title: 'Logs', kind: 'wide', body: logs.length ? [select, text] : h('p', { className: 'empty' }, 'No log files yet.'),
        foot: logs.length && [h('button', { className: 'btn', onclick: load }, 'Reload'),
            h('button', { className: 'btn', onclick: () => download(`/api/logs/download?path=${encodeURIComponent(select.value)}`) }, 'Download')] });
    if (logs.length) load();
}

// ---- AmneziaWG updates ----

async function loadUpdates() {
    try { state.updates = await api('/api/updates'); } catch { return; }
    renderUpdateNotice();
    // The first check runs in the background right after a start.
    if (state.updates.enabled && !state.updates.checked_at && !state.updates.error) setTimeout(loadUpdates, 10000);
}

function renderUpdateNotice() {
    const outdated = state.updates.components.filter(c => c.update_available);
    const key = outdated.map(c => c.name + c.latest).join();
    const notice = $('updateNotice');
    notice.hidden = !outdated.length || localStorage.getItem('dismissedUpdate') === key;
    notice.replaceChildren(h('span', {}, outdated.map(c => `${c.name} ${c.latest} is out, you run ${c.current}.`).join(' ')), h('div', { className: 'spacer' }),
        h('button', { className: 'btn', onclick: showUpdates }, 'See what changed'),
        h('button', { className: 'btn', onclick: () => { localStorage.setItem('dismissedUpdate', key); notice.hidden = true; } }, 'Hide'));
}

function showUpdates() {
    const content = h('div', { className: 'fields' });
    const draw = () => {
        const { components, checked_at: checked, error, enabled } = state.updates;
        content.replaceChildren(...[...components.map(c => h('div', {}, h('h3', {}, c.name),
            h('p', {}, c.update_available ? `${c.latest} is out, you run ${c.current}.` : `${c.current || 'Unknown version'}${c.latest ? ', up to date' : ''}`),
            c.changes.length > 0 && h('ul', { className: 'changes' }, c.changes.map(change => h('li', {}, change))),
            h('a', { href: c.url, target: '_blank', rel: 'noopener' }, c.update_available ? 'All changes on GitHub' : 'Versions on GitHub'))),
            components.some(c => c.update_available) && h('div', {}, h('h3', {}, 'To update, run this on the server, in the project folder'), h('pre', {}, './update.sh')),
            h('p', { className: 'hint' }, error ? `${error}. It is tried again within an hour.` : !enabled ? 'Automatic checks are off (UPDATE_CHECK=false).'
                : checked ? `Checked ${ago(checked)}, repeats once a day.` : 'Checking…')].filter(Boolean));
    };
    draw();
    const button = h('button', { className: 'btn', onclick: () => run(button, async () => {
        state.updates = await api('/api/updates/check', { method: 'POST' });
        draw();
        renderUpdateNotice();
    }) }, 'Check now');
    openDialog({ title: 'AmneziaWG versions', body: content, foot: button });
}

// ---- start ----

function setConnection(kind, text) {
    $('connection').className = `connection ${kind}`;
    $('connection').lastChild.textContent = text;
}

function connect() {
    const socket = io({ path: '/socket.io', reconnectionDelayMax: 5000 });
    socket.on('connect', () => setConnection('on', 'Live'));
    socket.on('disconnect', reason => {
        setConnection('off', 'Disconnected');
        if (reason === 'io server disconnect') loadServers();
    });
    // Also raised when the sign-in expired; the API call then leads to the login page.
    socket.on('connect_error', () => { setConnection('off', 'Reconnecting…'); api('/api/updates').catch(() => {}); });
    socket.on('status', data => { $('publicIp').textContent = data.public_ip; });
    socket.on('server_status', loadServers);
    socket.on('traffic_update', data => {
        state.traffic = data.client_traffic;
        state.serverTraffic = data.server_traffic;
        updateLive();
    });
}

async function loadUptime() {
    try { $('uptime').textContent = (await api('/api/system/uptime')).uptime.split(' ').filter(p => !p.startsWith('0')).slice(0, 2).join(' ') || '0s'; } catch { /* shown again next minute */ }
}

function start() {
    $('themeToggle').addEventListener('click', () => {
        const theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
        document.documentElement.dataset.theme = theme;
        localStorage.setItem('theme', theme);
    });
    $('mainMenu').addEventListener('click', e => openMenu(e.currentTarget, [
        ['Import', () => pickFile('/api/import')],
        ['Export everything', () => download('/api/export/all')],
        ['Detect public IP again', () => run(null, async () => { $('publicIp').textContent = (await api('/api/system/refresh-ip')).public_ip; await loadServers(); }, 'Public IP updated')],
        ['AmneziaWG versions', () => state.updates && showUpdates()],
        ['Logs', showLogs],
        ['Sign out', async () => { await fetch('/logout', { method: 'POST' }); location.href = '/login'; }],
    ]));
    $('newServer').addEventListener('click', newServer);
    $('clientSearch').addEventListener('input', e => { state.search = e.target.value.trim(); state.servers.forEach(renderClients); updateLive(); });
    $('trafficServer').addEventListener('change', e => { state.trafficServer = e.target.value; loadHistory(); });
    setupRanges($('rangePicker'), state.range, range => { state.range = range; localStorage.setItem('range', range); loadHistory(); });
    let resizing;
    let width = innerWidth;
    addEventListener('resize', () => {
        if (innerWidth === width) return;   // phones resize when the address bar hides
        width = innerWidth;
        clearTimeout(resizing);
        resizing = setTimeout(loadHistory, 200);
    });
    setInterval(() => { if (!document.hidden) { loadHistory(); loadUptime(); } }, 60000);
    connect();
    loadServers();
    loadUptime();
    loadUpdates();
}
start();

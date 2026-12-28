// Traffic chart: average download and upload rate over time, as plain SVG.
const SVG_NS = 'http://www.w3.org/2000/svg';

function svgEl(name, attrs = {}, text) {
    const el = document.createElementNS(SVG_NS, name);
    for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
    if (text !== undefined) el.textContent = text;
    return el;
}

function formatRate(bits) {
    const units = ['bit/s', 'kbit/s', 'Mbit/s', 'Gbit/s'];
    let i = 0;
    while (bits >= 1000 && i < units.length - 1) { bits /= 1000; i++; }
    return `${i === 0 || bits >= 100 ? Math.round(bits) : Number(bits.toFixed(1))} ${units[i]}`;
}

function formatBytes(bytes) {
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    let i = 0;
    while (bytes >= 1000 && i < units.length - 1) { bytes /= 1000; i++; }
    return `${i === 0 || bytes >= 100 ? Math.round(bytes) : bytes.toFixed(1)} ${units[i]}`;
}

// The smallest 1/2/5 step that covers max in at most 4 gridlines.
function niceStep(max) {
    const raw = max / 4;
    const base = 10 ** Math.floor(Math.log10(raw));
    return [1, 2, 5, 10].map(m => m * base).find(s => s >= raw * 0.999);
}

function renderTrafficChart(container, data, { height = 230 } = {}) {
    const { points, step, range } = data;
    const long = range === '7d' || range === '30d';
    const time = (t, full) => new Date(t * 1000).toLocaleString([], long
        ? { day: 'numeric', month: 'short', ...(full && { hour: '2-digit', minute: '2-digit' }) }
        : { hour: '2-digit', minute: '2-digit' });
    // The last step is still filling up: average it over the time that has passed.
    const seconds = t => Math.max(30, Math.min(step, data.now - t));
    const rates = points.map(([t, down, up]) => ({
        t, down, up,
        downRate: down === null ? null : down * 8 / seconds(t),
        upRate: up === null ? null : up * 8 / seconds(t),
    }));
    const known = rates.filter(p => p.down !== null);
    const total = key => known.reduce((sum, p) => sum + p[key], 0);

    const root = document.createElement('div');
    root.className = 'chart';

    const legend = document.createElement('div');
    legend.className = 'chart-legend';
    for (const [key, label] of [['down', 'Downloaded'], ['up', 'Uploaded']]) {
        const item = document.createElement('span');
        const swatch = document.createElement('i');
        swatch.className = `key ${key}`;
        const value = document.createElement('b');
        value.textContent = formatBytes(total(key));
        item.append(swatch, label, value);
        legend.append(item);
    }
    root.append(legend);

    const width = Math.max(280, container.clientWidth || 600);
    const margin = { top: 12, right: 6, bottom: 24, left: 66 };
    const plotW = width - margin.left - margin.right;
    const plotH = height - margin.top - margin.bottom;
    const peak = Math.max(1000, ...known.map(p => Math.max(p.downRate, p.upRate)));
    const gridStep = niceStep(peak);
    const top = Math.ceil(peak / gridStep) * gridStep;
    const x = i => margin.left + (points.length > 1 ? i / (points.length - 1) : 0) * plotW;
    const y = v => margin.top + plotH - v / top * plotH;

    const svg = svgEl('svg', { viewBox: `0 0 ${width} ${height}`, role: 'img', tabindex: 0,
        'aria-label': `Average traffic rate. Downloaded ${formatBytes(total('down'))}, uploaded ${formatBytes(total('up'))}. Use the arrow keys to read values.` });
    for (let v = 0; v <= top * 1.001; v += gridStep) {
        svg.append(svgEl('line', { class: 'grid', x1: margin.left, x2: width - margin.right, y1: y(v), y2: y(v) }));
        svg.append(svgEl('text', { class: 'axis', x: margin.left - 8, y: y(v) + 4, 'text-anchor': 'end' }, v ? formatRate(v) : '0'));
    }
    // Label round local times only, as densely as the width allows.
    const minutes = t => { const d = new Date(t * 1000); return d.getHours() * 60 + d.getMinutes(); };
    const labels = [5, 10, 15, 30, 60, 120, 180, 240, 360, 720, 1440, 2880, 4320, 7200, 10080].map(every => points
        .map(([t], i) => ({ t, i }))
        .filter(({ t }) => every <= 1440 ? minutes(t) % every === 0 : minutes(t) < step / 60 && Math.floor(t / 86400) % (every / 1440) === 0))
        .find(list => list.length * 78 <= plotW) || [];
    for (const { t, i } of labels) {
        const cx = Math.max(margin.left + 18, Math.min(width - margin.right - 18, x(i)));
        svg.append(svgEl('text', { class: 'axis', x: cx, y: height - 5, 'text-anchor': 'middle' }, time(t)));
    }

    const first = rates.findIndex(p => p.down !== null);
    if (first >= 0) {
        const path = key => rates.slice(first).map((p, i) => `${i ? 'L' : 'M'}${x(first + i).toFixed(1)},${y(p[key]).toFixed(1)}`).join('');
        svg.append(svgEl('path', { class: 'area', d: `${path('downRate')}L${x(rates.length - 1)},${y(0)}L${x(first)},${y(0)}Z` }));
        svg.append(svgEl('path', { class: 'line down', d: path('downRate') }));
        svg.append(svgEl('path', { class: 'line up', d: path('upRate') }));
    }

    // Hover, touch and arrow keys all move the same crosshair.
    const cross = svgEl('g', { visibility: 'hidden' });
    const crossLine = svgEl('line', { class: 'cross', y1: margin.top, y2: margin.top + plotH });
    const marks = { down: svgEl('circle', { class: 'mark down', r: 5 }), up: svgEl('circle', { class: 'mark up', r: 5 }) };
    cross.append(crossLine, marks.down, marks.up);
    svg.append(cross);
    const tip = document.createElement('div');
    tip.className = 'chart-tip';
    tip.hidden = true;
    let current = rates.length - 1;

    const show = i => {
        current = Math.max(Math.max(first, 0), Math.min(rates.length - 1, i));
        const p = rates[current];
        if (!p || p.down === null) return;
        const cx = x(current);
        crossLine.setAttribute('x1', cx);
        crossLine.setAttribute('x2', cx);
        const when = document.createElement('div');
        when.className = 'muted';
        when.textContent = time(p.t, true);
        tip.replaceChildren(when);
        for (const [key, label] of [['down', 'download'], ['up', 'upload']]) {
            marks[key].setAttribute('cx', cx);
            marks[key].setAttribute('cy', y(p[`${key}Rate`]));
            const row = document.createElement('div');
            const swatch = document.createElement('i');
            swatch.className = `key ${key}`;
            const value = document.createElement('b');
            value.textContent = formatRate(p[`${key}Rate`]);
            row.append(swatch, value, label);
            tip.append(row);
        }
        cross.setAttribute('visibility', 'visible');
        tip.hidden = false;
        const px = cx / width * svg.clientWidth;
        tip.style.left = `${px > svg.clientWidth / 2 ? px - tip.offsetWidth - 12 : px + 12}px`;
    };
    const hide = () => { cross.setAttribute('visibility', 'hidden'); tip.hidden = true; };
    const track = e => {
        const box = svg.getBoundingClientRect();
        const px = (e.clientX - box.left) / box.width * width;
        show(Math.round((px - margin.left) / plotW * (points.length - 1)));
    };
    svg.addEventListener('pointermove', track);
    svg.addEventListener('pointerdown', track);
    svg.addEventListener('pointerleave', hide);
    svg.addEventListener('focus', () => { if (svg.matches(':focus-visible')) show(rates.length - 1); });
    svg.addEventListener('blur', hide);
    svg.addEventListener('keydown', e => {
        const move = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
        if (move) { e.preventDefault(); show(current + move); }
    });
    root.append(svg, tip);

    if (known.length) {
        const details = document.createElement('details');
        const summary = document.createElement('summary');
        summary.textContent = 'Show as table';
        details.append(summary);
        details.addEventListener('toggle', () => {
            if (details.children.length > 1) return;
            const scroll = document.createElement('div');
            scroll.className = 'table-scroll';
            const table = document.createElement('table');
            const row = (cells, tag) => {
                const tr = table.insertRow();
                for (const cell of cells) {
                    const el = document.createElement(tag);
                    el.textContent = cell;
                    tr.append(el);
                }
            };
            row(['Time', 'Downloaded', 'Uploaded'], 'th');
            for (const p of known.slice().reverse()) row([time(p.t, true), formatBytes(p.down), formatBytes(p.up)], 'td');
            scroll.append(table);
            details.append(scroll);
        });
        root.append(details);
    }
    container.replaceChildren(root);
}

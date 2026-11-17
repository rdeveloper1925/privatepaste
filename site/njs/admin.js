// GET /admin: the owner's read-only view of the hosted-version sign-ups (/data/signups/hosted.jsonl, written by
// notify.js). Behind HTTP basic auth with the password in SITE_ADMIN_PASSWORD (any user name); without one the page
// doesn't exist (404). It only reads: deleting an address stays a command on the server (site/README.md). The copy
// button and the release figures come from /admin-page.js. Plain njs like notify.js, and importable by Node for
// site/test/admin.test.mjs.
import fs from 'fs';
import crypto from 'crypto';

const FILE = '/data/signups/hosted.jsonl';
const DIR = '/data/signups';

function sha256(s) {
    return crypto.createHash('sha256').update(s).digest('hex');
}

function enabled(password) {
    return typeof password === 'string' && password.length > 0;
}

// "Basic base64(user:password)" with the right password. Both sides are hashed first, so the comparison takes the
// same time however much of the password a guess gets right.
function authorized(header, password) {
    if (!enabled(password)) return false;
    const m = /^Basic\s+([A-Za-z0-9+\/=]+)\s*$/i.exec(String(header || ''));
    if (!m) return false;
    let decoded;
    try {
        decoded = Buffer.from(m[1], 'base64').toString('utf8');
    } catch (e) {
        return false;
    }
    const colon = decoded.indexOf(':');
    if (colon < 0) return false;
    return sha256(decoded.slice(colon + 1)) === sha256(password);
}

// The sign-ups, newest first. A line someone edited by hand is shown as it is rather than hidden.
function parseList(text) {
    const entries = [];
    const lines = String(text || '').split('\n');
    for (let i = 0; i < lines.length; i++) {
        if (!lines[i].trim()) continue;
        try {
            const o = JSON.parse(lines[i]);
            entries.push({ email: String(o.email || ''), at: String(o.at || '') });
        } catch (e) {
            entries.push({ email: lines[i], at: '' });
        }
    }
    entries.sort(function (a, b) { return a.at < b.at ? 1 : a.at > b.at ? -1 : 0; });
    return entries;
}

function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
        return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
}

// 2026-11-03T10:20:30.000Z -> 2026-11-03 10:20 UTC
function formatTime(iso) {
    const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(iso);
    return m ? m[1] + ' ' + m[2] + ' UTC' : iso;
}

const DAY = 86400000;
const WEEKS = 12;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// Sign-ups per week (Monday to Sunday, UTC) for the last `weeks` weeks, newest first: [{ start (ms), count }].
function weekly(entries, now, weeks) {
    const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    const thisMonday = today - ((now.getUTCDay() + 6) % 7) * DAY;
    const first = thisMonday - (weeks - 1) * 7 * DAY;
    const counts = [];
    for (let i = 0; i < weeks; i++) counts.push(0);
    for (let i = 0; i < entries.length; i++) {
        const t = Date.parse(entries[i].at);
        if (isNaN(t) || t < first) continue;
        const w = Math.floor((t - first) / (7 * DAY));
        if (w < weeks) counts[w]++;
    }
    const result = [];
    for (let i = weeks - 1; i >= 0; i--) result.push({ start: first + i * 7 * DAY, count: counts[i] });
    return result;
}

function weekLabel(start, index) {
    if (index === 0) return 'This week';
    const d = new Date(start);
    return MONTHS[d.getUTCMonth()] + ' ' + d.getUTCDate();
}

// One row per week with a bar as wide as its share of the busiest week. SVG attributes, not inline styles, which
// the Content-Security-Policy refuses.
function renderWeeks(weeks) {
    let max = 0;
    for (let i = 0; i < weeks.length; i++) if (weeks[i].count > max) max = weeks[i].count;
    let html = '<h2>Last ' + weeks.length + ' weeks</h2>\n<ol class="weeks">\n';
    for (let i = 0; i < weeks.length; i++) {
        const width = max ? Math.max(weeks[i].count ? 1 : 0, Math.round(weeks[i].count / max * 100)) : 0;
        html += '<li><span class="wk">' + weekLabel(weeks[i].start, i) + '</span>' +
            '<svg class="bar" viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden="true">' +
            '<rect width="' + width + '" height="10" rx="2"/></svg>' +
            '<span class="n">' + weeks[i].count + '</span></li>\n';
    }
    return html + '</ol>\n';
}

// state: { entries, weeks, missing (no file yet), failed (couldn't read it), unmounted (no volume) }
function render(state) {
    const n = state.entries.length;
    let body = '';
    if (state.unmounted) {
        body += '<p class="warn">/data/signups is not a mounted volume, so this list is lost on the next deploy. ' +
            'Add the volume in Dokploy (site/README.md).</p>\n';
    }
    if (state.failed) {
        body += '<p class="warn">Couldn\'t read the list. The container log has the error.</p>\n';
    } else if (n === 0) {
        body += '<p class="count">No sign-ups yet.</p>\n';
    } else {
        body += '<p class="count"><strong>' + n + '</strong> ' + (n === 1 ? 'person has' : 'people have') +
            ' signed up.</p>\n';
        if (state.weeks) body += renderWeeks(state.weeks);
        // The button appears once admin-page.js runs (it copies the addresses from the table).
        body += '<div class="list-head"><h2>Addresses</h2>' +
            '<button type="button" id="copy-emails" hidden>Copy all addresses</button></div>\n' +
            '<p class="copy-status" id="copy-status" role="status"></p>\n' +
            '<table>\n<thead><tr><th>Email</th><th>Signed up</th></tr></thead>\n<tbody>\n';
        for (let i = 0; i < n; i++) {
            body += '<tr><td class="email">' + escapeHtml(state.entries[i].email) + '</td><td>' +
                escapeHtml(formatTime(state.entries[i].at)) + '</td></tr>\n';
        }
        body += '</tbody>\n</table>\n';
    }
    // Filled in by admin-page.js from /releases.json.
    body += '<section id="releases" aria-labelledby="releases-title">\n<h2 id="releases-title">Releases</h2>\n' +
        '<p class="muted" id="releases-status">Loading releases…</p>\n</section>\n';
    return '<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n' +
        '<meta name="viewport" content="width=device-width, initial-scale=1">\n' +
        '<meta name="robots" content="noindex, nofollow">\n' +
        '<title>Sign-ups · PrivatePaste</title>\n<link rel="stylesheet" href="/admin.css">\n' +
        '<script type="module" src="/admin-page.js"></script>\n</head>\n<body>\n<main>\n' +
        '<h1>Hosted version sign-ups</h1>\n' + body +
        '<p class="note">Personal data: don\'t copy it into the repository, issues or chats. ' +
        'To delete an address, see site/README.md.</p>\n</main>\n</body>\n</html>\n';
}

// deps: readFile(path), mounted(), now()
function load(deps) {
    const state = { entries: [], weeks: null, missing: false, failed: false, unmounted: !deps.mounted() };
    try {
        state.entries = parseList(deps.readFile(FILE));
        state.weeks = weekly(state.entries, deps.now(), WEEKS);
    } catch (e) {
        if (e.code === 'ENOENT') state.missing = true;
        else state.failed = true;
    }
    return state;
}

function realDeps() {
    return {
        readFile: function (path) { return fs.readFileSync(path, 'utf8'); },
        now: function () { return new Date(); },
        mounted: function () {
            try {
                return fs.readFileSync('/proc/mounts', 'utf8').indexOf(' ' + DIR + ' ') >= 0;
            } catch (e) {
                return true;
            }
        },
    };
}

// What /admin answers: { status, headers, body }.
function respond(method, authHeader, password, deps) {
    if (!enabled(password)) return { status: 404, headers: {}, body: '' };
    if (method !== 'GET' && method !== 'HEAD') return { status: 405, headers: { 'Allow': 'GET, HEAD' }, body: '' };
    if (!authorized(authHeader, password)) {
        return {
            status: 401,
            headers: { 'WWW-Authenticate': 'Basic realm="PrivatePaste sign-ups", charset="UTF-8"' },
            body: 'Sign in to see the sign-ups.\n',
        };
    }
    return { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' }, body: render(load(deps)) };
}

function page(r) {
    const res = respond(r.method, r.headersIn['Authorization'], process.env.SITE_ADMIN_PASSWORD, realDeps());
    const names = Object.keys(res.headers);
    for (let i = 0; i < names.length; i++) r.headersOut[names[i]] = res.headers[names[i]];
    r.headersOut['X-Robots-Tag'] = 'noindex, nofollow';
    if (res.status === 404) {
        r.return(404);
        return;
    }
    r.return(res.status, res.body);
}

export default {
    page: page,
    enabled: enabled,
    authorized: authorized,
    parseList: parseList,
    escapeHtml: escapeHtml,
    formatTime: formatTime,
    weekly: weekly,
    render: render,
    load: load,
    respond: respond,
};

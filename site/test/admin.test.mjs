// The owner's sign-up view (site/njs/admin.js), run under Node with fake files.
//   node --test "site/test/*.test.mjs"
import { test } from 'node:test';
import assert from 'node:assert/strict';
import admin from '../njs/admin.js';

const PASSWORD = 'correct horse battery staple';
const basic = (user, pass) => 'Basic ' + Buffer.from(`${user}:${pass}`).toString('base64');

function deps(text, { mounted = true } = {}) {
    return {
        readFile: () => {
            if (text instanceof Error) throw text;
            return text;
        },
        mounted: () => mounted,
        now: () => NOW,
    };
}

// A Friday: this week started on Monday 2026-11-02.
const NOW = new Date('2026-11-06T12:00:00.000Z');

const LIST = '{"email":"old@example.com","at":"2026-11-01T08:00:00.000Z"}\n' +
    '{"email":"new@example.com","at":"2026-11-05T17:45:12.000Z"}\n';

test('without a password the page does not exist', () => {
    for (const pw of [undefined, '']) {
        const res = admin.respond('GET', basic('admin', pw), pw, deps(LIST));
        assert.equal(res.status, 404, JSON.stringify(pw));
        assert.equal(res.body, '');
    }
});

test('asks for the password and shows nothing without the right one', () => {
    for (const header of [undefined, '', 'Bearer x', basic('admin', 'wrong password!!!!'), basic('admin', PASSWORD + ' '),
        'Basic !!!', 'Basic ' + Buffer.from('no-colon').toString('base64')]) {
        const res = admin.respond('GET', header, PASSWORD, deps(LIST));
        assert.equal(res.status, 401, String(header));
        assert.match(res.headers['WWW-Authenticate'], /^Basic realm=/);
        assert.doesNotMatch(res.body, /example\.com/);
    }
});

test('the right password with any user name shows the list, newest first', () => {
    for (const user of ['admin', '', 'me']) {
        const res = admin.respond('GET', basic(user, PASSWORD), PASSWORD, deps(LIST));
        assert.equal(res.status, 200);
        assert.match(res.headers['Content-Type'], /^text\/html/);
        assert.match(res.body, /<strong>2<\/strong> people have signed up/);
        assert.ok(res.body.indexOf('new@example.com') < res.body.indexOf('old@example.com'));
        assert.match(res.body, /2026-11-05 17:45 UTC/);
    }
});

test('any password works, short or with colons in it', () => {
    assert.equal(admin.authorized(basic('admin', 'x'), 'x'), true);
    const pw = 'pass:with:colons:in:it';
    assert.equal(admin.authorized(basic('admin', pw), pw), true);
});

test('only GET and HEAD', () => {
    const res = admin.respond('POST', basic('admin', PASSWORD), PASSWORD, deps(LIST));
    assert.equal(res.status, 405);
});

test('no file yet, an unreadable file and a missing volume each say so', () => {
    const missing = admin.respond('GET', basic('a', PASSWORD), PASSWORD,
        deps(Object.assign(new Error('x'), { code: 'ENOENT' })));
    assert.match(missing.body, /No sign-ups yet/);

    const failed = admin.respond('GET', basic('a', PASSWORD), PASSWORD,
        deps(Object.assign(new Error('x'), { code: 'EACCES' })));
    assert.match(failed.body, /Couldn't read the list/);

    const unmounted = admin.respond('GET', basic('a', PASSWORD), PASSWORD, deps(LIST, { mounted: false }));
    assert.match(unmounted.body, /not a mounted volume/);
    assert.match(unmounted.body, /new@example\.com/);
});

test('one sign-up reads naturally', () => {
    const res = admin.respond('GET', basic('a', PASSWORD), PASSWORD, deps(LIST.split('\n')[0] + '\n'));
    assert.match(res.body, /<strong>1<\/strong> person has signed up/);
});

test('hand-edited lines are shown escaped, not run', () => {
    const entries = admin.parseList('<script>alert(1)</script>\n\n{"email":"a@b.co","at":"2026-11-01T00:00:00.000Z"}\n');
    assert.equal(entries.length, 2);
    const html = admin.render({ entries, unmounted: false, failed: false });
    assert.doesNotMatch(html, /<script>/);
    assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
});

test('counts sign-ups per Monday-to-Sunday week, newest first, for 12 weeks', () => {
    const entries = admin.parseList(LIST +
        '{"email":"mon@example.com","at":"2026-11-02T00:00:00.000Z"}\n' +
        '{"email":"ancient@example.com","at":"2026-01-01T00:00:00.000Z"}\n' +
        'hand-edited line\n');
    const weeks = admin.weekly(entries, NOW, 12);
    assert.equal(weeks.length, 12);
    assert.equal(new Date(weeks[0].start).toISOString().slice(0, 10), '2026-11-02');
    assert.equal(new Date(weeks[1].start).toISOString().slice(0, 10), '2026-10-26');
    assert.deepEqual(weeks.slice(0, 3).map(w => w.count), [2, 1, 0], 'Sunday 1 Nov belongs to the week before');
    assert.equal(weeks.reduce((s, w) => s + w.count, 0), 3, 'older and undated lines are left out');
});

test('the page shows the weeks, the copy button and the releases slot', () => {
    const res = admin.respond('GET', basic('a', PASSWORD), PASSWORD, deps(LIST));
    assert.match(res.body, /<h2>Last 12 weeks<\/h2>/);
    assert.match(res.body, /<span class="wk">This week<\/span><svg[^>]*><rect width="100"/);
    assert.match(res.body, /<span class="wk">Oct 26<\/span><svg[^>]*><rect width="100"/);
    assert.match(res.body, /<span class="wk">Oct 19<\/span><svg[^>]*><rect width="0"/);
    assert.match(res.body, /<button type="button" id="copy-emails" hidden>/);
    assert.match(res.body, /<td class="email">new@example\.com<\/td>/);
    assert.match(res.body, /id="releases-status"/);
    assert.match(res.body, /<script type="module" src="\/admin-page\.js"><\/script>/);
    assert.doesNotMatch(res.body, /style="/, 'the CSP refuses inline styles');
});

test('with no sign-ups yet there is no chart or button, but the releases still show', () => {
    const res = admin.respond('GET', basic('a', PASSWORD), PASSWORD, deps(Object.assign(new Error('x'), { code: 'ENOENT' })));
    assert.doesNotMatch(res.body, /Last 12 weeks|copy-emails/);
    assert.match(res.body, /id="releases"/);
});

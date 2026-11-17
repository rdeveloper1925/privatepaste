// The browser half of /admin (site/admin-page.js): turning GitHub's release list into per-app figures.
//   node --test "site/test/*.test.mjs"
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { summarizeReleases } from '../admin-page.js';

const rel = (tag, date, assets = [], extra = {}) => ({
    tag_name: tag, published_at: `${date}T10:00:00Z`, draft: false, prerelease: false,
    assets: assets.map(([name, n]) => ({ name, download_count: n })), ...extra,
});

const RELEASES = [
    rel('desktop-v0.6.4', '2026-11-10', [['PrivatePaste-0.6.4-win-x64.msi', 12], ['PrivatePaste-0.6.4-linux-x64.tar.gz', 3]]),
    rel('desktop-v0.7.0-rc1', '2026-11-15', [['PrivatePaste-0.7.0-rc1-win-x64.msi', 2]], { prerelease: true }),
    rel('desktop-v0.6.3', '2026-11-01', [['PrivatePaste-0.6.3-win-x64.msi', 40]]),
    rel('android-v0.6.4', '2026-11-10', [['PrivatePaste-0.6.4.apk', 7]]),
    rel('extension-v0.6.4', '2026-11-11', [['privatepaste-extension-0.6.4.zip', 1]], { draft: true }),
    rel('server-v0.6.4', '2026-11-10'),
];

test('per app: the newest final release, its files and every release counted together', () => {
    const [desktop, android, extension, server] = summarizeReleases(RELEASES);
    assert.deepEqual(desktop, {
        name: 'Desktop', version: '0.6.4', date: '2026-11-10',
        files: [{ name: 'PrivatePaste-0.6.4-win-x64.msi', downloads: 12 }, { name: 'PrivatePaste-0.6.4-linux-x64.tar.gz', downloads: 3 }],
        total: 57,
    });
    assert.equal(android.version, '0.6.4');
    assert.equal(android.total, 7);
    assert.deepEqual(extension, { name: 'Edge extension', version: null, date: null, files: [], total: 0 }, 'drafts are ignored');
    assert.equal(server.version, '0.6.4');
    assert.deepEqual(server.files, []);
});

test('an empty or odd list does not throw', () => {
    assert.equal(summarizeReleases([]).every(a => a.version === null && a.total === 0), true);
    assert.doesNotThrow(() => summarizeReleases([{ tag_name: 'desktop-v1.0.0' }, { name: 'no tag' }]));
});

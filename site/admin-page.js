// The browser half of /admin (njs/admin.js renders the page): the "Copy all addresses" button and the release
// figures from /releases.json, the GitHub release list this site's nginx caches. An ES module, so
// site/test/admin-page.test.mjs can import summarizeReleases without a browser.

// The apps the homepage offers, by release tag prefix.
export const APPS = [
    { prefix: "desktop-v", name: "Desktop" },
    { prefix: "android-v", name: "Android" },
    { prefix: "extension-v", name: "Edge extension" },
    { prefix: "server-v", name: "Server" },
];

// Per app: the newest final release (version, date, its files with GitHub's download counts) and the downloads of
// every release of that app together. Drafts and prereleases are left out of "newest" but counted in the total.
export function summarizeReleases(releases) {
    return APPS.map((app) => {
        const own = releases.filter((r) => !r.draft && typeof r.tag_name === "string" && r.tag_name.startsWith(app.prefix));
        const latest = own
            .filter((r) => !r.prerelease)
            .sort((a, b) => String(b.published_at).localeCompare(String(a.published_at)))[0];
        const total = own.reduce((sum, r) => sum + (r.assets || []).reduce((s, a) => s + (a.download_count || 0), 0), 0);
        return {
            name: app.name,
            version: latest ? latest.tag_name.slice(app.prefix.length) : null,
            date: latest && latest.published_at ? latest.published_at.slice(0, 10) : null,
            files: latest ? (latest.assets || []).map((a) => ({ name: a.name, downloads: a.download_count || 0 })) : [],
            total,
        };
    });
}

function el(tag, attrs, ...children) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) node.setAttribute(k, v);
    for (const c of children) node.append(c);
    return node;
}

function setUpCopy() {
    const button = document.getElementById("copy-emails");
    const status = document.getElementById("copy-status");
    if (!button || !navigator.clipboard) return;
    button.hidden = false;
    button.addEventListener("click", async () => {
        const emails = [...document.querySelectorAll("td.email")].map((td) => td.textContent.trim()).filter(Boolean);
        try {
            await navigator.clipboard.writeText(emails.join(", "));
            status.textContent = `Copied ${emails.length} ${emails.length === 1 ? "address" : "addresses"}. Paste them in Bcc.`;
        } catch {
            status.textContent = "Couldn't copy. Select the addresses in the table instead.";
        }
    });
}

async function showReleases() {
    const section = document.getElementById("releases");
    const status = document.getElementById("releases-status");
    if (!section) return;
    let releases;
    try {
        const res = await fetch("/releases.json");
        if (!res.ok) throw new Error(String(res.status));
        releases = await res.json();
    } catch {
        status.textContent = "Couldn't load the releases from GitHub. Try again later.";
        return;
    }
    status.textContent = "Download counts are GitHub's: downloads Cloudflare serves from its cache aren't counted, so the real numbers are higher.";
    for (const app of summarizeReleases(releases)) {
        const card = el("div", { class: "release" });
        const head = el("div", { class: "release-head" }, el("h3", {}, app.name));
        head.append(el("span", { class: "muted" }, app.version ? `${app.version} · ${app.date}` : "No release yet"));
        card.append(head);
        if (app.files.length) {
            const list = el("ul", { class: "files" });
            for (const f of app.files) list.append(el("li", {}, el("span", { class: "file" }, f.name), el("span", { class: "n" }, String(f.downloads))));
            card.append(list);
        }
        if (app.total) card.append(el("p", { class: "muted total" }, `${app.total} ${app.total === 1 ? "download" : "downloads"} across all versions`));
        section.append(card);
    }
}

if (typeof document !== "undefined") {
    setUpCopy();
    showReleases();
}

const DEFAULT_APP_URL = "http://localhost:8002";

const SITE_DOMAINS = {
  indeed:        ".indeed.com",
  linkedin:      ".linkedin.com",
  deakin_talent: "talent.deakin.edu.au",
};

function normalizeUrl(raw) {
  let s = (raw || "").trim();
  if (!s) return DEFAULT_APP_URL;
  if (!/^https?:\/\//i.test(s)) s = `http://${s}`;
  return s.replace(/\/+$/, "");
}

async function resolveAppUrl(override) {
  if (override) return normalizeUrl(override);
  const { app_url } = await chrome.storage.local.get("app_url");
  return normalizeUrl(app_url || DEFAULT_APP_URL);
}

async function syncCookies(site, appUrlOverride) {
  const domain = SITE_DOMAINS[site];
  if (!domain) return { ok: false, error: `unknown site: ${site}` };
  const appUrl = await resolveAppUrl(appUrlOverride);
  try {
    const cookies = await chrome.cookies.getAll({ domain });
    if (cookies.length === 0) {
      return { ok: false, error: `no cookies found for ${domain} — visit the site and log in first` };
    }
    const payload = cookies.map((c) => ({
      name:   c.name,
      value:  c.value,
      domain: c.domain,
      path:   c.path,
      secure: c.secure,
    }));
    const resp = await fetch(`${appUrl}/api/cookies`, {
      method:  "POST",
      headers: { "Content-Type": "application/json" },
      body:    JSON.stringify({ site, cookies: payload }),
    });
    if (!resp.ok) {
      const text = await resp.text();
      return { ok: false, error: `server ${resp.status}: ${text}` };
    }
    return await resp.json();
  } catch (err) {
    return { ok: false, error: `${err} (server at ${appUrl} unreachable?)` };
  }
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.type !== "sync-cookies") return false;
  syncCookies(msg.site, msg.appUrl)
    .then(sendResponse)
    .catch((err) => sendResponse({ ok: false, error: String(err) }));
  return true;
});

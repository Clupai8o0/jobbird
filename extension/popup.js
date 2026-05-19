const DEFAULT_APP_URL = "http://localhost:8002";
const SITES = ["indeed", "linkedin", "deakin_talent"];

let appUrl = DEFAULT_APP_URL;

function setStatus(site, text, cls = "") {
  const el = document.getElementById(`status-${site}`);
  el.textContent = text;
  el.className = `site-status ${cls}`;
}

function relativeTime(ts) {
  const sec = Math.floor((Date.now() - ts) / 1000);
  if (sec < 90) return "just now";
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ago`;
  return `${Math.floor(min / 60)}h ago`;
}

function normalizeUrl(raw) {
  let s = (raw || "").trim();
  if (!s) return DEFAULT_APP_URL;
  if (!/^https?:\/\//i.test(s)) s = `http://${s}`;
  return s.replace(/\/+$/, "");
}

async function fetchServerStatus() {
  try {
    const r    = await fetch(`${appUrl}/api/cookies/status`, { signal: AbortSignal.timeout(2000) });
    const data = await r.json();
    for (const site of SITES) {
      if (data[site]) setStatus(site, "Synced (server)", "ok");
    }
  } catch (_) {
    // server not running — leave local state in place
  }
}

function syncSite(site) {
  const btn = document.getElementById(`btn-${site}`);
  btn.disabled = true;
  setStatus(site, "Syncing…", "busy");

  chrome.runtime.sendMessage({ type: "sync-cookies", site, appUrl }, (resp) => {
    btn.disabled = false;
    if (chrome.runtime.lastError) {
      setStatus(site, "Extension error", "error");
      return;
    }
    if (resp && resp.ok) {
      const count = resp.count ?? "?";
      setStatus(site, `Synced (${count} cookies)`, "ok");
      chrome.storage.local.set({ [`synced_${site}`]: Date.now() });
    } else {
      const msg = (resp && resp.error) || "Failed";
      setStatus(site, msg, "error");
    }
  });
}

for (const site of SITES) {
  document.getElementById(`btn-${site}`).addEventListener("click", () => syncSite(site));
}

const urlInput = document.getElementById("server-url");
urlInput.value = DEFAULT_APP_URL;
urlInput.addEventListener("change", () => {
  appUrl = normalizeUrl(urlInput.value);
  urlInput.value = appUrl;
  chrome.storage.local.set({ app_url: appUrl });
});

chrome.storage.local.get(["app_url", ...SITES.map((s) => `synced_${s}`)], (data) => {
  appUrl = normalizeUrl(data.app_url || DEFAULT_APP_URL);
  urlInput.value = appUrl;
  for (const site of SITES) {
    const ts = data[`synced_${site}`];
    if (ts) setStatus(site, relativeTime(ts), "ok");
  }
  fetchServerStatus();
});

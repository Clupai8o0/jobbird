// Auto-sync cookies when the user visits a job site.
// Runs once per page load; background.js does the actual cookie read.
const host = window.location.hostname;
let site = null;
if (host.endsWith("indeed.com"))          site = "indeed";
else if (host.endsWith("linkedin.com"))   site = "linkedin";
else if (host === "talent.deakin.edu.au") site = "deakin_talent";

if (site) {
  chrome.runtime.sendMessage({ type: "sync-cookies", site }, (resp) => {
    if (resp && resp.ok) {
      chrome.storage.local.set({ [`synced_${site}`]: Date.now() });
    }
  });
}

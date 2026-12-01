const $ = (id) => document.getElementById(id);

function to12h(hhmm) {
  const [h, m] = (hhmm || "00:00").split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

(async () => {
  const today = await chrome.runtime.sendMessage({ type: "TODAY_FOR_POPUP" }).catch(() => null);
  if (today) {
    const now = Date.now();
    $("slots").innerHTML = today.slots
      .map((s) => {
        let pill;
        if (!today.workDay) pill = `<span class="pill idle">Day off</span>`;
        else if (s.done) pill = `<span class="pill ok">Sent ✓</span>`;
        else if (now >= s.closeAt) pill = `<span class="pill bad">Missed</span>`;
        else if (now < s.openAt) pill = `<span class="pill idle">Locked</span>`;
        else if (s.warned > 0) pill = `<span class="pill bad">${s.warned}/${today.warnCount} warnings</span>`;
        else pill = `<span class="pill warn">Open now</span>`;
        return `<div class="slot"><span><b>${s.name}</b><small>${to12h(s.window[0])} – ${to12h(s.window[1])}</small></span>${pill}</div>`;
      })
      .join("");
  }

  const s = await chrome.runtime.sendMessage({ type: "WA_STATUS_FOR_POPUP" }).catch(() => null);
  const label = { LOGGED_IN: ["Connected", "ok"], NOT_LOGGED_IN: ["Please log in", "bad"], NOT_OPEN: ["Not open", "idle"], LOADING: ["Loading…", "warn"] }[s?.state] || ["Unknown", "idle"];
  $("waState").textContent = label[0];
  $("waState").className = `pill ${label[1]}`;
})();

$("open").addEventListener("click", async () => {
  const { appUrl } = await chrome.storage.sync.get({ appUrl: "http://localhost:3000" });
  chrome.tabs.create({ url: appUrl });
  window.close();
});
$("wa").addEventListener("click", async () => {
  const [tab] = await chrome.tabs.query({ url: "https://web.whatsapp.com/*" });
  if (tab) {
    chrome.tabs.update(tab.id, { active: true });
    chrome.windows.update(tab.windowId, { focused: true });
  } else {
    chrome.tabs.create({ url: "https://web.whatsapp.com/" });
  }
  window.close();
});
$("opts").addEventListener("click", () => chrome.runtime.openOptionsPage());

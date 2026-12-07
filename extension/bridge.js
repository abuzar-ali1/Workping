// Runs on the WorkPing web app pages.
// Relays requests from the web page (window.postMessage) to the extension background, and replies back.
(() => {
  if (window.__workpingBridge) return;
  window.__workpingBridge = true;

  const ALLOWED = new Set(["PING", "STATUS", "SEND_REPORT", "REPORT_DONE", "SCHEDULE_SYNC", "STOP_ALARM"]);

  window.addEventListener("message", (event) => {
    if (event.source !== window) return;
    const data = event.data;
    if (!data || data.source !== "workping-app" || !ALLOWED.has(data.type)) return;

    chrome.runtime.sendMessage(
      { type: data.type, payload: data.payload, appOrigin: window.location.origin },
      (response) => {
        const payload = chrome.runtime.lastError
          ? { ok: false, code: "FAILED", error: "Extension error: " + chrome.runtime.lastError.message }
          : response;
        window.postMessage({ source: "workping-ext", requestId: data.requestId, payload }, window.location.origin);
      }
    );
  });
})();

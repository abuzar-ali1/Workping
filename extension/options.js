const DEFAULTS = { appUrl: "http://localhost:3000", openWindow: true, workDays: [1, 2, 3, 4, 5, 6], sound: true, alarmStyle: "normal", warnCount: 3, warnGapMin: 10 };
const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const BUILT_IN = [/^http:\/\/localhost:3000$/, /^https:\/\/[^/]+\.vercel\.app$/];

const $ = (id) => document.getElementById(id);

function to12h(hhmm) {
  const [h, m] = (hhmm || "00:00").split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

async function load() {
  const c = await chrome.storage.sync.get(DEFAULTS);
  $("appUrl").value = c.appUrl;
  $("sound").checked = c.sound;
  setStyle(c.alarmStyle);
  $("warnCount").value = String(Math.max(3, c.warnCount));
  $("warnGapMin").value = String(c.warnGapMin);
  $("days").innerHTML = DAY_NAMES.map(
    (d, i) => `<label><input type="checkbox" value="${i}" ${c.workDays.includes(i) ? "checked" : ""}/><span>${d}</span></label>`
  ).join("");

  const today = await chrome.runtime.sendMessage({ type: "TODAY_FOR_POPUP" }).catch(() => null);
  if (today) $("times").textContent = today.slots.map((s) => `${s.name} ${to12h(s.time)}`).join(" · ");

  const s = await chrome.runtime.sendMessage({ type: "WA_STATUS_FOR_POPUP" }).catch(() => null);
  const label = {
    LOGGED_IN: ["Logged in", "ok"],
    NOT_LOGGED_IN: ["Not logged in – scan the QR code", "bad"],
    NOT_OPEN: ["Not open (opens automatically when you send)", "idle"],
    LOADING: ["Loading…", "warn"],
  }[s?.state] || ["Unknown", "idle"];
  $("waState").textContent = label[0];
  $("waState").className = `pill ${label[1]}`;
}

// For a custom domain, ask Chrome for access and register the bridge script on it.
async function enableOrigin(origin) {
  if (BUILT_IN.some((r) => r.test(origin))) return true;
  const granted = await chrome.permissions.request({ origins: [origin + "/*"] });
  if (!granted) return false;
  const id = "workping-bridge-custom";
  await chrome.scripting.unregisterContentScripts({ ids: [id] }).catch(() => {});
  await chrome.scripting.registerContentScripts([
    { id, matches: [origin + "/*"], js: ["bridge.js"], runAt: "document_start", persistAcrossSessions: true },
  ]);
  return true;
}

$("save").addEventListener("click", async () => {
  let url;
  try {
    url = new URL($("appUrl").value.trim());
  } catch {
    $("msg").textContent = "Enter a valid web address.";
    return;
  }
  const origin = url.origin;
  if (!(await enableOrigin(origin))) {
    $("msg").textContent = "Permission was not given for that address.";
    return;
  }
  const workDays = [...document.querySelectorAll("#days input:checked")].map((i) => Number(i.value));
  await chrome.storage.sync.set({
    appUrl: origin,
    sound: $("sound").checked,
    alarmStyle: getStyle(),
    warnCount: Number($("warnCount").value),
    warnGapMin: Number($("warnGapMin").value),
    workDays,
  });
  chrome.runtime.sendMessage({ type: "RESCHEDULE" });
  $("msg").textContent = "Saved ✓  Reload your WorkPing tab if it is open.";
  setTimeout(load, 800);
});

const test = (n) => async () => {
  // Save the sound and warning choices first so the test uses them.
  await chrome.storage.sync.set({ sound: $("sound").checked, alarmStyle: getStyle(), warnCount: Number($("warnCount").value) });
  chrome.runtime.sendMessage({ type: "TEST_REMINDER", slot: "START", n: n === "final" ? Number($("warnCount").value) : n });
};
$("test1").addEventListener("click", test(1));
$("test2").addEventListener("click", test(2));
$("test3").addEventListener("click", test("final"));

// Alarm style buttons: Soft / Normal / Loud. Picking one plays a short preview.
function getStyle() {
  return document.querySelector("#styles input:checked")?.value || "normal";
}
function setStyle(v) {
  const el = document.querySelector(`#styles input[value="${v}"]`) || document.querySelector("#styles input[value=\"normal\"]");
  el.checked = true;
}
document.querySelectorAll("#styles input").forEach((el) =>
  el.addEventListener("change", () => chrome.runtime.sendMessage({ type: "PREVIEW_SOUND", style: el.value }))
);

load();

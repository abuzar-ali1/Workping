// Runs inside the employee's own WhatsApp Web tab (web.whatsapp.com).
// It only acts when the WorkPing background asks it to: check login, open a group, type/send a report.
//
// WhatsApp changes its page from time to time. All page lookups are in the SELECTORS list below,
// so if sending stops working after a WhatsApp update, this is the place to fix.

(() => {
  if (window.__workpingWa) return;
  window.__workpingWa = true;

  const SELECTORS = {
    chatList: ["#pane-side", '[aria-label="Chat list"]', '[data-testid="chat-list"]'],
    qrCode: ["canvas[aria-label*='Scan']", "[data-ref] canvas", '[data-testid="qrcode"]', "canvas[aria-label*='QR']"],
    search: [
      'input[aria-label*="Search"]',
      'div[contenteditable="true"][data-tab="3"]',
      '#side div[contenteditable="true"]',
      '[aria-label="Search input textbox"]',
    ],
    compose: [
      '#main footer div[contenteditable="true"]',
      '#main div[contenteditable="true"][data-tab="10"]',
      '#main [aria-label="Type a message"]',
    ],
    sendButton: [
      '#main footer button[aria-label="Send"]',
      '#main footer span[data-icon="send"]',
      '#main footer span[data-icon="wds-ic-send-filled"]',
      '#main button[data-tab="11"]',
    ],
    chatHeader: ["#main header"],
  };

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const norm = (s) => (s || "").replace(/\s+/g, " ").trim().toLowerCase();

  function find(list, root = document) {
    for (const sel of list) {
      const el = root.querySelector(sel);
      if (el) return el;
    }
    return null;
  }

  async function waitFor(fn, timeoutMs, everyMs = 250) {
    const end = Date.now() + timeoutMs;
    while (Date.now() < end) {
      const v = fn();
      if (v) return v;
      await sleep(everyMs);
    }
    return null;
  }

  function loginState() {
    if (find(SELECTORS.chatList)) return "LOGGED_IN";
    if (find(SELECTORS.qrCode)) return "NOT_LOGGED_IN";
    const text = document.body ? document.body.innerText : "";
    if (/log ?in(to)? (to )?whatsapp|scan (the )?qr|link with phone number|steps to log in/i.test(text)) return "NOT_LOGGED_IN";
    return "LOADING";
  }

  function realClick(el) {
    const opts = { bubbles: true, cancelable: true, view: window };
    el.dispatchEvent(new MouseEvent("mousedown", opts));
    el.dispatchEvent(new MouseEvent("mouseup", opts));
    el.dispatchEvent(new MouseEvent("click", opts));
  }

  function setInputText(el, text) {
    el.focus();
    if (el.tagName === "INPUT" || el.tagName === "TEXTAREA") {
      const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set;
      setter.call(el, text);
      el.dispatchEvent(new Event("input", { bubbles: true }));
    } else {
      document.execCommand("selectAll", false);
      document.execCommand("delete", false);
      if (text) document.execCommand("insertText", false, text);
    }
  }

  function findGroupTitle(name, root = document) {
    const target = norm(name);
    const spans = root.querySelectorAll("#side span[title], #pane-side span[title], span[title]");
    for (const s of spans) {
      if (norm(s.getAttribute("title")) === target && !s.closest("#main")) return s;
    }
    return null;
  }

  function openChatIsGroup(name) {
    const header = find(SELECTORS.chatHeader);
    if (!header) return false;
    const target = norm(name);
    const titled = [...header.querySelectorAll("span[title], span[dir='auto']")];
    return titled.some((s) => norm(s.getAttribute("title") || s.textContent) === target);
  }

  function clickChatRow(span) {
    const row = span.closest('[role="listitem"], [role="row"], [role="gridcell"], [tabindex="-1"]') || span;
    realClick(row);
  }

  async function openGroup(name) {
    if (openChatIsGroup(name)) return true;

    // 1) Group already visible in the chat list.
    let title = findGroupTitle(name);
    if (title) {
      clickChatRow(title);
      if (await waitFor(() => openChatIsGroup(name), 6000)) return true;
    }

    // 2) Use the search box.
    const search = find(SELECTORS.search);
    if (!search) return false;
    setInputText(search, name);
    title = await waitFor(() => findGroupTitle(name), 8000);
    if (!title) {
      setInputText(search, "");
      return false;
    }
    clickChatRow(title);
    const ok = await waitFor(() => openChatIsGroup(name), 8000);
    setInputText(search, "");
    return !!ok;
  }

  async function typeMessage(text) {
    const box = await waitFor(() => find(SELECTORS.compose), 8000);
    if (!box) return null;
    box.focus();
    document.execCommand("selectAll", false);
    document.execCommand("delete", false);

    // Paste keeps line breaks intact in WhatsApp's editor.
    const dt = new DataTransfer();
    dt.setData("text/plain", text);
    box.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
    await sleep(600);

    const firstLine = norm(text.split("\n")[0]).slice(0, 15);
    if (!norm(box.innerText).includes(firstLine)) {
      // Fallback: type it in.
      document.execCommand("insertText", false, text);
      await sleep(600);
    }
    return norm(box.innerText).includes(firstLine) ? box : null;
  }

  async function pressSend(box) {
    const btn = find(SELECTORS.sendButton);
    if (btn) {
      realClick(btn.closest("button") || btn);
    } else {
      box.focus();
      box.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true, cancelable: true }));
    }
    // Sent when the message box empties.
    return !!(await waitFor(() => {
      const b = find(SELECTORS.compose);
      return b && norm(b.innerText) === "";
    }, 6000));
  }

  async function sendReport({ groupName, message, autoSend }) {
    // Wait for WhatsApp Web to finish loading (up to 45s on slow connections).
    const state = await waitFor(() => {
      const s = loginState();
      return s === "LOADING" ? null : s;
    }, 45000, 500);

    if (!state) return { ok: false, code: "TIMEOUT", error: "WhatsApp Web did not finish loading. Check your internet and try again." };
    if (state === "NOT_LOGGED_IN") return { ok: false, code: "NOT_LOGGED_IN", error: "Please log in to your WhatsApp Web." };

    if (!(await openGroup(groupName))) {
      return { ok: false, code: "GROUP_NOT_FOUND", error: `Group "${groupName}" was not found in your WhatsApp.` };
    }

    const box = await typeMessage(message);
    if (!box) return { ok: false, code: "FAILED", error: "Could not type into WhatsApp. Copy the text and paste it yourself." };

    if (!autoSend) return { ok: true, mode: "TYPED" };

    if (!(await pressSend(box))) {
      return { ok: false, code: "FAILED", error: "The report was typed but WhatsApp didn't confirm sending. Check the WhatsApp tab and press Enter." };
    }
    return { ok: true, mode: "SENT" };
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.type === "WA_PING") {
      sendResponse({ ok: true });
      return false;
    }
    if (msg?.type === "WA_STATUS") {
      sendResponse({ state: loginState() });
      return false;
    }
    if (msg?.type === "WA_SEND") {
      sendReport(msg.payload)
        .then(sendResponse)
        .catch((e) => sendResponse({ ok: false, code: "FAILED", error: String(e?.message || e) }));
      return true; // async response
    }
    return false;
  });
})();

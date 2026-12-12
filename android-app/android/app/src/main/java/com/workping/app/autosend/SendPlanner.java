package com.workping.app.autosend;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * The auto-send helper's brain: looks at the WhatsApp screen and decides the ONE next step
 * (search for the group, tap it, press Send…). It never guesses: if the screen isn't what it
 * expects (wrong chat, different text in the box, group not found) it stops and the person
 * finishes by hand. Kept free of Android code so it can be tested on a computer
 * (app/src/test/.../SendPlannerTest.java).
 *
 * WhatsApp is opened with Android's "share text" screen ("Send to…"), then:
 *   1. tap the search button, 2. type the group name, 3. tap the group,
 *   4. tap the green Send arrow, 5. if the chat opens with the text still in the box, tap Send there,
 *   6. done once the box is empty (the message left).
 */
public final class SendPlanner {

    public enum Kind { WAIT, CLICK, SET_TEXT, SENT, FAILED }

    public static final class Step {
        public final Kind kind;
        public final WaNode node;
        public final String text; // text to type, or the reason for FAILED
        Step(Kind kind, WaNode node, String text) {
            this.kind = kind;
            this.node = node;
            this.text = text;
        }
        @Override public String toString() {
            return kind + (text != null ? "(" + text + ")" : "");
        }
    }

    // Reasons shown to the website when the helper stops.
    public static final String WRONG_CHAT = "wrong-chat";
    public static final String OTHER_TEXT = "other-text-in-box";
    public static final String GROUP_NOT_FOUND = "group-not-found";
    public static final String NOT_SENT = "not-sent";
    public static final String TIMEOUT = "timeout";
    /** Send was pressed, but the helper couldn't see the report leave (it very likely went). */
    public static final String UNCONFIRMED = "unconfirmed";

    private final SendConfig cfg;
    private final String group;
    private final String message;
    private final long startedAt;

    private boolean searchOpened, searchTyped, rowClicked, pickerSendClicked, chatSendClicked;
    /** What the helper did, in order (sent back to the website when it fails, to find the problem). */
    public final List<String> trace = new ArrayList<>();
    private long typedAt, sendClickedAt, rowClickedAt;
    private boolean rowRetried, sendRetried;

    public SendPlanner(SendConfig cfg, String group, String message, long now) {
        this.cfg = cfg;
        this.group = group;
        this.message = message;
        this.startedAt = now;
    }

    /** True once Send was pressed (so leaving WhatsApp now means the message went). */
    public boolean pressedSend() {
        return pickerSendClicked || chatSendClicked;
    }

    public Step next(WaNode root, long now) {
        if (now - startedAt > cfg.timeoutMs) return failed(pressedSend() ? UNCONFIRMED : TIMEOUT);
        if (root == null) return waitStep();

        WaNode entry = findById(root, cfg.entryIds, true);
        if (entry != null) return inChat(root, entry, now);
        return inPicker(root, now);
    }

    // ---- A chat is open ----
    private Step inChat(WaNode root, WaNode entry, long now) {
        WaNode title = findById(root, cfg.titleIds, false);
        if (title == null) title = findName(root); // WhatsApp renamed the title: the group's name anywhere on screen
        if (title == null) return waitStep(); // still opening
        if (!sameName(title.text(), group)) return failed(WRONG_CHAT);

        String inBox = entry.text();
        boolean ours = sameText(inBox, message);
        // Send was pressed and the box no longer holds our report: it left (the box may show "Message").
        if (pressedSend() && !ours) return sent();
        if (chatSendClicked) {
            if (now - sendClickedAt > 1500 && !sendRetried) {
                // Still in the box: the press didn't take. Press once more.
                WaNode again = findSend(root);
                if (again != null) {
                    sendRetried = true;
                    sendClickedAt = now;
                    trace.add("Send didn't take, pressing again");
                    return click(again);
                }
            }
            return now - sendClickedAt > cfg.confirmWaitMs ? failed(NOT_SENT) : waitStep();
        }
        if (looksEmpty(inBox)) {
            // WhatsApp sent it by itself when the group was picked: the report shows in the chat.
            if (rowClicked && reportOnScreen(root)) return sent();
            return now - startedAt > cfg.confirmWaitMs * 2 ? failed(NOT_SENT) : waitStep();
        }
        // Only press Send if the box holds OUR report (never someone's half-written message).
        if (!sameText(inBox, message)) return failed(OTHER_TEXT);
        WaNode send = findSend(root);
        if (send == null) return waitStep();
        chatSendClicked = true;
        sendClickedAt = now;
        return click(send);
    }

    // ---- The "Send to…" list ----
    private Step inPicker(WaNode root, long now) {
        if (pickerSendClicked) {
            WaNode send = findSend(root);
            // The list with its Send arrow is gone: WhatsApp took the report (it goes on to the chat or back).
            if (send == null) return sent();
            if (now - sendClickedAt > 1500 && !sendRetried) {
                sendRetried = true;
                sendClickedAt = now;
                trace.add("Send didn't take, pressing again");
                return click(send);
            }
            return now - sendClickedAt > cfg.confirmWaitMs ? failed(NOT_SENT) : waitStep();
        }
        if (rowClicked) {
            WaNode send = findSend(root);
            if (send == null) {
                // The tap on the group didn't take (no Send arrow and no "selected" name): tap it once more.
                if (!rowRetried && now - rowClickedAt > 2500 && countNames(root) < 2) {
                    WaNode row = findRow(root);
                    if (row != null) {
                        rowRetried = true;
                        rowClickedAt = now;
                        trace.add("group tap didn't take, tapping again");
                        return click(clickableAround(row));
                    }
                }
                return waitStep();
            }
            pickerSendClicked = true;
            sendClickedAt = now;
            return click(send);
        }

        // The person already tapped the group themselves (its name shows twice: in the list and as "selected",
        // and the Send arrow is up): press Send instead of tapping the group again (that would un-select it).
        if (countNames(root) >= 2) {
            WaNode send = findSend(root);
            if (send != null) {
                trace.add("group already picked");
                rowClicked = true;
                pickerSendClicked = true;
                sendClickedAt = now;
                return click(send);
            }
        }

        WaNode row = findRow(root);
        if (row != null) {
            rowClicked = true;
            rowClickedAt = now;
            return click(clickableAround(row));
        }

        WaNode field = findSearchField(root);
        if (field != null) {
            if (!searchTyped || !sameName(field.text(), group)) {
                if (searchTyped && now - typedAt > cfg.searchWaitMs) return failed(GROUP_NOT_FOUND);
                if (!searchTyped) typedAt = now;
                searchTyped = true;
                trace.add("type group name in " + label(field));
                return new Step(Kind.SET_TEXT, field, group);
            }
            return now - typedAt > cfg.searchWaitMs ? failed(GROUP_NOT_FOUND) : waitStep();
        }

        if (!searchOpened) {
            WaNode button = findSearchButton(root);
            if (button != null) {
                searchOpened = true;
                return click(clickableAround(button));
            }
        }
        return waitStep();
    }

    // ---- Finding things ----

    private WaNode findRow(WaNode root) {
        // First the list's chat names, then any (non-typing) text that is exactly the group name.
        for (WaNode n : all(root)) {
            if (n.visible() && !n.editable() && idIn(n.id(), cfg.rowNameIds) && sameName(n.text(), group)) return n;
        }
        for (WaNode n : all(root)) {
            if (n.visible() && !n.editable() && !idIn(n.id(), cfg.titleIds) && sameName(n.text(), group)) return n;
        }
        return null;
    }

    private WaNode findSearchField(WaNode root) {
        WaNode byId = findById(root, cfg.searchFieldIds, true);
        if (byId != null) return byId;
        for (WaNode n : all(root)) {
            if (n.visible() && n.editable() && !idIn(n.id(), cfg.entryIds)) return n;
        }
        return null;
    }

    private WaNode findSearchButton(WaNode root) {
        WaNode byId = findById(root, cfg.searchButtonIds, true);
        if (byId != null) return byId;
        for (WaNode n : all(root)) {
            if (n.visible() && matchesAny(n.desc(), cfg.searchButtonDescs)) return n;
        }
        // Newer WhatsApp: a search bar reading "Search…" / "Search name or number".
        for (WaNode n : all(root)) {
            if (!n.visible() || n.editable()) continue;
            for (String d : cfg.searchButtonDescs) {
                String want = norm(d);
                if (want.isEmpty()) continue;
                if (norm(n.desc()).startsWith(want) || norm(n.text()).startsWith(want)) return n;
            }
        }
        return null;
    }

    /** Any visible (non-typing) text that is exactly the group's name. */
    private WaNode findName(WaNode root) {
        for (WaNode n : all(root)) {
            if (n.visible() && !n.editable() && (sameName(n.text(), group) || sameName(n.desc(), group))) return n;
        }
        return null;
    }

    /** The report shows as a message in the chat (not in the typing box). */
    private boolean reportOnScreen(WaNode root) {
        for (WaNode n : all(root)) {
            if (n.visible() && !n.editable() && sameText(n.text(), message)) return true;
        }
        return false;
    }

    /** The typing box is empty, or only shows its grey hint ("Message", "Type a message"). */
    static boolean looksEmpty(String inBox) {
        String t = norm(inBox);
        return t.isEmpty() || t.equals("message") || t.equals("type a message");
    }

    /** How many visible (non-typing) items show exactly the group's name. */
    private int countNames(WaNode root) {
        int c = 0;
        for (WaNode n : all(root)) {
            if (n.visible() && !n.editable() && sameName(n.text(), group)) c++;
        }
        return c;
    }

    private WaNode findSend(WaNode root) {
        WaNode byId = findById(root, cfg.sendIds, true);
        if (byId != null) return byId;
        for (WaNode n : all(root)) {
            if (n.visible() && n.clickable() && matchesAny(n.desc(), cfg.sendDescs)) return n;
        }
        for (WaNode n : all(root)) {
            if (n.visible() && !n.editable() && (matchesAny(n.desc(), cfg.sendDescs) || matchesAny(n.text(), cfg.sendDescs))) return clickableAround(n);
        }
        return null;
    }

    private static WaNode findById(WaNode root, List<String> ids, boolean mustBeVisible) {
        for (String id : ids) {
            for (WaNode n : all(root)) {
                if (sameId(n.id(), id) && (!mustBeVisible || n.visible())) return n;
            }
        }
        return null;
    }

    /**
     * Same screen-item id, whichever WhatsApp it is: "com.whatsapp:id/entry" also matches
     * "com.whatsapp.w4b:id/entry" (WhatsApp Business uses its own prefix).
     */
    static boolean sameId(String actual, String wanted) {
        if (actual == null || actual.isEmpty() || wanted == null) return false;
        if (actual.equals(wanted)) return true;
        int a = actual.indexOf(":id/"), w = wanted.indexOf(":id/");
        return a >= 0 && w >= 0 && actual.substring(a).equals(wanted.substring(w));
    }

    private static boolean idIn(String actual, List<String> ids) {
        for (String id : ids) if (sameId(actual, id)) return true;
        return false;
    }

    private static WaNode clickableAround(WaNode n) {
        for (WaNode p = n; p != null; p = p.parent()) {
            if (p.clickable()) return p;
        }
        return n;
    }

    static List<WaNode> all(WaNode root) {
        List<WaNode> out = new ArrayList<>();
        collect(root, out, 0);
        return out;
    }

    private static void collect(WaNode n, List<WaNode> out, int depth) {
        if (n == null || depth > 60 || out.size() > 3000) return;
        out.add(n);
        for (WaNode c : n.children()) collect(c, out, depth + 1);
    }

    // ---- Comparing text ----

    static String norm(String s) {
        if (s == null) return "";
        return s.replace(' ', ' ').replaceAll("[\\u200B-\\u200F\\u202A-\\u202E\\u2066-\\u2069]", "")
            .trim().replaceAll("\\s+", " ").toLowerCase(Locale.ROOT);
    }

    /** Same chat name, ignoring capitals and extra spaces. "Sales" is NOT "Sales team". */
    static boolean sameName(String a, String b) {
        String x = norm(a);
        return !x.isEmpty() && x.equals(norm(b));
    }

    /** The box holds our report (WhatsApp may trim the end, so the start must match). */
    static boolean sameText(String inBox, String message) {
        String a = norm(inBox), b = norm(message);
        if (a.isEmpty() || b.isEmpty()) return false;
        int n = Math.min(40, Math.min(a.length(), b.length()));
        return a.substring(0, n).equals(b.substring(0, n));
    }

    private static boolean matchesAny(String s, List<String> options) {
        for (String o : options) if (sameName(s, o)) return true;
        return false;
    }

    private static Step waitStep() { return new Step(Kind.WAIT, null, null); }
    private Step click(WaNode n) { trace.add("tap " + label(n)); return new Step(Kind.CLICK, n, null); }
    private Step sent() { trace.add("sent"); return new Step(Kind.SENT, null, null); }
    private Step failed(String why) { trace.add("stop: " + why); return new Step(Kind.FAILED, null, why); }

    /** Short description of a screen item: its id, label or first words. */
    public static String label(WaNode n) {
        if (n == null) return "-";
        String id = n.id().replace("com.whatsapp.w4b:id/", "").replace("com.whatsapp:id/", "");
        String t = n.desc().isEmpty() ? n.text() : n.desc();
        if (t.length() > 30) t = t.substring(0, 30) + "…";
        return (id.isEmpty() ? "" : id) + (t.isEmpty() ? "" : "\"" + t.replace('\n', ' ') + "\"")
            + (n.clickable() ? " [tap]" : "") + (n.editable() ? " [box]" : "");
    }

    /** The screen in a few lines (visible items with an id, label or text), for finding problems. */
    public static String describe(WaNode root, int max) {
        StringBuilder b = new StringBuilder();
        int count = 0;
        for (WaNode n : all(root)) {
            if (!n.visible()) continue;
            if (n.id().isEmpty() && n.desc().isEmpty() && n.text().isEmpty()) continue;
            b.append(label(n)).append('\n');
            if (++count >= max) { b.append("…\n"); break; }
        }
        return b.toString();
    }
}

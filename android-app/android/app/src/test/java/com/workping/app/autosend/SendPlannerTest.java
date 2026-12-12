package com.workping.app.autosend;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertSame;
import static org.junit.Assert.assertTrue;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import org.json.JSONObject;
import org.junit.Test;

/**
 * Plays out WhatsApp screens (made up here, shaped like the real ones) and checks what the
 * auto-send helper does on each. Runs on GitHub with every Android build (gradlew testReleaseUnitTest).
 */
public class SendPlannerTest {

    static final String GROUP = "Team Reports";
    static final String MSG = "*Morning report* – Tue 8 Dec\n\n• Finished the client deck\n• Call with supplier at 3";

    // ---------- fake screens ----------

    static final class N implements WaNode {
        String id = "", text = "", desc = "";
        boolean clickable, editable, visible = true;
        final List<N> kids = new ArrayList<>();
        N parent;

        N kids(N... ns) {
            for (N n : ns) { n.parent = this; kids.add(n); }
            return this;
        }
        public String id() { return id; }
        public String text() { return text; }
        public String desc() { return desc; }
        public boolean clickable() { return clickable; }
        public boolean editable() { return editable; }
        public boolean visible() { return visible; }
        public List<? extends WaNode> children() { return kids; }
        public WaNode parent() { return parent; }
    }

    static N node(String id) { N n = new N(); n.id = id; return n; }
    static N text(String id, String t) { N n = node(id); n.text = t; return n; }
    static N button(String id, String desc) { N n = node(id); n.desc = desc; n.clickable = true; return n; }
    static N field(String id, String t) { N n = text(id, t); n.editable = true; n.clickable = true; return n; }
    static N row(String name) {
        N r = node("com.whatsapp:id/contactpicker_row");
        r.clickable = true;
        return r.kids(text("com.whatsapp:id/contactpicker_row_name", name));
    }

    /** "Send to…" list before searching. */
    static N picker(N... rows) {
        return node("").kids(button("com.whatsapp:id/menuitem_search", "Search"), node("android:id/list").kids(rows));
    }
    /** "Send to…" list with the search box open. */
    static N pickerSearching(String typed, N... rows) {
        return node("").kids(field("com.whatsapp:id/search_src_text", typed), node("android:id/list").kids(rows));
    }
    /** "Send to…" list after picking a chat: the green Send arrow shows. */
    static N pickerPicked(N... rows) {
        return node("").kids(node("android:id/list").kids(rows), button("com.whatsapp:id/send", "Send"));
    }
    static N chat(String title, String inBox) {
        return node("").kids(
            text("com.whatsapp:id/conversation_contact_name", title),
            field("com.whatsapp:id/entry", inBox),
            button("com.whatsapp:id/send", "Send"));
    }

    static SendPlanner planner() {
        return new SendPlanner(new SendConfig(), GROUP, MSG, 0);
    }

    static N clicked(SendPlanner.Step s) {
        assertEquals(SendPlanner.Kind.CLICK, s.kind);
        return (N) s.node;
    }

    // ---------- the normal way ----------

    @Test
    public void searchesPicksGroupAndSends_whenChatOpensWithText() {
        SendPlanner p = planner();
        N search = picker(row("Ali"), row("Family")).kids.get(0);
        N screen1 = picker(row("Ali"), row("Family"));
        assertEquals("com.whatsapp:id/menuitem_search", clicked(p.next(screen1, 1000)).id);

        N screen2 = pickerSearching("");
        SendPlanner.Step type = p.next(screen2, 1500);
        assertEquals(SendPlanner.Kind.SET_TEXT, type.kind);
        assertEquals(GROUP, type.text);

        N teamRow = row(GROUP);
        N screen3 = pickerSearching(GROUP, row("Team Reports Old"), teamRow);
        assertSame(teamRow, clicked(p.next(screen3, 2000))); // the row itself (the clickable item), not "Team Reports Old"

        assertEquals("com.whatsapp:id/send", clicked(p.next(pickerPicked(row(GROUP)), 2500)).id);
        assertFalse(p.next(pickerPicked(row(GROUP)), 2600).kind == SendPlanner.Kind.CLICK); // never presses Send twice

        N chat = chat(GROUP, MSG);
        assertEquals("com.whatsapp:id/send", clicked(p.next(chat, 3000)).id);
        assertEquals(SendPlanner.Kind.WAIT, p.next(chat(GROUP, MSG), 3200).kind); // pressed once, waiting
        assertEquals(SendPlanner.Kind.SENT, p.next(chat(GROUP, ""), 3500).kind);
        assertTrue(p.pressedSend());
        assertNotNull(search);
    }

    @Test
    public void sentStraightFromList_chatOpensEmpty() {
        SendPlanner p = planner();
        clicked(p.next(picker(row(GROUP)), 1000)); // group already visible: tap it, no search needed
        clicked(p.next(pickerPicked(row(GROUP)), 1500));
        assertEquals(SendPlanner.Kind.SENT, p.next(chat(GROUP, ""), 2000).kind);
    }

    @Test
    public void tappingGroupOpensChatDirectly() {
        SendPlanner p = planner();
        clicked(p.next(picker(row(GROUP)), 1000));
        assertEquals("com.whatsapp:id/send", clicked(p.next(chat(GROUP, MSG), 1500)).id);
        assertEquals(SendPlanner.Kind.SENT, p.next(chat(GROUP, ""), 2000).kind);
    }

    @Test
    public void matchesNameIgnoringCapitalsAndSpaces() {
        SendPlanner p = planner();
        N r = row("  team   REPORTS ");
        assertSame(r, clicked(p.next(picker(r), 1000)));
        assertTrue(SendPlanner.sameName("Team Reports", GROUP));
        assertFalse(SendPlanner.sameName("Team Reports 2", GROUP));
        assertFalse(SendPlanner.sameName("", GROUP));
    }

    @Test
    public void findsSearchByLabelAndSendByLabel_whenIdsChange() {
        SendPlanner p = planner();
        N screen = node("").kids(button("com.whatsapp:id/new_search_id", "Search"));
        assertEquals("com.whatsapp:id/new_search_id", clicked(p.next(screen, 1000)).id);
        N typed = node("").kids(field("com.whatsapp:id/new_box", ""));
        assertEquals(SendPlanner.Kind.SET_TEXT, p.next(typed, 1200).kind);
        N plainRow = node("x");
        plainRow.clickable = true;
        plainRow.kids(text("com.whatsapp:id/some_new_name_id", GROUP));
        assertSame(plainRow, clicked(p.next(node("").kids(field("com.whatsapp:id/new_box", GROUP), plainRow), 1500)));
        N arrow = button("com.whatsapp:id/new_send", "Send");
        assertSame(arrow, clicked(p.next(node("").kids(arrow), 2000)));
    }

    // ---------- safety: stops instead of sending to the wrong place ----------

    @Test
    public void wrongChat_neverPressesSend() {
        SendPlanner p = planner();
        SendPlanner.Step s = p.next(chat("Family", MSG), 1000);
        assertEquals(SendPlanner.Kind.FAILED, s.kind);
        assertEquals(SendPlanner.WRONG_CHAT, s.text);
    }

    @Test
    public void someoneElsesTextInBox_neverPressesSend() {
        SendPlanner p = planner();
        clicked(p.next(picker(row(GROUP)), 1000));
        SendPlanner.Step s = p.next(chat(GROUP, "half written personal message"), 1500);
        assertEquals(SendPlanner.Kind.FAILED, s.kind);
        assertEquals(SendPlanner.OTHER_TEXT, s.text);
    }

    @Test
    public void groupNotFound_givesUp() {
        SendPlanner p = planner();
        clicked(p.next(picker(row("Ali")), 1000));
        assertEquals(SendPlanner.Kind.SET_TEXT, p.next(pickerSearching(""), 1200).kind);
        assertEquals(SendPlanner.Kind.WAIT, p.next(pickerSearching(GROUP), 2000).kind);
        SendPlanner.Step s = p.next(pickerSearching(GROUP), 1200 + new SendConfig().searchWaitMs + 1);
        assertEquals(SendPlanner.Kind.FAILED, s.kind);
        assertEquals(SendPlanner.GROUP_NOT_FOUND, s.text);
    }

    @Test
    public void doesNotTapTheSearchBoxText() {
        SendPlanner p = planner();
        // The typed name in the search box must not count as the group's row.
        p.next(picker(), 1000);
        p.next(pickerSearching(""), 1100);
        assertEquals(SendPlanner.Kind.WAIT, p.next(pickerSearching(GROUP), 1300).kind);
    }

    @Test
    public void sendPressedButMessageStaysInBox_reportsNotSent() {
        SendPlanner p = planner();
        clicked(p.next(chat(GROUP, MSG), 1000));
        clicked(p.next(chat(GROUP, MSG), 2600)); // still in the box: presses Send once more
        SendPlanner.Step s = p.next(chat(GROUP, MSG), 2600 + new SendConfig().confirmWaitMs + 1);
        assertEquals(SendPlanner.Kind.FAILED, s.kind);
        assertEquals(SendPlanner.NOT_SENT, s.text);
    }

    @Test
    public void timesOut() {
        SendPlanner p = planner();
        SendPlanner.Step s = p.next(null, new SendConfig().timeoutMs + 1);
        assertEquals(SendPlanner.Kind.FAILED, s.kind);
        assertEquals(SendPlanner.TIMEOUT, s.text);
    }

    @Test
    public void ignoresHiddenItems() {
        SendPlanner p = planner();
        N hidden = row(GROUP);
        hidden.visible = false;
        hidden.kids.get(0).visible = false;
        assertEquals("com.whatsapp:id/menuitem_search", clicked(p.next(picker(hidden), 1000)).id);
    }

    @Test
    public void textCompareUsesTheStart() {
        assertTrue(SendPlanner.sameText(MSG + " ", MSG));
        assertTrue(SendPlanner.sameText(MSG.replace("\n", " "), MSG));
        assertFalse(SendPlanner.sameText("Hello", MSG));
        assertFalse(SendPlanner.sameText("", MSG));
    }

    // ---------- settings from the website ----------

    @Test
    public void readsWebsiteSettings_andKeepsDefaultsForBadValues() throws Exception {
        JSONObject o = new JSONObject()
            .put("sendIds", new org.json.JSONArray(Arrays.asList("com.whatsapp:id/new_send")))
            .put("entryIds", new org.json.JSONArray())
            .put("timeoutMs", 30000)
            .put("searchWaitMs", 5);
        SendConfig c = SendConfig.fromJson(o);
        assertEquals(Arrays.asList("com.whatsapp:id/new_send"), c.sendIds);
        assertEquals(new SendConfig().entryIds, c.entryIds); // empty list → built-in value
        assertEquals(30000, c.timeoutMs);
        assertEquals(new SendConfig().searchWaitMs, c.searchWaitMs); // too small → built-in value
        assertEquals(new SendConfig().packages, SendConfig.fromJson(null).packages);
    }

    // ---------- finding problems ----------

    @Test
    public void sendFoundByLabelOnNonClickableIcon_tapsItsButton() {
        SendPlanner p = planner();
        clicked(p.next(picker(row(GROUP)), 1000));
        N wrapper = node("com.whatsapp:id/new_fab_wrapper");
        wrapper.clickable = true;
        N icon = node("");
        icon.desc = "Send";
        wrapper.kids(icon);
        assertSame(wrapper, clicked(p.next(node("").kids(wrapper), 1500)));
    }

    @Test
    public void keepsATraceAndDescribesTheScreen() {
        SendPlanner p = planner();
        p.next(picker(row("Ali")), 1000);
        p.next(pickerSearching(""), 1200);
        p.next(pickerSearching(GROUP), 1200 + new SendConfig().searchWaitMs + 1);
        assertEquals(3, p.trace.size());
        assertTrue(p.trace.get(0).startsWith("tap menuitem_search"));
        assertTrue(p.trace.get(1).startsWith("type group name in search_src_text"));
        assertEquals("stop: " + SendPlanner.GROUP_NOT_FOUND, p.trace.get(2));
        String screen = SendPlanner.describe(chat(GROUP, MSG), 10);
        assertTrue(screen.contains("conversation_contact_name\"Team Reports\""));
        assertTrue(screen.contains("entry\"*Morning report*"));
        assertTrue(screen.contains("[box]"));
    }

    // ---------- fixes after the first real-phone test ----------

    @Test
    public void whatsAppBusinessIds_matchTooAndSends() {
        SendPlanner p = planner();
        N r = node("com.whatsapp.w4b:id/contactpicker_row");
        r.clickable = true;
        r.kids(text("com.whatsapp.w4b:id/contactpicker_row_name", GROUP));
        assertSame(r, clicked(p.next(node("").kids(r), 1000)));
        N picked = node("").kids(button("com.whatsapp.w4b:id/send", "Send"));
        assertEquals("com.whatsapp.w4b:id/send", clicked(p.next(picked, 1500)).id);
        N chat = node("").kids(
            text("com.whatsapp.w4b:id/conversation_contact_name", GROUP),
            field("com.whatsapp.w4b:id/entry", MSG),
            button("com.whatsapp.w4b:id/send", "Send"));
        assertEquals("com.whatsapp.w4b:id/send", clicked(p.next(chat, 2000)).id);
        N empty = node("").kids(
            text("com.whatsapp.w4b:id/conversation_contact_name", GROUP),
            field("com.whatsapp.w4b:id/entry", ""));
        assertEquals(SendPlanner.Kind.SENT, p.next(empty, 2500).kind);
    }

    @Test
    public void personAlreadyPickedTheGroup_pressesSendInsteadOfUnselecting() {
        SendPlanner p = planner();
        // The list row plus the "selected" chip at the bottom, and the Send arrow.
        N screen = node("").kids(node("android:id/list").kids(row(GROUP), row("Ali")), text("", GROUP), button("com.whatsapp:id/send", "Send"));
        assertEquals("com.whatsapp:id/send", clicked(p.next(screen, 1000)).id);
        assertTrue(p.pressedSend());
    }

    @Test
    public void chatTitleRenamed_groupNameOnScreenStillCounts() {
        SendPlanner p = planner();
        N chat = node("").kids(text("com.whatsapp:id/new_title_id", GROUP), field("com.whatsapp:id/entry", MSG), button("com.whatsapp:id/send", "Send"));
        assertEquals("com.whatsapp:id/send", clicked(p.next(chat, 1000)).id);
        N other = node("").kids(text("com.whatsapp:id/new_title_id", "Ali"), field("com.whatsapp:id/entry", MSG), button("com.whatsapp:id/send", "Send"));
        assertEquals(SendPlanner.Kind.WAIT, planner().next(other, 1000).kind); // unknown chat: never presses Send
    }

    @Test
    public void newSearchBar_isFoundByItsText() {
        SendPlanner p = planner();
        N bar = text("com.whatsapp:id/some_new_bar", "Search name or number");
        N barParent = node("");
        barParent.clickable = true;
        barParent.kids(bar);
        N screen = node("").kids(barParent, node("android:id/list").kids(row("Ali")));
        assertSame(barParent, clicked(p.next(screen, 1000)));
    }

    @Test
    public void groupTapDidNotTake_tapsOnceMore() {
        SendPlanner p = planner();
        clicked(p.next(picker(row(GROUP)), 1000));
        assertEquals(SendPlanner.Kind.WAIT, p.next(picker(row(GROUP)), 2000).kind);
        clicked(p.next(picker(row(GROUP)), 4000)); // nothing changed for 2.5 s: tap again, once
        assertEquals(SendPlanner.Kind.WAIT, p.next(picker(row(GROUP)), 8000).kind);
    }

    @Test
    public void ids_matchAcrossWhatsAppVersions() {
        assertTrue(SendPlanner.sameId("com.whatsapp.w4b:id/entry", "com.whatsapp:id/entry"));
        assertFalse(SendPlanner.sameId("com.whatsapp:id/entry2", "com.whatsapp:id/entry"));
        assertFalse(SendPlanner.sameId("", "com.whatsapp:id/entry"));
    }

    // ---------- knowing for sure that it was sent ----------

    @Test
    public void boxShowsHintAfterSend_countsAsSent() {
        SendPlanner p = planner();
        clicked(p.next(chat(GROUP, MSG), 1000));
        assertEquals(SendPlanner.Kind.SENT, p.next(chat(GROUP, "Message"), 1400).kind);
    }

    @Test
    public void listClosesAfterSend_countsAsSent() {
        SendPlanner p = planner();
        clicked(p.next(picker(row(GROUP)), 1000));
        clicked(p.next(pickerPicked(row(GROUP)), 1500));
        // Some other WhatsApp screen (chat list), no Send arrow: the report went.
        assertEquals(SendPlanner.Kind.SENT, p.next(node("").kids(text("com.whatsapp:id/conversations_row_contact_name", GROUP)), 2000).kind);
    }

    @Test
    public void listSendDidNotTake_pressesOnceMoreThenStops() {
        SendPlanner p = planner();
        clicked(p.next(picker(row(GROUP)), 1000));
        clicked(p.next(pickerPicked(row(GROUP)), 1500));
        assertEquals(SendPlanner.Kind.WAIT, p.next(pickerPicked(row(GROUP)), 2000).kind);
        clicked(p.next(pickerPicked(row(GROUP)), 3100));
        SendPlanner.Step s = p.next(pickerPicked(row(GROUP)), 3100 + new SendConfig().confirmWaitMs + 1);
        assertEquals(SendPlanner.NOT_SENT, s.text);
    }

    @Test
    public void timeLimitAfterSendPressed_saysUnconfirmedNotFailed() {
        SendPlanner p = planner();
        clicked(p.next(chat(GROUP, MSG), 1000));
        SendPlanner.Step s = p.next(null, new SendConfig().timeoutMs + 1);
        assertEquals(SendPlanner.UNCONFIRMED, s.text);
    }

    @Test
    public void whatsAppSentOnGroupTap_reportInChatCountsAsSent() {
        SendPlanner p = planner();
        clicked(p.next(picker(row(GROUP)), 1000));
        N chat = node("").kids(
            text("com.whatsapp:id/conversation_contact_name", GROUP),
            text("com.whatsapp:id/message_text", MSG),
            field("com.whatsapp:id/entry", ""));
        assertEquals(SendPlanner.Kind.SENT, p.next(chat, 1800).kind);
    }

    @Test
    public void hintTextAlone_isEmpty() {
        assertTrue(SendPlanner.looksEmpty("Message"));
        assertTrue(SendPlanner.looksEmpty(" "));
        assertFalse(SendPlanner.looksEmpty("Message me later"));
    }
}

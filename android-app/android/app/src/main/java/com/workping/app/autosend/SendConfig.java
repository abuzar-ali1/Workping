package com.workping.app.autosend;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * What the helper looks for in WhatsApp. The website sends these with every report
 * (web/src/lib/autosend-config.ts), so when a WhatsApp update renames something it can be fixed
 * on the website without a new APK. The values below are only used if the website sends nothing.
 */
public final class SendConfig {
    public List<String> packages = list("com.whatsapp", "com.whatsapp.w4b");
    /** The "type a message" box in a chat. */
    public List<String> entryIds = list("com.whatsapp:id/entry");
    /** The green Send arrow (in a chat, and in the "Send to…" list after picking a chat). */
    public List<String> sendIds = list("com.whatsapp:id/send", "com.whatsapp:id/fab");
    public List<String> sendDescs = list("Send");
    /** The chat's name at the top of a chat. */
    public List<String> titleIds = list("com.whatsapp:id/conversation_contact_name", "com.whatsapp:id/toolbar_title");
    /** The magnifier button in the "Send to…" list. */
    public List<String> searchButtonIds = list("com.whatsapp:id/menuitem_search", "com.whatsapp:id/search");
    public List<String> searchButtonDescs = list("Search");
    /** The search box in the "Send to…" list. */
    public List<String> searchFieldIds = list("com.whatsapp:id/search_src_text", "com.whatsapp:id/search_input");
    /** The chat names in the "Send to…" list. Any text equal to the group name also counts. */
    public List<String> rowNameIds = list("com.whatsapp:id/contactpicker_row_name", "com.whatsapp:id/conversations_row_contact_name");
    /** Give up (and let the person finish by hand) after this long. */
    public long timeoutMs = 25000;
    /** Give up if the group isn't found this long after typing its name in the search box. */
    public long searchWaitMs = 6000;
    /** After pressing Send, how long to wait to see that the message left the box. */
    public long confirmWaitMs = 4000;

    private static List<String> list(String... s) {
        return new ArrayList<>(Arrays.asList(s));
    }

    /** Reads the website's settings; anything missing or wrong keeps the built-in value. */
    public static SendConfig fromJson(JSONObject o) {
        SendConfig c = new SendConfig();
        if (o == null) return c;
        c.packages = strings(o, "packages", c.packages);
        c.entryIds = strings(o, "entryIds", c.entryIds);
        c.sendIds = strings(o, "sendIds", c.sendIds);
        c.sendDescs = strings(o, "sendDescs", c.sendDescs);
        c.titleIds = strings(o, "titleIds", c.titleIds);
        c.searchButtonIds = strings(o, "searchButtonIds", c.searchButtonIds);
        c.searchButtonDescs = strings(o, "searchButtonDescs", c.searchButtonDescs);
        c.searchFieldIds = strings(o, "searchFieldIds", c.searchFieldIds);
        c.rowNameIds = strings(o, "rowNameIds", c.rowNameIds);
        c.timeoutMs = number(o, "timeoutMs", c.timeoutMs, 5000, 120000);
        c.searchWaitMs = number(o, "searchWaitMs", c.searchWaitMs, 1000, 60000);
        c.confirmWaitMs = number(o, "confirmWaitMs", c.confirmWaitMs, 1000, 30000);
        return c;
    }

    private static List<String> strings(JSONObject o, String key, List<String> fallback) {
        JSONArray a = o.optJSONArray(key);
        if (a == null) return fallback;
        List<String> out = new ArrayList<>();
        for (int i = 0; i < a.length(); i++) {
            String s = a.optString(i, "").trim();
            if (!s.isEmpty()) out.add(s);
        }
        return out.isEmpty() ? fallback : out;
    }

    private static long number(JSONObject o, String key, long fallback, long min, long max) {
        if (!o.has(key)) return fallback;
        long v = o.optLong(key, fallback);
        return v < min || v > max ? fallback : v;
    }
}

package com.workping.app.autosend;

import java.util.List;

/**
 * One item on the WhatsApp screen (a button, a text, a box), as the auto-send helper sees it.
 * The app uses Android's accessibility nodes; the tests use simple fake screens.
 */
public interface WaNode {
    /** Resource id such as "com.whatsapp:id/send", or "" when it has none. */
    String id();

    /** The visible text ("" when empty; hint text such as "Message" counts as empty). */
    String text();

    /** The spoken label (content description), "" when none. */
    String desc();

    boolean clickable();

    boolean editable();

    /** Shown on screen (hidden items are ignored). */
    boolean visible();

    List<? extends WaNode> children();

    /** The item around this one, or null at the top of the screen. */
    WaNode parent();
}

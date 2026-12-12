package com.workping.app.autosend;

import android.accessibilityservice.AccessibilityService;
import android.accessibilityservice.GestureDescription;
import android.graphics.Path;
import android.graphics.Rect;
import android.content.Intent;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;
import android.view.accessibility.AccessibilityWindowInfo;
import java.util.ArrayList;
import java.util.List;

/**
 * The WorkPing auto-send helper (Settings → Accessibility → WorkPing).
 * It does NOTHING until the WorkPing app asks it to send one report; then, for at most ~25 seconds,
 * it looks at WhatsApp's screen and taps: search → group → Send. Then it goes quiet again.
 * It never reads chats or other apps.
 */
public class WaSendService extends AccessibilityService {

    public interface Done {
        /** debug: what the helper did and what the screen showed (only on failure, "" otherwise). */
        void finished(boolean sent, String reason, String debug);
    }

    private static WaSendService running;
    private static Job job;

    private static final class Job {
        final SendPlanner planner;
        final SendConfig cfg;
        final Done done;
        final Runnable openAgain;
        final long startedAt = System.currentTimeMillis();
        boolean sawWhatsApp, openedAgain;
        String lastScreen = "(WhatsApp never showed)";
        Job(SendPlanner planner, SendConfig cfg, Done done, Runnable openAgain) {
            this.planner = planner;
            this.cfg = cfg;
            this.done = done;
            this.openAgain = openAgain;
        }
    }

    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable tick = this::tick;
    /** When the next look at the screen is due (0 = none planned). */
    private long nextTickAt;

    /**
     * Plans the next look at the screen. Never pushes a planned look later: WhatsApp sends screen events
     * non-stop while animating, and pushing it back each time froze the helper until the person tapped.
     */
    private void schedule(long delay) {
        long at = System.currentTimeMillis() + delay;
        if (nextTickAt != 0 && nextTickAt <= at) return;
        handler.removeCallbacks(tick);
        nextTickAt = at;
        handler.postDelayed(tick, delay);
    }

    /** True when the person has turned the helper on (and Android is running it). */
    public static boolean isOn() {
        return running != null;
    }

    /** Starts one send. Call right before opening WhatsApp. Returns false if the helper is off. */
    public static boolean start(SendConfig cfg, String group, String message, Done done, Runnable openAgain) {
        WaSendService s = running;
        if (s == null) return false;
        if (job != null) job.done.finished(false, "replaced", "");
        job = new Job(new SendPlanner(cfg, group, message, System.currentTimeMillis()), cfg, done, openAgain);
        s.handler.removeCallbacks(s.tick);
        s.nextTickAt = 0;
        s.schedule(700);
        return true;
    }

    /** Adds a line to the current send's steps (shown in "Details" if it fails). */
    public static void note(String line) {
        Job j = job;
        if (j != null) j.planner.trace.add(line);
    }

    /** Drops the current send without reporting back. */
    public static void cancel() {
        job = null;
    }

    @Override
    protected void onServiceConnected() {
        running = this;
    }

    @Override
    public boolean onUnbind(Intent intent) {
        if (running == this) running = null;
        finish(false, "helper-turned-off", false);
        return super.onUnbind(intent);
    }

    @Override
    public void onDestroy() {
        if (running == this) running = null;
        super.onDestroy();
    }

    @Override
    public void onInterrupt() {}

    @Override
    public void onAccessibilityEvent(AccessibilityEvent event) {
        if (job == null) return; // not sending: ignore everything
        // Look soon (let the screen settle a moment), but never later than already planned.
        schedule(250);
    }

    private void tick() {
        handler.removeCallbacks(tick);
        nextTickAt = 0;
        Job j = job;
        if (j == null) return;

        // Look through every window on screen for WhatsApp's (the "active window" alone can be out of date).
        StringBuilder seen = new StringBuilder();
        AccessibilityNodeInfo root = whatsAppWindow(j, seen);
        boolean inWhatsApp = root != null;
        String pkg;
        if (inWhatsApp) {
            pkg = packageOf(root);
        } else {
            AccessibilityNodeInfo front = getRootInActiveWindow();
            pkg = packageOf(front);
        }

        SendPlanner.Step step;
        if (inWhatsApp) {
            j.sawWhatsApp = true;
            Node screen = new Node(root, null);
            j.lastScreen = pkg + "\n" + SendPlanner.describe(screen, 70);
            step = j.planner.next(screen, System.currentTimeMillis());
        } else if (j.sawWhatsApp && j.planner.pressedSend()) {
            // WhatsApp closed itself after sending (some versions go straight back to WorkPing).
            step = new SendPlanner.Step(SendPlanner.Kind.SENT, null, null);
        } else if (j.sawWhatsApp && getPackageName().equals(pkg) && !j.planner.pressedSend()) {
            step = new SendPlanner.Step(SendPlanner.Kind.FAILED, null, "cancelled");
        } else {
            if (!j.sawWhatsApp) j.lastScreen = "(front app: " + (pkg.isEmpty() ? "?" : pkg) + "; windows: " + seen + ")";
            // WhatsApp didn't come on screen: try the second way to open it, once.
            if (!j.sawWhatsApp && !j.openedAgain && j.openAgain != null && System.currentTimeMillis() - j.startedAt > 3500) {
                j.openedAgain = true;
                j.planner.trace.add("WhatsApp not on screen, opening it another way");
                j.openAgain.run();
            }
            step = j.planner.next(null, System.currentTimeMillis()); // WhatsApp still opening (checks the time limit)
        }

        switch (step.kind) {
            case CLICK:
                tap(((Node) step.node).info);
                break;
            case SET_TEXT: {
                Bundle args = new Bundle();
                args.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, step.text);
                AccessibilityNodeInfo f = ((Node) step.node).info;
                f.performAction(AccessibilityNodeInfo.ACTION_FOCUS);
                f.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args);
                break;
            }
            case SENT:
                finish(true, null, true);
                return;
            case FAILED:
                finish(false, step.text, false);
                return;
            default:
                break;
        }
        schedule(600); // look again even if WhatsApp sends no new screen event
    }

    /** Taps a screen item: the normal "click" first; if WhatsApp ignores that, a real finger tap on its middle. */
    private void tap(AccessibilityNodeInfo n) {
        if (n.performAction(AccessibilityNodeInfo.ACTION_CLICK)) return;
        Rect r = new Rect();
        n.getBoundsInScreen(r);
        if (r.isEmpty()) {
            note("tap ignored (no position)");
            return;
        }
        Path path = new Path();
        path.moveTo(r.exactCenterX(), r.exactCenterY());
        GestureDescription g = new GestureDescription.Builder()
            .addStroke(new GestureDescription.StrokeDescription(path, 0, 60))
            .build();
        boolean ok = dispatchGesture(g, null, null);
        note(ok ? "click ignored, tapped like a finger" : "tap failed");
    }

    /** WhatsApp's window if it is on screen (the focused one first), else null. Lists what it saw in `seen`. */
    private AccessibilityNodeInfo whatsAppWindow(Job j, StringBuilder seen) {
        AccessibilityNodeInfo best = null;
        boolean bestFocused = false;
        List<AccessibilityWindowInfo> windows;
        try {
            windows = getWindows();
        } catch (RuntimeException e) {
            windows = new ArrayList<>();
        }
        for (AccessibilityWindowInfo w : windows) {
            AccessibilityNodeInfo r = w.getRoot();
            String p = packageOf(r);
            seen.append(p.isEmpty() ? "?" : p).append(w.isActive() || w.isFocused() ? "*" : "").append(' ');
            if (w.getType() != AccessibilityWindowInfo.TYPE_APPLICATION || !j.cfg.packages.contains(p)) continue;
            boolean focused = w.isActive() || w.isFocused();
            if (best == null || (focused && !bestFocused)) {
                best = r;
                bestFocused = focused;
            }
        }
        if (best != null) return best;
        AccessibilityNodeInfo front = getRootInActiveWindow();
        return j.cfg.packages.contains(packageOf(front)) ? front : null;
    }

    private static String packageOf(AccessibilityNodeInfo n) {
        return n != null && n.getPackageName() != null ? n.getPackageName().toString() : "";
    }

    private void finish(boolean sent, String reason, boolean backToWorkPing) {
        Job j = job;
        job = null;
        handler.removeCallbacks(tick);
        nextTickAt = 0;
        if (j == null) return;
        if (backToWorkPing) {
            Intent back = getPackageManager().getLaunchIntentForPackage(getPackageName());
            if (back != null) {
                back.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT);
                handler.postDelayed(() -> startActivity(back), 600);
            }
        }
        // On a failure WhatsApp stays open with the report, so the person can finish with 2 taps.
        String debug = sent ? "" : "steps: " + String.join(" → ", j.planner.trace) + "\nscreen: " + j.lastScreen;
        j.done.finished(sent, reason, debug);
    }

    /** Android's screen item, seen through the WaNode interface the planner understands. */
    private static final class Node implements WaNode {
        final AccessibilityNodeInfo info;
        final Node parent;
        private List<Node> kids;

        Node(AccessibilityNodeInfo info, Node parent) {
            this.info = info;
            this.parent = parent;
        }

        @Override public String id() {
            String id = info.getViewIdResourceName();
            return id == null ? "" : id;
        }
        @Override public String text() {
            if (android.os.Build.VERSION.SDK_INT >= 26 && info.isShowingHintText()) return "";
            CharSequence t = info.getText();
            return t == null ? "" : t.toString();
        }
        @Override public String desc() {
            CharSequence d = info.getContentDescription();
            return d == null ? "" : d.toString();
        }
        @Override public boolean clickable() { return info.isClickable(); }
        @Override public boolean editable() { return info.isEditable(); }
        @Override public boolean visible() { return info.isVisibleToUser(); }
        @Override public WaNode parent() { return parent; }
        @Override public List<? extends WaNode> children() {
            if (kids == null) {
                kids = new ArrayList<>();
                for (int i = 0; i < info.getChildCount(); i++) {
                    AccessibilityNodeInfo c = info.getChild(i);
                    if (c != null) kids.add(new Node(c, this));
                }
            }
            return kids;
        }
    }
}

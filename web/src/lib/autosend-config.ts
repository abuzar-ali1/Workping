// What the Android app's auto-send helper looks for in WhatsApp.
// The app reads these from the website every time it sends, so if a WhatsApp update renames a
// button, fix it HERE (and redeploy the website): every phone works again, no new APK needed.
// Find the new names with a free "layout inspector" app (e.g. "Developer Assistant") on a phone.
// The same defaults are built into the app: android-app/.../autosend/SendConfig.java
export const AUTOSEND_CONFIG = {
  version: 1,
  // WhatsApp, then WhatsApp Business
  packages: ["com.whatsapp", "com.whatsapp.w4b"],
  // the "type a message" box in a chat
  entryIds: ["com.whatsapp:id/entry"],
  // the green Send arrow (in a chat, and in the "Send to…" list)
  sendIds: ["com.whatsapp:id/send", "com.whatsapp:id/fab"],
  sendDescs: ["Send"],
  // the chat's name at the top of a chat
  titleIds: ["com.whatsapp:id/conversation_contact_name", "com.whatsapp:id/toolbar_title"],
  // the magnifier and the search box in the "Send to…" list
  searchButtonIds: ["com.whatsapp:id/menuitem_search", "com.whatsapp:id/search"],
  searchButtonDescs: ["Search"],
  searchFieldIds: ["com.whatsapp:id/search_src_text", "com.whatsapp:id/search_input"],
  // chat names in the "Send to…" list
  rowNameIds: ["com.whatsapp:id/contactpicker_row_name", "com.whatsapp:id/conversations_row_contact_name"],
  timeoutMs: 40000,
  searchWaitMs: 6000,
  confirmWaitMs: 4000,
};

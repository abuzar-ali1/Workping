/** The newest WorkPing extension version (keep in sync with extension/manifest.json).
 *  Older extensions are asked to update: on the report page, and (from v1.5.0) by the extension itself. */
export const LATEST_EXTENSION = "1.5.1";

/** true when version a is older than version b (e.g. "1.2.0" < "1.5.0"). */
export function isOlderVersion(a: string, b: string) {
  const pa = a.split(".").map(Number), pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) < (pb[i] || 0);
  return false;
}

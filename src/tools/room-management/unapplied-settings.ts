/**
 * Tells the caller which requested room settings the API did not store.
 *
 * The API accepts some settings with a 2xx and then ignores them: html_title
 * and the restream settings when the plan lacks the feature, and any name it
 * does not know. The room it returns shows what was really stored.
 */
import { compareApplied } from "../verified-write.js";

/**
 * Settings the API returns in another form than they were sent, so a
 * difference means nothing: images become links, a role becomes an object,
 * dates are reformatted, and consent texts are rendered. The secrets are here
 * so that they are never repeated in a tool result.
 */
const NOT_COMPARABLE = new Set([
  "custom_logo",
  "application_logo",
  "default_role",
  "expires_at",
  "consent_message",
  "checkbox_message",
  "restream_key",
  "telephony_pin_dtmf",
]);

/**
 * @param requested - settings sent to the API
 * @param room - the room the API returned
 * @param declared - setting names the tool declares
 * @returns a note for the tool result, or undefined when all is as requested
 */
export function describeUnapplied(
  requested: Record<string, unknown>,
  room: unknown,
  declared: ReadonlySet<string>,
): string | undefined {
  const { ignored, differs } = compareApplied(requested, room);

  // A declared setting can be absent from the response without being ignored
  // (role lists, phone details while telephony is off)
  const unknown = ignored.filter((key) => !declared.has(key));

  const changed = differs.filter(({ key, requested: want, stored }) => {
    if (NOT_COMPARABLE.has(key)) return false;
    // null and "" reset a setting to its default; lists come back as objects
    if (want === null || want === "" || typeof want === "object") return false;
    // An unset on/off setting can come back as null
    return !(typeof want === "boolean" && want === Boolean(stored));
  });

  const lines = [];
  if (unknown.length) {
    lines.push(`- Not a room setting, ignored: ${unknown.join(", ")}`);
  }
  for (const { key, requested: want, stored } of changed) {
    lines.push(
      `- ${key}: requested ${JSON.stringify(want)}, now ${JSON.stringify(stored)}`,
    );
  }
  if (!lines.length) return undefined;
  return `NOT applied as requested:\n${lines.join("\n")}${
    changed.length
      ? "\nThe API gave no reason. Some settings need a feature of the account's plan."
      : ""
  }`;
}

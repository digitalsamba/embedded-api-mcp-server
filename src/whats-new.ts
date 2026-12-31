/**
 * "What's new" on the server's start page.
 *
 * Written for customers, not developers: say what someone can now do, in one
 * or two sentences. CHANGELOG.md has the full detail and the page links to it.
 * Newest first; the page shows the first WHATS_NEW_SHOWN.
 *
 * tests/unit/start-page.test.ts fails when a minor or major release in
 * CHANGELOG.md is neither here nor in NO_CUSTOMER_NEWS.
 */

export interface WhatsNewEntry {
  /** The release, as in its CHANGELOG.md heading. */
  version: string;
  /** Release date, YYYY-MM-DD, as in CHANGELOG.md. */
  date: string;
  title: string;
  text: string;
}

export const WHATS_NEW_SHOWN = 4;

export const WHATS_NEW: readonly WhatsNewEntry[] = [
  {
    version: "1.10.0",
    date: "2026-12-31",
    title: "Find out what went wrong in a call",
    text: "Ask why someone had no sound or video. Your assistant checks the session and its participants in one step.",
  },
  {
    version: "1.9.0",
    date: "2026-12-31",
    title: "Choose what your assistant can do",
    text: "Make a connection read-only, or limit it to the tools you need. Your assistant also knows every room setting now.",
  },
  {
    version: "1.8.0",
    date: "2026-12-08",
    title: "Connect from Codex and the ChatGPT desktop app",
    text: "Both can now sign in to Digital Samba. The setup guides on this page show how.",
  },
  {
    version: "1.7.0",
    date: "2026-12-07",
    title: "Manage banned participants",
    text: "See who is banned from your rooms, and lift a ban.",
  },
];

/** Minor or major releases with nothing a customer would notice. */
export const NO_CUSTOMER_NEWS: readonly string[] = ["1.11.0"];

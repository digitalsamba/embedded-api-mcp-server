import { readFileSync } from "node:fs";
import { renderStartPage } from "../../src/start-page.js";
import {
  NO_CUSTOMER_NEWS,
  WHATS_NEW,
  WHATS_NEW_SHOWN,
} from "../../src/whats-new.js";

const page = (over = {}) =>
  renderStartPage({
    mcpUrl: "https://mcp.example.com/mcp",
    version: { display: "9.8.7", dev: false, commitsAhead: 0 },
    healthy: true,
    ...over,
  });

/** Releases in CHANGELOG.md, as version -> date. */
const releases = new Map(
  [
    ...readFileSync("CHANGELOG.md", "utf-8").matchAll(
      /^## \[(\d+\.\d+\.\d+)\] - (\d{4}-\d{2}-\d{2})/gm,
    ),
  ].map((m) => [m[1], m[2]] as const),
);

describe("what's new", () => {
  it("covers every minor release since 1.7.0, or marks it as no news", () => {
    const expected = [...releases.keys()].filter((version) => {
      const [major, minor, patch] = version.split(".").map(Number);
      return patch === 0 && (major > 1 || minor >= 7);
    });
    expect(expected).toContain("1.10.0");
    const known = [...WHATS_NEW.map((e) => e.version), ...NO_CUSTOMER_NEWS];
    // Failing here? Add the release to src/whats-new.ts.
    expect(expected.filter((version) => !known.includes(version))).toEqual([]);
  });

  it("uses the versions and dates in CHANGELOG.md, newest first", () => {
    for (const entry of WHATS_NEW) {
      expect([entry.version, releases.get(entry.version)]).toEqual([
        entry.version,
        entry.date,
      ]);
    }
    const order = [...releases.keys()];
    const positions = WHATS_NEW.map((e) => order.indexOf(e.version));
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
  });
});

describe("start page", () => {
  it("shows the latest entries only", () => {
    const html = page();
    WHATS_NEW.forEach((entry, i) => {
      expect(html.includes(`· v${entry.version}<`)).toBe(i < WHATS_NEW_SHOWN);
    });
    expect(html).toContain("31 December 2026");
  });

  it("gives out this deployment's own address, escaped", () => {
    const html = page({ mcpUrl: 'https://x"><script>/mcp' });
    expect(html).not.toContain('x"><script>');
    expect(html).not.toContain("mcp.digitalsamba.com");
    expect(page()).toContain(
      '<meta property="og:url" content="https://mcp.example.com/">',
    );
  });

  it("marks a dev build and how far it is ahead", () => {
    expect(page()).toContain('<span class="version-tag">v9.8.7</span>');
    const dev = page({
      version: { display: "9.8.7", dev: true, commitsAhead: 3 },
    });
    expect(dev).toContain('<span class="dev-badge">Dev</span>v9.8.7');
    expect(dev).toContain("+3 commits");
  });

  it("only claims to be operational when it is", () => {
    expect(page()).toContain("Server operational");
    const degraded = page({ healthy: false });
    expect(degraded).not.toContain("Server operational");
    expect(degraded).toContain("status-pill degraded");
  });
});

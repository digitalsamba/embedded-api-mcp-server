/**
 * The page a browser gets at the server's root: what the server does, how to
 * connect, and what changed recently (src/whats-new.ts).
 */

import { escapeHtml } from "./oauth-consent.js";
import { TOOL_GROUPS } from "./tool-access.js";
import { WHATS_NEW, WHATS_NEW_SHOWN, type WhatsNewEntry } from "./whats-new.js";

const REPO_URL = "https://github.com/digitalsamba/embedded-api-mcp-server";

const DESCRIPTION =
  "Connect your Digital Samba account to AI assistants like Claude and ChatGPT. Create rooms, manage recordings and troubleshoot calls, just by asking.";

const EXAMPLE_PROMPTS = [
  "What went wrong in our last call?",
  "Why did Anna have no sound this morning?",
  "Create a room for Monday's team meeting and give me a join link for Tom.",
  "Who attended yesterday's session, and how long did they stay?",
  "Summarise last week's customer call.",
  "How many of this month's minutes have we used?",
];

export interface StartPageOptions {
  /** This deployment's own MCP address, unescaped. */
  mcpUrl: string;
  version: { display: string; dev: boolean; commitsAhead: number };
  /** False when /health reports a problem. */
  healthy: boolean;
}

function statusPill(healthy: boolean): string {
  return healthy
    ? `<div class="status-pill"><span class="status-dot"></span>Server operational</div>`
    : `<div class="status-pill degraded"><span class="status-dot"></span>Some features may not work right now</div>`;
}

function newsItem(entry: WhatsNewEntry): string {
  const date = new Date(`${entry.date}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  return `<li>
            <h3>${escapeHtml(entry.title)}</h3>
            <p>${escapeHtml(entry.text)}</p>
            <p class="news-meta"><time datetime="${entry.date}">${date}</time> · v${entry.version}</p>
          </li>`;
}

export function renderStartPage(options: StartPageOptions): string {
  const url = escapeHtml(options.mcpUrl);
  const pageUrl = escapeHtml(options.mcpUrl.replace(/\/mcp$/, "/"));
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Digital Samba MCP Server</title>
  <meta name="description" content="${DESCRIPTION}">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="Digital Samba">
  <meta property="og:title" content="Digital Samba MCP Server">
  <meta property="og:description" content="${DESCRIPTION}">
  <meta property="og:url" content="${pageUrl}">
  <meta name="twitter:card" content="summary">
  <link rel="icon" type="image/svg+xml" href="/favicon.svg">
  <link rel="icon" type="image/x-icon" href="/favicon.ico">
  <link rel="apple-touch-icon" href="/favicon.svg">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap" rel="stylesheet">
  <style>
    :root {
      --ds-blue: #3771e0;
      --ds-blue-dark: #264f9c;
      --ds-coral: #f06859;
      --ds-navy: #323e66;
      --ds-text: #222326;
      --ds-gray: #6a6d77;
      --ds-light: #fafafa;
    }
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body {
      font-family: 'DM Sans', -apple-system, sans-serif;
      background: var(--ds-light);
      min-height: 100vh;
      color: var(--ds-text);
      overflow-x: hidden;
    }
    .hero {
      background: linear-gradient(165deg, var(--ds-navy) 0%, #1a2340 100%);
      padding: 60px 24px 80px;
      position: relative;
      overflow: hidden;
    }
    .hero::before {
      content: '';
      position: absolute;
      top: -50%;
      right: -20%;
      width: 600px;
      height: 600px;
      background: radial-gradient(circle, rgba(55, 113, 224, 0.15) 0%, transparent 70%);
      animation: float 20s ease-in-out infinite;
    }
    .hero::after {
      content: '';
      position: absolute;
      bottom: -30%;
      left: -10%;
      width: 400px;
      height: 400px;
      background: radial-gradient(circle, rgba(240, 104, 89, 0.1) 0%, transparent 70%);
      animation: float 15s ease-in-out infinite reverse;
    }
    @keyframes float {
      0%, 100% { transform: translate(0, 0) scale(1); }
      50% { transform: translate(30px, -20px) scale(1.1); }
    }
    .hero-content {
      max-width: 680px;
      margin: 0 auto;
      position: relative;
      z-index: 1;
    }
    .logo-row {
      display: flex;
      align-items: center;
      gap: 16px;
      margin-bottom: 32px;
    }
    .logo {
      height: 32px;
      width: auto;
    }
    .badge {
      background: rgba(255,255,255,0.1);
      backdrop-filter: blur(10px);
      border: 1px solid rgba(255,255,255,0.15);
      padding: 6px 14px;
      border-radius: 100px;
      font-size: 13px;
      font-weight: 500;
      color: rgba(255,255,255,0.9);
      letter-spacing: 0.02em;
    }
    .hero h1 {
      font-size: clamp(2rem, 5vw, 3rem);
      font-weight: 700;
      color: white;
      line-height: 1.15;
      margin-bottom: 16px;
      letter-spacing: -0.02em;
    }
    .hero h1 span {
      background: linear-gradient(135deg, var(--ds-blue) 0%, #5a9aff 100%);
      -webkit-background-clip: text;
      -webkit-text-fill-color: transparent;
      background-clip: text;
    }
    .hero p {
      font-size: 1.125rem;
      color: rgba(255,255,255,0.7);
      line-height: 1.7;
      max-width: 520px;
    }
    .status-pill {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      background: rgba(34, 197, 94, 0.15);
      border: 1px solid rgba(34, 197, 94, 0.3);
      padding: 8px 16px;
      border-radius: 100px;
      margin-top: 24px;
      font-size: 14px;
      color: #4ade80;
      font-weight: 500;
    }
    .status-dot {
      width: 8px;
      height: 8px;
      background: #22c55e;
      border-radius: 50%;
      box-shadow: 0 0 12px rgba(34, 197, 94, 0.6);
      animation: pulse 2s ease-in-out infinite;
    }
    .status-pill.degraded {
      background: rgba(245, 158, 11, 0.15);
      border-color: rgba(245, 158, 11, 0.35);
      color: #fbbf24;
    }
    .status-pill.degraded .status-dot {
      background: #f59e0b;
      box-shadow: 0 0 12px rgba(245, 158, 11, 0.6);
    }
    @keyframes pulse {
      0%, 100% { opacity: 1; transform: scale(1); }
      50% { opacity: 0.6; transform: scale(0.9); }
    }
    .main {
      max-width: 680px;
      margin: -40px auto 0;
      padding: 0 24px 60px;
      position: relative;
      z-index: 2;
    }
    .card {
      background: white;
      border-radius: 16px;
      box-shadow: 0 4px 6px -1px rgba(0,0,0,0.05), 0 20px 40px -8px rgba(50, 62, 102, 0.12);
      overflow: hidden;
      margin-bottom: 24px;
    }
    .card-header {
      padding: 20px 24px;
      border-bottom: 1px solid #eef1f6;
      display: flex;
      align-items: center;
      gap: 12px;
    }
    .card-header h2 {
      font-size: 15px;
      font-weight: 600;
      color: var(--ds-text);
      letter-spacing: -0.01em;
    }
    .card-icon {
      width: 36px;
      height: 36px;
      background: linear-gradient(135deg, var(--ds-blue) 0%, var(--ds-blue-dark) 100%);
      border-radius: 10px;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .card-icon svg {
      width: 18px;
      height: 18px;
      stroke: white;
    }
    .card-body {
      padding: 24px;
    }
    .url-box {
      background: var(--ds-navy);
      border-radius: 10px;
      padding: 16px 20px;
      font-family: 'JetBrains Mono', monospace;
      font-size: 14px;
      color: #a8c7fa;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }
    .url-box code {
      overflow-x: auto;
      white-space: nowrap;
    }
    .copy-btn {
      background: rgba(255,255,255,0.1);
      border: none;
      padding: 8px 12px;
      border-radius: 6px;
      color: white;
      cursor: pointer;
      font-size: 12px;
      font-weight: 500;
      font-family: 'DM Sans', sans-serif;
      transition: all 0.2s;
      white-space: nowrap;
    }
    .copy-btn:hover {
      background: rgba(255,255,255,0.2);
    }
    .platform-icon {
      width: 40px;
      height: 40px;
      border-radius: 10px;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }
    .platform-icon svg {
      width: 20px;
      height: 20px;
    }
    .platform-icon.claude { background: linear-gradient(135deg, #d97706 0%, #f59e0b 100%); }
    .platform-icon.claude svg { fill: white; }
    .platform-icon.chatgpt { background: linear-gradient(135deg, #059669 0%, #10b981 100%); }
    .platform-icon.chatgpt svg { fill: white; }
    .platform-icon.other { background: linear-gradient(135deg, var(--ds-gray) 0%, #8b8f99 100%); }
    .platform-icon.other svg { stroke: white; }
    .platform-info h3 {
      font-size: 15px;
      font-weight: 600;
      margin-bottom: 2px;
    }
    .platform-info p {
      font-size: 13px;
      color: var(--ds-gray);
    }
    .accordion {
      border: 1px solid #e5e8ed;
      border-radius: 12px;
      overflow: hidden;
    }
    .accordion-item {
      border-bottom: 1px solid #e5e8ed;
    }
    .accordion-item:last-child {
      border-bottom: none;
    }
    .accordion-header {
      display: flex;
      align-items: center;
      gap: 16px;
      padding: 16px 20px;
      background: white;
      cursor: pointer;
      transition: all 0.2s;
      border: none;
      width: 100%;
      text-align: left;
      font-family: inherit;
    }
    .accordion-header:hover {
      background: var(--ds-light);
    }
    .accordion-header[aria-expanded="true"] {
      background: var(--ds-light);
    }
    .accordion-chevron {
      margin-left: auto;
      transition: transform 0.2s;
      color: var(--ds-gray);
    }
    .accordion-header[aria-expanded="true"] .accordion-chevron {
      transform: rotate(180deg);
    }
    .accordion-content {
      display: none;
      padding: 0 20px 20px;
      background: var(--ds-light);
    }
    .accordion-content.open {
      display: block;
    }
    .setup-code {
      background: var(--ds-navy);
      border-radius: 8px;
      padding: 14px 16px;
      font-family: 'JetBrains Mono', monospace;
      font-size: 13px;
      color: #a8c7fa;
      overflow-x: auto;
      margin: 12px 0;
      position: relative;
    }
    .setup-code code {
      white-space: pre;
    }
    .setup-code.wrap {
      padding-right: 72px;
    }
    .setup-code.wrap code {
      white-space: normal;
      overflow-wrap: anywhere;
    }
    .setup-note a {
      color: var(--ds-blue);
    }
    .setup-code .copy-code {
      position: absolute;
      top: 8px;
      right: 8px;
      background: rgba(255,255,255,0.1);
      border: none;
      padding: 4px 8px;
      border-radius: 4px;
      color: white;
      cursor: pointer;
      font-size: 11px;
      font-family: 'DM Sans', sans-serif;
    }
    .setup-code .copy-code:hover {
      background: rgba(255,255,255,0.2);
    }
    .setup-step {
      font-size: 14px;
      color: var(--ds-text);
      margin: 8px 0;
      line-height: 1.6;
    }
    .setup-step strong {
      color: var(--ds-navy);
    }
    .setup-note {
      font-size: 13px;
      color: var(--ds-gray);
      margin-top: 8px;
      padding-left: 12px;
      border-left: 2px solid #e5e8ed;
    }
    .prompts, .news {
      list-style: none;
    }
    .prompts li {
      font-size: 15px;
      line-height: 1.5;
      padding: 10px 0;
      border-bottom: 1px solid #eef1f6;
    }
    .prompts li:first-child { padding-top: 0; }
    .prompts li:last-child { border-bottom: none; padding-bottom: 0; }
    .news li + li { margin-top: 20px; }
    .news h3 {
      font-size: 15px;
      font-weight: 600;
      line-height: 1.4;
    }
    .news p {
      font-size: 14px;
      line-height: 1.6;
      margin-top: 2px;
    }
    .news .news-meta {
      font-size: 13px;
      color: var(--ds-gray);
    }
    .card-more {
      display: inline-block;
      margin-top: 20px;
      font-size: 14px;
      font-weight: 500;
      color: var(--ds-blue);
    }
    @media (prefers-reduced-motion: reduce) {
      *, *::before, *::after { animation: none !important; transition: none !important; }
    }
    .quick-links {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
    }
    .quick-link {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 10px 16px;
      background: var(--ds-light);
      border-radius: 8px;
      text-decoration: none;
      color: var(--ds-text);
      font-size: 14px;
      font-weight: 500;
      transition: all 0.2s;
      border: 1px solid transparent;
    }
    .quick-link:hover {
      background: white;
      border-color: #e5e8ed;
      color: var(--ds-blue);
    }
    .quick-link.primary {
      background: var(--ds-blue);
      color: white;
    }
    .quick-link.primary:hover {
      background: var(--ds-blue-dark);
      border-color: transparent;
      color: white;
    }
    .footer {
      text-align: center;
      padding: 24px;
      color: var(--ds-gray);
      font-size: 13px;
    }
    .footer a {
      color: var(--ds-blue);
      text-decoration: none;
    }
    .version-tag {
      font-family: 'JetBrains Mono', monospace;
      font-size: 12px;
      background: rgba(55, 113, 224, 0.1);
      color: var(--ds-blue);
      padding: 4px 10px;
      border-radius: 6px;
      margin-left: auto;
      display: flex;
      align-items: center;
      gap: 6px;
    }
    .dev-badge {
      background: var(--ds-coral);
      color: white;
      font-size: 10px;
      font-weight: 600;
      padding: 2px 6px;
      border-radius: 4px;
      text-transform: uppercase;
      letter-spacing: 0.5px;
    }
    .commits-ahead {
      color: var(--ds-gray);
      font-size: 11px;
      font-weight: 400;
    }
  </style>
</head>
<body>
  <div class="hero">
    <div class="hero-content">
      <div class="logo-row">
        <img src="https://dashboard.digitalsamba.com/logo-light.svg" alt="Digital Samba" class="logo">
        <span class="badge">MCP Server</span>
      </div>
      <h1>Manage your video platform<br>with <span>natural language</span></h1>
      <p>Connect your Digital Samba account to AI assistants like Claude and ChatGPT. Create rooms, manage recordings, and control your video infrastructure, just by asking.</p>
      ${statusPill(options.healthy)}
    </div>
  </div>

  <div class="main">
    <div class="card">
      <div class="card-header">
        <div class="card-icon"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z"/></svg></div>
        <h2>Quick Connect</h2>
        <span class="version-tag">${options.version.dev ? '<span class="dev-badge">Dev</span>' : ""}v${options.version.display}${options.version.commitsAhead > 0 ? ` <span class="commits-ahead">+${options.version.commitsAhead} commits</span>` : ""}</span>
      </div>
      <div class="card-body">
        <div class="url-box">
          <code id="serverUrl">${url}</code>
          <button class="copy-btn" onclick="navigator.clipboard.writeText(document.getElementById('serverUrl').textContent);this.textContent='Copied!';setTimeout(()=>this.textContent='Copy',2000)">Copy</button>
        </div>
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <div class="card-icon"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg></div>
        <h2>What You Can Ask</h2>
      </div>
      <div class="card-body">
        <ul class="prompts">
          ${EXAMPLE_PROMPTS.map((prompt) => `<li>${escapeHtml(prompt)}</li>`).join("\n          ")}
        </ul>
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <div class="card-icon"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6.3 20.3a2.4 2.4 0 0 0 3.4 0L12 18l-6-6-2.3 2.3a2.4 2.4 0 0 0 0 3.4Z"/><path d="m2 22 3-3"/><path d="M7.5 13.5 10 11"/><path d="M10.5 16.5 13 14"/><path d="m18 3-4 4h6l-4 4"/></svg></div>
        <h2>Setup Guides</h2>
      </div>
      <div class="card-body" style="padding: 0;">
        <div class="accordion">
          <div class="accordion-item">
            <button class="accordion-header" aria-expanded="false" onclick="toggleAccordion(this)">
              <div class="platform-icon claude"><svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path d="M17.3041 3.541h-3.6718l6.696 16.918H24Zm-10.6082 0L0 20.459h3.7442l1.3693-3.5527h7.0052l1.3693 3.5528h3.7442L10.5363 3.5409Zm-.3712 10.2232 2.2914-5.9456 2.2914 5.9456Z"/></svg></div>
              <div class="platform-info">
                <h3>Claude Code</h3>
                <p>Terminal-based AI coding assistant</p>
              </div>
              <svg class="accordion-chevron" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m6 9 6 6 6-6"/></svg>
            </button>
            <div class="accordion-content">
              <p class="setup-step">Run this command in your terminal:</p>
              <div class="setup-code">
                <code>claude mcp add --transport http digitalsamba ${url}</code>
                <button class="copy-code" onclick="copyCode(this)">Copy</button>
              </div>
              <p class="setup-step">Then use the <strong>/mcp</strong> command in Claude Code to authenticate.</p>
            </div>
          </div>
          <div class="accordion-item">
            <button class="accordion-header" aria-expanded="false" onclick="toggleAccordion(this)">
              <div class="platform-icon claude"><svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path d="M17.3041 3.541h-3.6718l6.696 16.918H24Zm-10.6082 0L0 20.459h3.7442l1.3693-3.5527h7.0052l1.3693 3.5528h3.7442L10.5363 3.5409Zm-.3712 10.2232 2.2914-5.9456 2.2914 5.9456Z"/></svg></div>
              <div class="platform-info">
                <h3>Claude</h3>
                <p>claude.ai and Claude Desktop</p>
              </div>
              <svg class="accordion-chevron" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m6 9 6 6 6-6"/></svg>
            </button>
            <div class="accordion-content">
              <p class="setup-step">Open <strong>Customize &gt; Connectors</strong>, click <strong>+ Add</strong>, then <strong>Add custom connector</strong>. Enter this URL and click <strong>Continue</strong>:</p>
              <div class="setup-code">
                <code>${url}</code>
                <button class="copy-code" onclick="copyCode(this)">Copy</button>
              </div>
              <p class="setup-step">Leave the sign-in method as <strong>OAuth</strong> and click <strong>Add</strong>. Then click <strong>Connect</strong> and log in to Digital Samba.</p>
              <p class="setup-step">To use it in a chat, click <strong>+</strong> in the message box, choose <strong>Connectors</strong> and switch Digital Samba on.</p>
              <p class="setup-note">
                <strong>Team and Enterprise plans:</strong><br>
                An owner adds the connector under Organization settings &gt; Connectors (Add, then Custom, then Web).<br>
                Each member then clicks Connect under Customize &gt; Connectors.
              </p>
            </div>
          </div>
          <div class="accordion-item">
            <button class="accordion-header" aria-expanded="false" onclick="toggleAccordion(this)">
              <div class="platform-icon chatgpt"><svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path d="M22.2819 9.8211a5.9847 5.9847 0 0 0-.5157-4.9108 6.0462 6.0462 0 0 0-6.5098-2.9A6.0651 6.0651 0 0 0 4.9807 4.1818a5.9847 5.9847 0 0 0-3.9977 2.9 6.0462 6.0462 0 0 0 .7427 7.0966 5.98 5.98 0 0 0 .511 4.9107 6.051 6.051 0 0 0 6.5146 2.9001A5.9847 5.9847 0 0 0 13.2599 24a6.0557 6.0557 0 0 0 5.7718-4.2058 5.9894 5.9894 0 0 0 3.9977-2.9001 6.0557 6.0557 0 0 0-.7475-7.0729zm-9.022 12.6081a4.4755 4.4755 0 0 1-2.8764-1.0408l.1419-.0804 4.7783-2.7582a.7948.7948 0 0 0 .3927-.6813v-6.7369l2.02 1.1686a.071.071 0 0 1 .038.052v5.5826a4.504 4.504 0 0 1-4.4945 4.4944zm-9.6607-4.1254a4.4708 4.4708 0 0 1-.5346-3.0137l.142.0852 4.783 2.7582a.7712.7712 0 0 0 .7806 0l5.8428-3.3685v2.3324a.0804.0804 0 0 1-.0332.0615L9.74 19.9502a4.4992 4.4992 0 0 1-6.1408-1.6464zM2.3408 7.8956a4.485 4.485 0 0 1 2.3655-1.9728V11.6a.7664.7664 0 0 0 .3879.6765l5.8144 3.3543-2.0201 1.1685a.0757.0757 0 0 1-.071 0l-4.8303-2.7865A4.504 4.504 0 0 1 2.3408 7.872zm16.5963 3.8558L13.1038 8.364 15.1192 7.2a.0757.0757 0 0 1 .071 0l4.8303 2.7913a4.4944 4.4944 0 0 1-.6765 8.1042v-5.6772a.79.79 0 0 0-.407-.667zm2.0107-3.0231l-.142-.0852-4.7735-2.7818a.7759.7759 0 0 0-.7854 0L9.409 9.2297V6.8974a.0662.0662 0 0 1 .0284-.0615l4.8303-2.7866a4.4992 4.4992 0 0 1 6.6802 4.66zM8.3065 12.863l-2.02-1.1638a.0804.0804 0 0 1-.038-.0567V6.0742a4.4992 4.4992 0 0 1 7.3757-3.4537l-.142.0805L8.704 5.459a.7948.7948 0 0 0-.3927.6813zm1.0976-2.3654l2.602-1.4998 2.6069 1.4998v2.9994l-2.5974 1.4997-2.6067-1.4997Z"/></svg></div>
              <div class="platform-info">
                <h3>ChatGPT</h3>
                <p>Business, Enterprise and Edu, on the web</p>
              </div>
              <svg class="accordion-chevron" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m6 9 6 6 6-6"/></svg>
            </button>
            <div class="accordion-content">
              <p class="setup-step">Open <strong>Plugins</strong>, click the plus button, then <strong>Add custom MCP server</strong>. Enter a name and, under <strong>Connection</strong>, this URL:</p>
              <div class="setup-code">
                <code>${url}</code>
                <button class="copy-code" onclick="copyCode(this)">Copy</button>
              </div>
              <p class="setup-step">Choose <strong>OAuth</strong> as the authentication, tick <strong>I understand and want to continue</strong> and click <strong>Create as a plugin</strong>. Log in to Digital Samba, then install the plugin.</p>
              <p class="setup-step">To use it in a chat, type <strong>@</strong> in the message box and select the plugin.</p>
              <p class="setup-step"><strong>Desktop app:</strong> open <strong>Settings &gt; Plugins</strong> and go to the MCP tab. Add an MCP server, select <strong>Streamable HTTP</strong>, enter a name and the URL above, and save. Then click <strong>Authenticate</strong> next to the server and log in to Digital Samba.</p>
              <p class="setup-note">
                <strong>Availability:</strong><br>
                Your workspace must allow creating plugins with MCP servers. On Business, only admins and owners can create them.
              </p>
            </div>
          </div>
          <div class="accordion-item">
            <button class="accordion-header" aria-expanded="false" onclick="toggleAccordion(this)">
              <div class="platform-icon chatgpt"><svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path d="M22.2819 9.8211a5.9847 5.9847 0 0 0-.5157-4.9108 6.0462 6.0462 0 0 0-6.5098-2.9A6.0651 6.0651 0 0 0 4.9807 4.1818a5.9847 5.9847 0 0 0-3.9977 2.9 6.0462 6.0462 0 0 0 .7427 7.0966 5.98 5.98 0 0 0 .511 4.9107 6.051 6.051 0 0 0 6.5146 2.9001A5.9847 5.9847 0 0 0 13.2599 24a6.0557 6.0557 0 0 0 5.7718-4.2058 5.9894 5.9894 0 0 0 3.9977-2.9001 6.0557 6.0557 0 0 0-.7475-7.0729zm-9.022 12.6081a4.4755 4.4755 0 0 1-2.8764-1.0408l.1419-.0804 4.7783-2.7582a.7948.7948 0 0 0 .3927-.6813v-6.7369l2.02 1.1686a.071.071 0 0 1 .038.052v5.5826a4.504 4.504 0 0 1-4.4945 4.4944zm-9.6607-4.1254a4.4708 4.4708 0 0 1-.5346-3.0137l.142.0852 4.783 2.7582a.7712.7712 0 0 0 .7806 0l5.8428-3.3685v2.3324a.0804.0804 0 0 1-.0332.0615L9.74 19.9502a4.4992 4.4992 0 0 1-6.1408-1.6464zM2.3408 7.8956a4.485 4.485 0 0 1 2.3655-1.9728V11.6a.7664.7664 0 0 0 .3879.6765l5.8144 3.3543-2.0201 1.1685a.0757.0757 0 0 1-.071 0l-4.8303-2.7865A4.504 4.504 0 0 1 2.3408 7.872zm16.5963 3.8558L13.1038 8.364 15.1192 7.2a.0757.0757 0 0 1 .071 0l4.8303 2.7913a4.4944 4.4944 0 0 1-.6765 8.1042v-5.6772a.79.79 0 0 0-.407-.667zm2.0107-3.0231l-.142-.0852-4.7735-2.7818a.7759.7759 0 0 0-.7854 0L9.409 9.2297V6.8974a.0662.0662 0 0 1 .0284-.0615l4.8303-2.7866a4.4992 4.4992 0 0 1 6.6802 4.66zM8.3065 12.863l-2.02-1.1638a.0804.0804 0 0 1-.038-.0567V6.0742a4.4992 4.4992 0 0 1 7.3757-3.4537l-.142.0805L8.704 5.459a.7948.7948 0 0 0-.3927.6813zm1.0976-2.3654l2.602-1.4998 2.6069 1.4998v2.9994l-2.5974 1.4997-2.6067-1.4997Z"/></svg></div>
              <div class="platform-info">
                <h3>Codex</h3>
                <p>OpenAI's coding agent</p>
              </div>
              <svg class="accordion-chevron" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m6 9 6 6 6-6"/></svg>
            </button>
            <div class="accordion-content">
              <p class="setup-step">Run this command in your terminal:</p>
              <div class="setup-code">
                <code>codex mcp add digitalsamba --url ${url}</code>
                <button class="copy-code" onclick="copyCode(this)">Copy</button>
              </div>
              <p class="setup-step">Then log in to Digital Samba:</p>
              <div class="setup-code">
                <code>codex mcp login digitalsamba</code>
                <button class="copy-code" onclick="copyCode(this)">Copy</button>
              </div>
              <p class="setup-step">Use the <strong>/mcp</strong> command in Codex to check that the server is connected.</p>
            </div>
          </div>
          <div class="accordion-item">
            <button class="accordion-header" aria-expanded="false" onclick="toggleAccordion(this)">
              <div class="platform-icon other"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.106-3.105c.32-.322.863-.22.983.218a6 6 0 0 1-8.259 7.057l-7.91 7.91a1 1 0 0 1-2.999-3l7.91-7.91a6 6 0 0 1 7.057-8.259c.438.12.54.662.219.984z"/></svg></div>
              <div class="platform-info">
                <h3>Other MCP Clients</h3>
                <p>Cursor, Windsurf, and more</p>
              </div>
              <svg class="accordion-chevron" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m6 9 6 6 6-6"/></svg>
            </button>
            <div class="accordion-content">
              <p class="setup-step">Use the server URL with any MCP-compatible client:</p>
              <div class="setup-code">
                <code>${url}</code>
                <button class="copy-code" onclick="copyCode(this)">Copy</button>
              </div>
              <p class="setup-step">The server supports <strong>Streamable HTTP</strong> transport with <strong>OAuth 2.0</strong> authentication.</p>
            </div>
          </div>
        </div>
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <div class="card-icon"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m3 11 18-5v12L3 14v-3z"/><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/></svg></div>
        <h2>What's New</h2>
      </div>
      <div class="card-body">
        <ul class="news">
          ${WHATS_NEW.slice(0, WHATS_NEW_SHOWN).map(newsItem).join("\n          ")}
        </ul>
        <a href="${REPO_URL}/blob/main/CHANGELOG.md" class="card-more">Full changelog</a>
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <div class="card-icon"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 3H2l8 9.46V19l4 2v-8.54L22 3z"/></svg></div>
        <h2>Limit the Tools</h2>
      </div>
      <div class="card-body">
        <p class="setup-step">A connection gets every tool by default. Add parameters to the server URL to give your assistant less.</p>
        <p class="setup-step"><strong>Read only:</strong> nothing can be created, changed or deleted.</p>
        <div class="setup-code wrap">
          <code>${url}?read_only=true</code>
          <button class="copy-code" onclick="copyCode(this)">Copy</button>
        </div>
        <p class="setup-step"><strong>Call troubleshooting:</strong> read only, with just the session, diagnostics and analytics tools.</p>
        <div class="setup-code wrap">
          <code>${url}?read_only=true&amp;groups=sessions,diagnostics,analytics</code>
          <button class="copy-code" onclick="copyCode(this)">Copy</button>
        </div>
        <p class="setup-step"><strong>Groups:</strong> ${TOOL_GROUPS.join(", ")}.</p>
        <p class="setup-note">In a terminal, put quotes around the URL. The limits guard against mistakes by the assistant; they don't reduce the rights of the account you sign in with. <a href="https://github.com/digitalsamba/embedded-api-mcp-server#limiting-tools">More details</a></p>
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <div class="card-icon"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 7v14"/><path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z"/></svg></div>
        <h2>Resources</h2>
      </div>
      <div class="card-body">
        <div class="quick-links">
          <a href="https://developer.digitalsamba.com" class="quick-link primary">API Docs</a>
          <a href="https://www.digitalsamba.com/blog/introducing-digitalsamba-embedded-api-mcp-server" class="quick-link">Introduction</a>
          <a href="https://www.digitalsamba.com/blog/webrtc-call-diagnostics-debug-video-call-ai-agent" class="quick-link">Troubleshooting Calls</a>
          <a href="${REPO_URL}" class="quick-link">GitHub</a>
          <a href="mailto:support@digitalsamba.com" class="quick-link">Contact Support</a>
        </div>
      </div>
    </div>
  </div>

  <div class="footer">
    &copy; ${new Date().getFullYear()} <a href="https://digitalsamba.com">Digital Samba</a> · Model Context Protocol Server
  </div>

  <script>
    function toggleAccordion(button) {
      const content = button.nextElementSibling;
      const isExpanded = button.getAttribute('aria-expanded') === 'true';

      // Close all other accordions
      document.querySelectorAll('.accordion-header').forEach(header => {
        header.setAttribute('aria-expanded', 'false');
        header.nextElementSibling.classList.remove('open');
      });

      // Toggle this one
      if (!isExpanded) {
        button.setAttribute('aria-expanded', 'true');
        content.classList.add('open');
      }
    }

    function copyCode(button) {
      const code = button.previousElementSibling.textContent;
      navigator.clipboard.writeText(code);
      button.textContent = 'Copied!';
      setTimeout(() => button.textContent = 'Copy', 2000);
    }
  </script>
</body>
</html>`;
}

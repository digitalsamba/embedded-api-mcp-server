/**
 * Server instructions sent on initialize, and tool wording that tool search
 * ranks on (#118).
 *
 * @group unit
 */

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createServer } from '../../src/server';
import { MAX_INSTRUCTIONS_LENGTH } from '../../src/server-instructions';
import { parseToolAccess, TOOL_GROUPS } from '../../src/tool-access';

// version.ts reads import.meta, which this Jest setup cannot load.
jest.mock('../../src/version', () => ({
  VERSION: '0.0.0-test',
  VERSION_INFO: { version: '0.0.0-test' },
  PACKAGE_NAME: 'test',
  BUILD_TIME: '',
  GIT_COMMIT: '',
  GIT_REF: '',
  COMMITS_AHEAD: 0,
  getDisplayVersion: () => '0.0.0-test',
  isDevBuild: () => false,
}));

jest.mock('../../src/logger', () => ({
  __esModule: true,
  default: { debug: jest.fn(), error: jest.fn(), info: jest.fn(), warn: jest.fn() },
}));

/** What a client receives when it connects with this query string. */
async function connect(query: string) {
  const access = parseToolAccess(new URLSearchParams(query));
  const server = createServer({ apiKey: 'test-key', access });
  const client = new Client({ name: 'test', version: '1' });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
  const { tools } = await client.listTools();
  const instructions = client.getInstructions() ?? '';
  await client.close();
  return { tools, instructions, names: new Set(tools.map((t) => t.name)) };
}

describe('server instructions', () => {
  let allNames: string[];

  beforeAll(async () => {
    allNames = [...(await connect('')).names];
  });

  it('are sent, within the length limit, and say nothing about limits by default', async () => {
    const { instructions } = await connect('');
    expect(instructions).toMatch(/^Use these tools for the user's Digital Samba video calls/);
    expect(instructions.length).toBeLessThanOrEqual(MAX_INSTRUCTIONS_LENGTH);
    expect(instructions).toContain('get-session-diagnostics');
    expect(instructions).toMatch(/Deleting is permanent/);
    expect(instructions).not.toContain('This connection');
  });

  it.each([
    'read_only=true',
    'read_only=true&groups=sessions,diagnostics,analytics',
    ...TOOL_GROUPS.map((group) => `groups=${group}`),
  ])('%s: names only tools the connection has', async (query) => {
    const { instructions, names } = await connect(query);
    const words = new Set(instructions.match(/[a-z]+(?:-[a-z]+)+/g) ?? []);
    const mentioned = allNames.filter((name) => words.has(name));
    expect(mentioned.filter((name) => !names.has(name))).toEqual([]);
    expect(instructions.length).toBeLessThanOrEqual(MAX_INSTRUCTIONS_LENGTH);
  });

  it('describe the limits of the connection, and only the topics it covers', async () => {
    const { instructions } = await connect('read_only=true&groups=polls');
    expect(instructions).toContain('is read-only and only has these tool groups: polls');
    expect(instructions).not.toContain('webhooks');
    expect(instructions).not.toMatch(/Deleting/);
  });
});

describe('tool descriptions', () => {
  it('do not send the assistant to a resource, which many clients cannot read', async () => {
    const { tools } = await connect('');
    const bad = tools.filter((t) => /resource instead|- TOOL\]/.test(t.description ?? ''));
    expect(bad.map((t) => t.name)).toEqual([]);
  });
});

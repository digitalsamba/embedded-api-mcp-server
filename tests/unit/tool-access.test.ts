/**
 * Per-connection limits: read-only mode and tool groups (#109).
 *
 * @group unit
 */

import { readFileSync } from 'fs';
import { join } from 'path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createServer } from '../../src/server';
import { parseToolAccess, TOOL_GROUPS, ToolAccess } from '../../src/tool-access';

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

const parse = (query: string) => parseToolAccess(new URLSearchParams(query));

describe('parseToolAccess', () => {
  it('gives full access without parameters, and ignores unrelated ones', () => {
    expect(parse('')).toEqual({ readOnly: false });
    expect(parse('utm_source=x')).toEqual({ readOnly: false });
    expect(parse('read_only=false')).toEqual({ readOnly: false });
  });

  it.each(['read_only=true', 'read_only=1', 'readonly=TRUE', 'readOnly=true', 'read-only=true'])(
    '%s is read-only',
    (query) => expect(parse(query).readOnly).toBe(true),
  );

  it.each(['groups=rooms,bans', 'groups=Rooms,%20bans,', 'groups=rooms&groups=bans', 'group=bans,rooms'])(
    '%s selects both groups',
    (query) => expect(parse(query).groups).toEqual(['rooms', 'bans']),
  );

  it('takes the stricter value when read_only is given twice', () => {
    expect(parse('read_only=false&read_only=true').readOnly).toBe(true);
  });

  it.each(['read_only=yes', 'read_only=', 'groups=', 'groups=,', 'groups=room', 'groups=rooms,nope'])(
    'refuses %s instead of giving full access',
    (query) => expect(() => parse(query)).toThrow(/Invalid (read_only|groups) value/),
  );
});

describe('limited connections', () => {
  const realFetch = global.fetch;
  const realKey = process.env.DIGITAL_SAMBA_DEVELOPER_KEY;
  let fetchMock: jest.Mock;
  const open: { close: () => Promise<void> }[] = [];

  beforeEach(() => {
    process.env.DIGITAL_SAMBA_DEVELOPER_KEY = 'test-api-key';
    fetchMock = jest.fn(
      async () =>
        new Response(JSON.stringify({ data: [], total_count: 0 }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
    );
    global.fetch = fetchMock as any;
  });

  afterEach(async () => {
    global.fetch = realFetch;
    if (realKey === undefined) delete process.env.DIGITAL_SAMBA_DEVELOPER_KEY;
    else process.env.DIGITAL_SAMBA_DEVELOPER_KEY = realKey;
    await Promise.all(open.splice(0).map((c) => c.close()));
  });

  async function connect(access?: ToolAccess): Promise<Client> {
    const server = createServer({
      apiKey: 'test-api-key',
      apiUrl: 'https://api.test.invalid/api/v1',
      access,
    });
    const client = new Client({ name: 'access-test', version: '0.0.0' });
    const [a, b] = InMemoryTransport.createLinkedPair();
    await server.connect(b);
    await client.connect(a);
    open.push(client, server);
    return client;
  }

  const toolNames = async (c: Client) => (await c.listTools()).tools.map((t) => t.name);
  const uris = async (c: Client) => (await c.listResources()).resources.map((r) => r.uri);

  it('the groups together hold every tool and resource exactly once', async () => {
    const full = await connect();
    const perGroup = await Promise.all(
      TOOL_GROUPS.map((g) => connect({ readOnly: false, groups: [g] })),
    );
    const tools = (await Promise.all(perGroup.map(toolNames))).flat();
    const resources = (await Promise.all(perGroup.map(uris))).flat();
    expect(tools).toEqual(await toolNames(full));
    expect(resources.sort()).toEqual((await uris(full)).sort());
  });

  it('read-only lists no tool that can change something', async () => {
    const { tools } = await (await connect({ readOnly: true })).listTools();
    expect(tools.length).toBeGreaterThan(50);
    expect(tools.filter((t) => !t.annotations?.readOnlyHint)).toEqual([]);
    const names = tools.map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining(['list-rooms', 'search-libraries']));
    for (const name of ['create-room', 'delete-room', 'generate-token', 'get-session-summary']) {
      expect(names).not.toContain(name);
    }
  });

  it('every tool offered in read-only mode only calls GET endpoints', async () => {
    const manifest = JSON.parse(
      readFileSync(join(__dirname, '..', '..', 'api-coverage.json'), 'utf8'),
    );
    const names = await toolNames(await connect({ readOnly: true }));
    const writers = Object.entries<{ tools?: string[] }>(manifest.operations)
      .filter(([key]) => !key.startsWith('GET '))
      .flatMap(([, entry]) => entry.tools ?? []);
    expect(names.filter((n) => writers.includes(n))).toEqual([]);
  });

  it('refuses a hidden write tool without calling the API', async () => {
    const client = await connect({ readOnly: true });
    await expect(
      client.callTool({ name: 'delete-room', arguments: { room_id: 'r1' } }),
    ).rejects.toThrow(/delete-room is not available on this connection: it is read-only/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refuses an unlisted name that the dispatcher would match on part of', async () => {
    const client = await connect({ readOnly: true });
    await expect(client.callTool({ name: 'x-delete-poll', arguments: {} })).rejects.toThrow(
      /Unknown tool/,
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refuses tools and resources outside the groups, and allows those inside', async () => {
    const client = await connect({ readOnly: false, groups: ['sessions'] });
    await expect(client.callTool({ name: 'list-rooms', arguments: {} })).rejects.toThrow(
      /only has these tool groups: sessions \(this needs "rooms"\)/,
    );
    // Room-scoped, but served by the sessions and bans modules
    await expect(
      client.readResource({ uri: 'digitalsamba://rooms/r1/bans' }),
    ).rejects.toThrow(/needs "bans"/);
    expect(fetchMock).not.toHaveBeenCalled();

    await client.callTool({ name: 'list-sessions', arguments: {} });
    await client.readResource({ uri: 'digitalsamba://rooms/r1/sessions' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

// SPDX-License-Identifier: Apache-2.0
// The MAIN-world bridge puts the registering script's origin on a tool and reports the hosts of
// other scripts; the isolated relay passes both on. A page with no WebMCP interface is not an error.
import { describe, expect, it } from 'vitest';
import { startIsolatedRelay } from '../../src/adapters/page-bridge-isolated';
import { startMainBridge } from '../../src/adapters/page-bridge-main';
import { SOURCES_KEY } from '../../src/adapters/script-source';
import type { ModelContextLike } from '../../src/adapters/webmcp-reader';
import { FakeContentRuntime, FakeModelContext, FakeWindow, settle } from './bridge-bus';

const ORIGIN = 'https://node.example';
const CHANNEL = 'c0ffee00-1234-4abc-8def-0123456789ab';
const TOOLS = [
  { name: 'own', description: 'd', annotations: { readOnlyHint: true } },
  { name: 'lib', description: 'd', annotations: { readOnlyHint: true } },
  { name: 'unknown', description: 'd', annotations: { readOnlyHint: true } },
];

/** What the recorder holds: [name, origin, signature of the description]. */
function record(win: FakeWindow, pairs: unknown[]): void {
  const rows = pairs.map((p) =>
    Array.isArray(p) && p.length === 2 ? [...(p as unknown[]), 'd'] : p,
  );
  Object.defineProperty(win, SOURCES_KEY, { value: { snapshot: () => rows } });
}

async function list(win: FakeWindow): Promise<Record<string, unknown>> {
  win.postMessage(
    { source: 'webaiassist', channel: CHANNEL, message: { type: 'tools/list', id: 'l1' } },
    '*',
  );
  await settle();
  const posted = win.posted as { message?: Record<string, unknown> }[];
  const reply = posted.find((p) => p.message?.type === 'tools/list-result');
  if (!reply?.message) throw new Error('no reply');
  return reply.message;
}

const context = (): ModelContextLike => new FakeModelContext(ORIGIN, TOOLS);

describe('the MAIN bridge and the registering script', () => {
  it('puts the recorded origin on each tool it knows and leaves the others bare', async () => {
    const win = new FakeWindow(ORIGIN);
    record(win, [
      ['own', ORIGIN],
      ['lib', 'https://cdn.example'],
    ]);
    startMainBridge(win, context);
    const tools = (await list(win)).tools as { name: string; scriptOrigin?: string }[];
    expect(tools.map((t) => [t.name, t.scriptOrigin])).toEqual([
      ['own', ORIGIN],
      ['lib', 'https://cdn.example'],
      ['unknown', undefined],
    ]);
  });

  it('works when the early script never ran: no recorded origins', async () => {
    const win = new FakeWindow(ORIGIN);
    startMainBridge(win, context);
    const reply = await list(win);
    expect((reply.tools as object[]).every((t) => !('scriptOrigin' in t))).toBe(true);
    expect(reply).not.toHaveProperty('scriptHosts');
  });

  it('drops forged records: a bad origin, a name that is not a tool', async () => {
    const win = new FakeWindow(ORIGIN);
    record(win, [
      ['own', 'javascript:alert(1)'],
      ['lib', 'https://a.example/path'],
      ['ghost', 'https://cdn.example'],
    ]);
    startMainBridge(win, context);
    const tools = (await list(win)).tools as { scriptOrigin?: string }[];
    expect(tools.some((t) => t.scriptOrigin !== undefined)).toBe(false);
  });

  it('does not use a record made for another definition of the same name (stale)', async () => {
    const win = new FakeWindow(ORIGIN);
    record(win, [['lib', 'https://cdn.example', 'an older description']]);
    startMainBridge(win, context);
    const tools = (await list(win)).tools as { scriptOrigin?: string }[];
    expect(tools.some((t) => t.scriptOrigin !== undefined)).toBe(false);
  });

  it('does not break when the record itself throws', async () => {
    const win = new FakeWindow(ORIGIN);
    Object.defineProperty(win, SOURCES_KEY, {
      value: {
        snapshot: () => {
          throw new Error('boom');
        },
      },
    });
    startMainBridge(win, context);
    expect((await list(win)).ok).toBe(true);
  });

  it('reports the other script hosts it is given, only when there are some', async () => {
    const win = new FakeWindow(ORIGIN);
    startMainBridge(win, context, {
      otherScripts: () => ({ hosts: ['cdn.example', 'stats.example'], count: 2 }),
    });
    expect(await list(win)).toMatchObject({
      scriptHosts: ['cdn.example', 'stats.example'],
      scriptHostCount: 2,
    });
    const none = new FakeWindow(ORIGIN);
    startMainBridge(none, context, { otherScripts: () => ({ hosts: [], count: 0 }) });
    expect(await list(none)).not.toHaveProperty('scriptHosts');
  });

  it('still lists tools when reading the scripts throws', async () => {
    const win = new FakeWindow(ORIGIN);
    startMainBridge(win, context, {
      otherScripts: () => {
        throw new Error('boom');
      },
    });
    const reply = await list(win);
    expect(reply.ok).toBe(true);
    expect(reply).not.toHaveProperty('scriptHosts');
  });

  it('with no document.modelContext at all: no tools, webmcp false, no error, hosts still reported', async () => {
    const win = new FakeWindow(ORIGIN);
    startMainBridge(win, () => undefined, {
      otherScripts: () => ({ hosts: ['cdn.example'], count: 1 }),
    });
    const reply = await list(win);
    expect(reply).toMatchObject({
      ok: true,
      tools: [],
      webmcp: false,
      scriptHosts: ['cdn.example'],
    });
  });
});

describe('the isolated relay passes the fields on', () => {
  it("forwards scriptHosts, scriptHostCount and each tool's scriptOrigin, checked by the schema", async () => {
    const win = new FakeWindow(ORIGIN);
    const runtime = new FakeContentRuntime();
    record(win, [['lib', 'https://cdn.example']]);
    startMainBridge(win, context, { otherScripts: () => ({ hosts: ['cdn.example'], count: 1 }) });
    startIsolatedRelay({
      win,
      runtime,
      channel: CHANNEL,
      newId: () => 'p1',
      location: { origin: ORIGIN },
      hasLinkset: () => false,
    });
    const reply = (await runtime.deliver({ type: 'tools/list', id: 'a' })) as Record<
      string,
      unknown
    >;
    expect(reply).toMatchObject({ ok: true, scriptHosts: ['cdn.example'], scriptHostCount: 1 });
    const tools = reply.tools as { name: string; scriptOrigin?: string }[];
    expect(tools.find((t) => t.name === 'lib')?.scriptOrigin).toBe('https://cdn.example');
  });
});

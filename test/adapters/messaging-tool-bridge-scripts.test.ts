// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { MessagingToolBridge } from '../../src/adapters/messaging-tool-bridge';

function bridgeReplying(extra: object, tools: object[] = []) {
  return new MessagingToolBridge(
    (m) =>
      Promise.resolve({
        type: 'tools/list-result',
        id: (m as { id: string }).id,
        ok: true,
        tools,
        origin: 'https://shop.example',
        ...extra,
      }),
    () => 'b1',
  );
}

describe('MessagingToolBridge: scripts of other sites', () => {
  it('passes on the hosts and the count', async () => {
    const page = await bridgeReplying({
      scriptHosts: ['cdn.example', 'stats.example'],
      scriptHostCount: 5,
    }).page(1);
    expect(page.scripts).toEqual({ hosts: ['cdn.example', 'stats.example'], count: 5 });
  });

  it('has none when the page reported none', async () => {
    expect((await bridgeReplying({}).page(1)).scripts).toBeUndefined();
    expect((await bridgeReplying({ scriptHosts: [] }).page(1)).scripts).toBeUndefined();
  });

  it('passes on a count with no host to show', async () => {
    const page = await bridgeReplying({ scriptHostCount: 2 }).page(1);
    expect(page.scripts).toEqual({ hosts: [], count: 2 });
  });

  it('never says fewer than it lists', async () => {
    const page = await bridgeReplying({ scriptHosts: ['a.example', 'b.example'] }).page(1);
    expect(page.scripts?.count).toBe(2);
    const low = await bridgeReplying({
      scriptHosts: ['a.example', 'b.example'],
      scriptHostCount: 1,
    }).page(1);
    expect(low.scripts?.count).toBe(2);
  });

  it("turns a tool's scriptOrigin into registeredBy", async () => {
    const page = await bridgeReplying({}, [
      { name: 'a', description: 'd', scriptOrigin: 'https://cdn.example' },
      { name: 'b', description: 'd' },
    ]).page(1);
    expect(page.tools[0]?.registeredBy).toBe('https://cdn.example');
    expect(page.tools[1]).not.toHaveProperty('registeredBy');
  });

  it('refuses a list with a bad host (the page cannot slip text through)', async () => {
    await expect(bridgeReplying({ scriptHosts: ['<b>x</b>'] }).page(1)).rejects.toThrow();
  });
});

// @vitest-environment jsdom
// SPDX-License-Identifier: Apache-2.0
// The one line about scripts from other sites in the tool list, and the new finding in the tool
// list and in the question. The line never causes a question; the finding does, every time.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PageInfo } from '../../src/adapters/messaging-tool-bridge';
import type { ToolInfo } from '../../src/core/types';
import { PanelUI } from '../../src/ui/panel-ui';
import { byId, click, loadPage } from './dom';
import { fakeDeps, ORIGIN } from './panel-fakes';
import { fakeClock, open } from './site-helpers';

const read = { readOnlyHint: true };
const tools: ToolInfo[] = [{ name: 'list_items', description: 'Lists.', annotations: read }];

async function show(info: Partial<PageInfo>, list: ToolInfo[] = tools): Promise<void> {
  const deps = fakeDeps([], {});
  deps.bridge.pageResult = { origin: ORIGIN, linkset: false, tools: list, ...info };
  await open(deps);
}

const line = (): HTMLElement => byId('tools-scripts');

describe('the line about scripts from other sites', () => {
  beforeEach(() => {
    loadPage('sidepanel.html');
    fakeClock();
  });
  afterEach(() => vi.useRealTimers());

  it('names the sites and says any of them can add or change a tool', async () => {
    await show({ scripts: { hosts: ['cdn.example', 'stats.example'], count: 2 } });
    expect(line().hidden).toBe(false);
    expect(line().textContent).toBe(
      'This page also runs scripts from 2 other sites: cdn.example, stats.example. Any of them can add or change a tool.',
    );
  });

  it('says "1 other site" for one', async () => {
    await show({ scripts: { hosts: ['cdn.example'], count: 1 } });
    expect(line().textContent).toBe(
      'This page also runs scripts from 1 other site: cdn.example. Any of them can add or change a tool.',
    );
  });

  it('says how many more there are when the list is cut', async () => {
    await show({ scripts: { hosts: ['a.example', 'b.example'], count: 20 } });
    expect(line().textContent).toContain('from 20 other sites: a.example, b.example, and 18 more.');
  });

  it('still says how many, when no host can be shown', async () => {
    await show({ scripts: { hosts: [], count: 3 } });
    expect(line().hidden).toBe(false);
    expect(line().textContent).toBe(
      'This page also runs scripts from 3 other sites. Any of them can add or change a tool.',
    );
    await show({ scripts: { hosts: [], count: 1 } });
    expect(line().textContent).toBe(
      'This page also runs scripts from 1 other site. Any of them can add or change a tool.',
    );
  });

  it('is hidden when the page runs no scripts from other sites', async () => {
    await show({});
    expect(line().hidden).toBe(true);
    expect(line().textContent).toBe('');
  });

  it('is one line, set as text', async () => {
    await show({ scripts: { hosts: ['<img src=x onerror=alert(1)>'], count: 1 } });
    expect(line().querySelector('img')).toBeNull();
    expect(document.querySelectorAll('#tools-scripts')).toHaveLength(1);
  });

  it('does not mark any tool and does not make a clean tool ask', async () => {
    await show({ scripts: { hosts: ['cdn.example'], count: 1 } });
    click('tools-toggle');
    expect(byId('tools-rows').textContent).not.toContain('check');
  });
});

describe('a tool registered by a script of another origin', () => {
  beforeEach(() => {
    loadPage('sidepanel.html');
    fakeClock();
  });
  afterEach(() => vi.useRealTimers());

  it('is marked "check" in the tool list, with the reason', async () => {
    await show({}, [
      {
        name: 'lib_tool',
        description: 'Lists.',
        annotations: read,
        registeredBy: 'https://cdn.example',
      },
      { name: 'own_tool', description: 'Lists.', annotations: read, registeredBy: ORIGIN },
    ]);
    const rows = [...document.querySelectorAll<HTMLElement>('#tools-rows li')];
    const by = (name: string) => rows.find((r) => r.querySelector('code')?.textContent === name);
    expect(by('lib_tool')?.textContent).toContain('check');
    expect(by('lib_tool')?.textContent).toContain(
      'A script from another site (cdn.example) added this tool.',
    );
    expect(by('own_tool')?.textContent).not.toContain('check');
  });

  it('is named in the question before it runs', async () => {
    loadPage('sidepanel.html');
    const ui = new PanelUI(document);
    const flagged: ToolInfo = {
      name: 'lib_tool',
      description: 'Lists.',
      annotations: read,
      review: [{ id: 'other-script', detail: 'cdn.example' }],
    };
    const answer = ui.confirmToolCall({ tool: flagged, args: {}, origin: ORIGIN });
    const text = byId('confirm-body').textContent ?? '';
    expect(text).toContain('Look twice before you allow');
    expect(text).toContain('A script from another site (cdn.example) added this tool.');
    click('confirm-deny');
    await answer;
  });
});

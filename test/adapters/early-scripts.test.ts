// SPDX-License-Identifier: Apache-2.0
// The early script on allowed sites: registered for each allowed site the extension has host
// access to, in both cases (the browser has WebMCP or lacks it), taken away when the site is not
// allowed any more, and never next to the compat script of the same site.
import { describe, expect, it } from 'vitest';
import {
  EARLY_FILE,
  earlyScriptId,
  dropEarlyScripts,
  syncEarlyScripts,
  type EarlyDeps,
  type EarlyScript,
} from '../../src/adapters/early-scripts';

class Fake implements EarlyDeps {
  registeredIds: string[];
  readonly registered: EarlyScript[] = [];
  readonly unregistered: string[][] = [];
  constructor(
    existing: string[] = [],
    private readonly access: string[] = ['https://a.example/*', 'https://b.example/*'],
    private readonly failRegister = false,
  ) {
    this.registeredIds = existing;
  }
  listIds(): Promise<string[]> {
    return Promise.resolve(this.registeredIds);
  }
  register(script: EarlyScript): Promise<void> {
    if (this.failRegister) return Promise.reject(new Error('refused'));
    this.registered.push(script);
    this.registeredIds.push(script.id);
    return Promise.resolve();
  }
  unregister(ids: string[]): Promise<void> {
    this.unregistered.push(ids);
    this.registeredIds = this.registeredIds.filter((id) => !ids.includes(id));
    return Promise.resolve();
  }
  hasAccess(pattern: string): Promise<boolean> {
    return Promise.resolve(this.access.includes(pattern));
  }
}

describe('syncEarlyScripts', () => {
  it('registers the recorder at document start, in the page world, for an allowed site with access', async () => {
    const deps = new Fake();
    await syncEarlyScripts(deps, ['https://a.example'], []);
    expect(deps.registered).toEqual([
      {
        id: earlyScriptId('https://a.example'),
        matches: ['https://a.example/*'],
        js: [EARLY_FILE],
        world: 'MAIN',
        runAt: 'document_start',
        allFrames: false,
        persistAcrossSessions: true,
      },
    ]);
  });

  it('does not depend on whether the browser has WebMCP: the script is the same file either way', async () => {
    const deps = new Fake();
    await syncEarlyScripts(deps, ['https://a.example', 'https://b.example'], []);
    expect(deps.registered.map((s) => s.js)).toEqual([[EARLY_FILE], [EARLY_FILE]]);
  });

  it('leaves a site alone when the extension has no host access (the toolbar click alone)', async () => {
    const deps = new Fake();
    await syncEarlyScripts(deps, ['https://c.example'], []);
    expect(deps.registered).toEqual([]);
  });

  it('registers a pattern the manifest itself requires', async () => {
    const deps = new Fake([], ['http://127.0.0.1/*']);
    await syncEarlyScripts(deps, [], ['http://127.0.0.1/*']);
    expect(deps.registered.map((s) => s.matches)).toEqual([['http://127.0.0.1/*']]);
  });

  it('does not register twice', async () => {
    const deps = new Fake([earlyScriptId('https://a.example')]);
    await syncEarlyScripts(deps, ['https://a.example'], []);
    expect(deps.registered).toEqual([]);
  });

  it('takes the script away from a site that is no longer allowed, and touches nothing else', async () => {
    const deps = new Fake([
      earlyScriptId('https://a.example'),
      'compat-https___z_example',
      'other',
    ]);
    await syncEarlyScripts(deps, [], []);
    expect(deps.unregistered).toEqual([[earlyScriptId('https://a.example')]]);
    expect(deps.registeredIds).toEqual(['compat-https___z_example', 'other']);
  });

  it('skips a site whose compat script (it carries the recorder) is registered, and drops its own', async () => {
    const deps = new Fake([earlyScriptId('https://a.example'), 'compat-https___a_example']);
    await syncEarlyScripts(deps, ['https://a.example', 'https://b.example'], []);
    expect(deps.unregistered).toEqual([[earlyScriptId('https://a.example')]]);
    expect(deps.registered.map((s) => s.matches)).toEqual([['https://b.example/*']]);
  });

  it('ignores an origin that is not a plain http(s) origin', async () => {
    const deps = new Fake(['x'], ['*://*/*']);
    await syncEarlyScripts(
      deps,
      ['chrome://settings', 'https://*.example', 'https://a.example/x'],
      [],
    );
    expect(deps.registered).toEqual([]);
  });

  it('one failing site does not stop the others, and the failure is reported', async () => {
    const deps = new Fake();
    const bad = deps.register.bind(deps);
    deps.register = (script) =>
      script.matches[0]?.includes('a.example') ? Promise.reject(new Error('refused')) : bad(script);
    const failures = await syncEarlyScripts(deps, ['https://a.example', 'https://b.example'], []);
    expect(deps.registered.map((s) => s.matches[0])).toEqual(['https://b.example/*']);
    expect(failures).toHaveLength(1);
  });
});

describe('dropEarlyScripts', () => {
  it('removes every early script and nothing else (after an update the next sync registers them again)', async () => {
    const deps = new Fake([
      earlyScriptId('https://a.example'),
      earlyScriptId('x'),
      'compat-https___z',
      'o',
    ]);
    await dropEarlyScripts(deps);
    expect(deps.registeredIds).toEqual(['compat-https___z', 'o']);
    await dropEarlyScripts(deps);
    expect(deps.unregistered).toHaveLength(1);
  });
});

// SPDX-License-Identifier: Apache-2.0
// The service-worker wiring of the early script, with a stand-in for the browser's API: the
// registered scripts follow the allowed sites and the granted host access, and an update of the
// extension takes every script away and registers it again from the new version's files.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { startEarlyScripts } from '../../src/entries/shared/early-wiring';

type Listener = (...args: unknown[]) => void;

/** A stand-in for the parts of `chrome` the wiring uses; `log` keeps what was registered and removed. */
function fakeChrome(state: { allowed: string[]; access: boolean }) {
  const registered = new Map<string, unknown>();
  const log: string[] = [];
  const listeners: Record<'installed' | 'storage' | 'added' | 'removed', Listener[]> = {
    installed: [],
    storage: [],
    added: [],
    removed: [],
  };
  const on = (list: Listener[]) => ({ addListener: (f: Listener) => list.push(f) });
  vi.stubGlobal('chrome', {
    runtime: {
      getManifest: () => ({ host_permissions: [] }),
      onInstalled: on(listeners.installed),
    },
    storage: {
      local: { get: () => Promise.resolve({ allowedOrigins: state.allowed }) },
      onChanged: on(listeners.storage),
    },
    permissions: {
      contains: () => Promise.resolve(state.access),
      onAdded: on(listeners.added),
      onRemoved: on(listeners.removed),
    },
    scripting: {
      getRegisteredContentScripts: () =>
        Promise.resolve([...registered.keys()].map((id) => ({ id }))),
      registerContentScripts: (scripts: { id: string }[]) => {
        for (const script of scripts) {
          registered.set(script.id, script);
          log.push(`register ${script.id}`);
        }
        return Promise.resolve();
      },
      unregisterContentScripts: ({ ids }: { ids: string[] }) => {
        for (const id of ids) {
          registered.delete(id);
          log.push(`unregister ${id}`);
        }
        return Promise.resolve();
      },
    },
  });
  return { registered, log, listeners };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
const fire = (list: Listener[], ...args: unknown[]) => list.forEach((f) => f(...args));

afterEach(() => vi.unstubAllGlobals());

describe('the wiring of the early script', () => {
  it('registers the script for an allowed site when the worker starts', async () => {
    const browser = fakeChrome({ allowed: ['https://a.example'], access: true });
    startEarlyScripts();
    await settle();
    expect(browser.registered.size).toBe(1);
  });

  it('takes the script away when the site leaves the allowed list, and registers it again when it returns', async () => {
    const state = { allowed: ['https://a.example'], access: true };
    const browser = fakeChrome(state);
    startEarlyScripts();
    await settle();
    state.allowed = [];
    fire(browser.listeners.storage, { allowedOrigins: {} }, 'local');
    await settle();
    expect(browser.registered.size).toBe(0);
    state.allowed = ['https://a.example'];
    fire(browser.listeners.storage, { allowedOrigins: {} }, 'local');
    await settle();
    expect(browser.registered.size).toBe(1);
  });

  it('ignores a storage change of another key or another area', async () => {
    const state = { allowed: ['https://a.example'], access: true };
    const browser = fakeChrome(state);
    startEarlyScripts();
    await settle();
    state.allowed = [];
    fire(browser.listeners.storage, { somethingElse: {} }, 'local');
    fire(browser.listeners.storage, { allowedOrigins: {} }, 'sync');
    await settle();
    expect(browser.registered.size).toBe(1);
  });

  it('follows the host access: removed when it is taken away, registered when it is given', async () => {
    const state = { allowed: ['https://a.example'], access: true };
    const browser = fakeChrome(state);
    startEarlyScripts();
    await settle();
    state.access = false;
    fire(browser.listeners.removed);
    await settle();
    expect(browser.registered.size).toBe(0);
    state.access = true;
    fire(browser.listeners.added);
    await settle();
    expect(browser.registered.size).toBe(1);
  });

  it('after an update, removes every script and registers it again; an install does nothing more', async () => {
    const browser = fakeChrome({ allowed: ['https://a.example'], access: true });
    startEarlyScripts();
    await settle();
    browser.log.length = 0;
    fire(browser.listeners.installed, { reason: 'install' });
    await settle();
    expect(browser.log).toEqual([]);
    fire(browser.listeners.installed, { reason: 'update' });
    await settle();
    expect(browser.log.map((line) => line.split(' ')[0])).toEqual(['unregister', 'register']);
    expect(browser.registered.size).toBe(1);
  });
});

// SPDX-License-Identifier: Apache-2.0
// Service-worker wiring for the early script (src/adapters/early-scripts.ts): the registered
// scripts follow the user's allowed sites. It runs when the worker starts and again when the
// allowed list or the granted host access changes. One run at a time; a failure is a warning,
// never an error for the user: the tool list just has no "added by" marks on that site.
import { ALLOWED_SITES_KEY, readAllowedOrigins } from '../../adapters/allowed-sites';
import { dropEarlyScripts, syncEarlyScripts, type EarlyDeps } from '../../adapters/early-scripts';

const deps: EarlyDeps = {
  listIds: async () => (await chrome.scripting.getRegisteredContentScripts()).map((s) => s.id),
  register: (script) => chrome.scripting.registerContentScripts([script]),
  unregister: (ids) => chrome.scripting.unregisterContentScripts({ ids }),
  hasAccess: (pattern) => chrome.permissions.contains({ origins: [pattern] }),
};

async function run(): Promise<void> {
  const manifest = chrome.runtime.getManifest() as { host_permissions?: string[] };
  const origins = await readAllowedOrigins(chrome.storage.local);
  const failures = await syncEarlyScripts(deps, origins, manifest.host_permissions ?? []);
  for (const failure of failures) console.warn('WebAIAssist: early script', failure);
}

export function startEarlyScripts(): void {
  let queue: Promise<void> = Promise.resolve();
  const again = (): void => {
    queue = queue.then(run).catch((error: unknown) => {
      console.warn('WebAIAssist: could not update the early scripts', error);
    });
  };
  again();
  // After an update the registered scripts are made again from the new version's files.
  chrome.runtime.onInstalled.addListener((details) => {
    if (details.reason !== 'update') return;
    queue = queue.then(() => dropEarlyScripts(deps)).catch(() => undefined);
    again();
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && ALLOWED_SITES_KEY in changes) again();
  });
  chrome.permissions.onAdded.addListener(again);
  chrome.permissions.onRemoved.addListener(again);
}

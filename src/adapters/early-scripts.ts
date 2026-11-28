// SPDX-License-Identifier: Apache-2.0
// The early script. On a site the user allowed (and where the extension has host access), the
// service worker registers one small script for the page's own JavaScript world at document
// start, before the page's scripts. It wraps `registerTool` and keeps, for each tool name, the
// origin of the script that called it (script-source.ts). It runs whether the browser has WebMCP
// or not; where the page needs the polyfill (compat mode) the same recorder is part of that script
// (src/entries/webmcp-polyfill.ts), so a site never gets both. It uses no new permission:
// `scripting` and the optional host access are in the manifest already.
// A site the user allowed only through the toolbar button has no host access and no early script.
import { sitePattern } from './compat-mode';

export const EARLY_FILE = 'content-early.js';
export const EARLY_ID_PREFIX = 'early-';
const COMPAT_ID_PREFIX = 'compat-';

export interface EarlyScript {
  readonly id: string;
  readonly matches: string[];
  readonly js: string[];
  readonly world: 'MAIN';
  readonly runAt: 'document_start';
  readonly allFrames: false;
  readonly persistAcrossSessions: true;
}

export interface EarlyDeps {
  /** The ids of every content script this extension has registered. */
  listIds(): Promise<string[]>;
  register(script: EarlyScript): Promise<void>;
  unregister(ids: string[]): Promise<void>;
  /** The extension holds host access for this match pattern. */
  hasAccess(pattern: string): Promise<boolean>;
}

const slug = (text: string): string => text.replace(/[^A-Za-z0-9]/g, '_');

export const earlyScriptId = (origin: string): string => `${EARLY_ID_PREFIX}${slug(origin)}`;

/** `https://a.example` -> `compat-https___a_example`: the id compat mode uses (compat-mode.ts). */
const compatId = (origin: string): string => `${COMPAT_ID_PREFIX}${slug(origin)}`;

interface Wanted {
  readonly id: string;
  readonly pattern: string;
  /** The compat script of this site, if the site has an origin of its own. */
  readonly compat?: string;
}

function fromOrigin(origin: string): Wanted | undefined {
  try {
    return { id: earlyScriptId(origin), pattern: sitePattern(origin), compat: compatId(origin) };
  } catch {
    return undefined;
  }
}

const fromPattern = (pattern: string): Wanted => ({ id: earlyScriptId(pattern), pattern });

/**
 * Makes the registered early scripts match the allowed sites: one for each allowed origin (and
 * each pattern the manifest requires) that has host access and no compat script; none for
 * anything else. Returns the failures, one per script it could not add or remove; a failure
 * never stops the rest.
 */
export async function syncEarlyScripts(
  deps: EarlyDeps,
  origins: readonly string[],
  requiredPatterns: readonly string[],
): Promise<Error[]> {
  const failures: Error[] = [];
  const have = await deps.listIds();
  const wanted: Wanted[] = [
    ...origins.map(fromOrigin).filter((w): w is Wanted => w !== undefined),
    ...requiredPatterns.map(fromPattern),
  ];
  const keep: Wanted[] = [];
  for (const site of wanted) {
    const compat = site.compat !== undefined && have.includes(site.compat);
    if (!compat && (await deps.hasAccess(site.pattern).catch(() => false))) keep.push(site);
  }
  const stale = have.filter(
    (id) => id.startsWith(EARLY_ID_PREFIX) && !keep.some((site) => site.id === id),
  );
  if (stale.length > 0)
    await deps.unregister(stale).catch((e: unknown) => failures.push(asError(e)));
  for (const site of keep.filter((s) => !have.includes(s.id))) {
    const script: EarlyScript = {
      id: site.id,
      matches: [site.pattern],
      js: [EARLY_FILE],
      world: 'MAIN',
      runAt: 'document_start',
      allFrames: false,
      persistAcrossSessions: true,
    };
    await deps.register(script).catch((e: unknown) => failures.push(asError(e)));
  }
  return failures;
}

/** Removes every early script. Run after an update of the extension, so that the next sync
 *  registers each one again with the files of the new version (a renamed file would otherwise
 *  stay registered under its old name). */
export async function dropEarlyScripts(deps: EarlyDeps): Promise<void> {
  const ids = (await deps.listIds()).filter((id) => id.startsWith(EARLY_ID_PREFIX));
  if (ids.length > 0) await deps.unregister(ids);
}

const asError = (value: unknown): Error =>
  value instanceof Error ? value : new Error(String(value));

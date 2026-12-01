// SPDX-License-Identifier: Apache-2.0
// Which other sites the page loaded scripts from. Read from the page's own script elements and
// from the browser's resource timing list (scripts added later show there while its buffer, 250
// entries by default, is not full), so it needs no extra permission. It says nothing about which script added which tool; it only names the
// sites whose scripts run in the page. The list is a hint from the page's own DOM: it is
// bounded and checked here and again in the message schema, and shown as text only.

/** At most this many hosts are reported; the count says how many there are in all. */
export const MAX_HOSTS = 16;
const MAX_COUNT = 10_000;
const ADDRESS_CAP = 4096;
const ENTRY_CAP = 2000;

/** A lower-case host name (underscore allowed), an IPv6 address in brackets, with an optional port. */
export const HOST_PATTERN =
  /^(?:[a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9_])?(?:\.[a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9_])?)*|\[[0-9a-f:.]{2,45}\])(?::\d{1,5})?$/;

export interface ScriptSources {
  readonly origin: string;
  readonly scripts?: Iterable<{ readonly src?: unknown } | null | undefined>;
  readonly entries?: Iterable<
    { readonly name?: unknown; readonly initiatorType?: unknown } | null | undefined
  >;
}

export interface OtherScripts {
  readonly hosts: string[];
  readonly count: number;
}

/** The host of an address of another origin, with a flag for whether it may be shown. A host that
 *  is not a plain name (user name in the address, a character the pattern lacks) is still a site
 *  whose script runs, so it is counted; it is not shown. One trailing dot is taken off. */
function hostOfOther(address: unknown, own: string): { host: string; shown: boolean } | undefined {
  if (typeof address !== 'string' || address.length > ADDRESS_CAP) return undefined;
  try {
    const url = new URL(address);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return undefined;
    if (url.origin === own) return undefined;
    const host = url.host.replace(/\.(?=:\d+$|$)/, '');
    const plain = url.username === '' && url.password === '' && HOST_PATTERN.test(host);
    return { host: host.slice(0, 300), shown: plain };
  } catch {
    return undefined;
  }
}

function* addresses(sources: ScriptSources): Generator<unknown> {
  let seen = 0;
  for (const script of sources.scripts ?? []) {
    if (seen++ > ENTRY_CAP) return;
    yield script?.src;
  }
  for (const entry of sources.entries ?? []) {
    if (seen++ > ENTRY_CAP) return;
    if (entry?.initiatorType === 'script') yield entry.name;
  }
}

/** The hosts (at most MAX_HOSTS, each once) of scripts from origins other than the page's, and
 *  how many different hosts there are in all, those that cannot be shown included. */
export function otherScriptHosts(sources: ScriptSources): OtherScripts {
  const all = new Set<string>();
  const shown: string[] = [];
  for (const address of addresses(sources)) {
    const found = hostOfOther(address, sources.origin);
    if (found === undefined || all.has(found.host) || all.size >= MAX_COUNT) continue;
    all.add(found.host);
    if (found.shown && shown.length < MAX_HOSTS) shown.push(found.host);
  }
  return { hosts: shown, count: all.size };
}

/** The fields of a tools/list-result about other scripts, or nothing. A failure of `read` never
 *  stops the tool list. */
export function scriptReport(read: (() => OtherScripts) | undefined): {
  scriptHosts?: string[];
  scriptHostCount?: number;
} {
  try {
    const found = read?.();
    if (!found || found.count <= 0) return {};
    // Hosts that cannot be shown are still counted: the count goes alone when there are none.
    return found.hosts.length === 0
      ? { scriptHostCount: found.count }
      : { scriptHosts: found.hosts, scriptHostCount: found.count };
  } catch {
    return {};
  }
}

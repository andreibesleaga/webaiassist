// SPDX-License-Identifier: Apache-2.0
// ToolBridge adapter for the side panel: lists and calls the tools of a tab through the
// service worker (chrome.runtime.sendMessage), and hears tools/changed from the tab.
// Every reply is checked against its schema before it is used.
import type {
  ToolBridge,
  ToolCallResult,
  ToolListing,
  ToolTarget,
} from '../core/ports/tool-bridge';
import type { CancelSignal, ToolAnnotations, ToolArgs, ToolInfo } from '../core/types';
import type { ToolsListResult, WireTool } from '../protocol/messages';
import { parseMessage } from '../protocol/validate';

export interface PageInfo {
  readonly origin: string;
  readonly linkset: boolean;
  readonly tools: readonly ToolInfo[];
  /** The page has a WebMCP interface, with or without tools; undefined when it did not say. */
  readonly webmcp?: boolean;
  /** Hosts of scripts the page loaded from other origins (at most 16), and how many there are in
   *  all. Page data, shown as text; absent when there are none or the page did not say. */
  readonly scripts?: { readonly hosts: readonly string[]; readonly count: number };
}

export type SendMessage = (message: object) => Promise<unknown>;

const HINTS = ['readOnlyHint', 'consequentialHint', 'untrustedContentHint', 'debugging'] as const;

function toAnnotations(wire: NonNullable<WireTool['annotations']>): ToolAnnotations {
  const out: { -readonly [K in keyof ToolAnnotations]: ToolAnnotations[K] } = {};
  for (const key of HINTS) if (typeof wire[key] === 'boolean') out[key] = wire[key];
  return out;
}

/** WireTool -> ToolInfo, without empty optional fields. */
export function toToolInfo(wire: WireTool): ToolInfo {
  return {
    name: wire.name,
    ...(typeof wire.title === 'string' ? { title: wire.title } : {}),
    description: wire.description,
    ...(wire.inputSchema ? { inputSchema: wire.inputSchema } : {}),
    ...(wire.annotations ? { annotations: toAnnotations(wire.annotations) } : {}),
    ...(wire.form
      ? { form: { autosubmit: wire.form.autosubmit, sensitive: wire.form.sensitive } }
      : {}),
    ...(wire.scriptOrigin ? { registeredBy: wire.scriptOrigin } : {}),
  };
}

/** The call was not sent: Stop was pressed first. */
const STOPPED_TEXT = 'Tool error: stopped before the call was sent.';

const errorText = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/** Listing failed; `origin` is set when the page's site is known (compat mode needs it),
 *  `access` when the service worker could not add the page scripts. */
export class PageError extends Error {
  constructor(
    message: string,
    readonly origin?: string,
    readonly access?: 'denied' | 'restricted',
  ) {
    super(message);
    this.name = 'PageError';
  }
}

function otherScripts(result: ToolsListResult): Pick<PageInfo, 'scripts'> {
  const hosts = result.scriptHosts ?? [];
  const count = Math.max(hosts.length, result.scriptHostCount ?? 0);
  return count === 0 ? {} : { scripts: { hosts, count } };
}

function pageInfo(result: ToolsListResult): PageInfo {
  const error = result.ok ? undefined : (result.error ?? 'The page did not list its tools.');
  if (error !== undefined) throw new PageError(error, result.origin, result.access);
  if (!result.origin)
    throw new PageError('WebAIAssist cannot tell which site this page belongs to.');
  return {
    origin: result.origin,
    linkset: result.linkset === true,
    tools: result.tools.map(toToolInfo),
    ...(result.webmcp === undefined ? {} : { webmcp: result.webmcp }),
    ...otherScripts(result),
  };
}

export class MessagingToolBridge implements ToolBridge {
  private readonly listeners = new Set<(tabId: number) => void>();

  constructor(
    private readonly send: SendMessage,
    private readonly newId: () => string,
  ) {}

  async page(tabId: number): Promise<PageInfo> {
    const id = this.newId();
    const reply = await this.send({ type: 'tools/list', id, tabId });
    const parsed = parseMessage(reply, 'panel');
    if (!parsed.ok || parsed.value.type !== 'tools/list-result' || parsed.value.id !== id) {
      throw new Error('The page gave a tool list WebAIAssist cannot use.');
    }
    return pageInfo(parsed.value);
  }

  async list(tabId: number): Promise<ToolListing> {
    const { origin, tools } = await this.page(tabId);
    return { origin, tools };
  }

  /**
   * The call carries the run's origin; the page script refuses it on any other site. When
   * `signal` aborts (Stop in the panel) while the call runs, the page's tool is told to abort.
   */
  async call(
    target: ToolTarget,
    name: string,
    args: ToolArgs,
    signal?: CancelSignal,
  ): Promise<ToolCallResult> {
    const id = this.newId();
    const { tabId, origin } = target;
    if (signal?.aborted === true) return { ok: false, text: STOPPED_TEXT };
    const stopWatching = this.cancelOnAbort(signal, id, tabId);
    let reply: unknown;
    try {
      reply = await this.send({ type: 'tools/call', id, tabId, origin, name, args });
    } catch (error) {
      return { ok: false, text: `Tool error: ${errorText(error)}` };
    } finally {
      stopWatching();
    }
    const parsed = parseMessage(reply, 'panel');
    if (!parsed.ok || parsed.value.type !== 'tools/call-result' || parsed.value.id !== id) {
      return { ok: false, text: 'Tool error: the page gave an answer WebAIAssist cannot use.' };
    }
    return { ok: parsed.value.ok, text: parsed.value.text };
  }

  /** Sends tools/cancel for call `id` when the signal aborts; returns a function that stops watching. */
  private cancelOnAbort(signal: CancelSignal | undefined, id: string, tabId: number): () => void {
    const target = signal as Partial<EventTarget> | undefined;
    if (typeof target?.addEventListener !== 'function') return () => undefined;
    const send = (): void =>
      void this.send({ type: 'tools/cancel', id, tabId }).catch(() => undefined);
    target.addEventListener('abort', send, { once: true });
    return () => target.removeEventListener?.('abort', send);
  }

  onChange(listener: (tabId: number) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Feed chrome.runtime.onMessage here: a tools/changed notice, accepted only from the
   *  top frame of a tab, tells the listeners. */
  notify(
    raw: unknown,
    sender: { readonly tab?: { readonly id?: number }; readonly frameId?: number },
  ): void {
    const tabId = sender.tab?.id;
    if (typeof tabId !== 'number' || sender.frameId !== 0) return;
    const parsed = parseMessage(raw, 'content');
    if (!parsed.ok || parsed.value.type !== 'tools/changed') return;
    this.listeners.forEach((listener) => listener(tabId));
  }
}

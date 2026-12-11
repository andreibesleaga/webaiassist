// SPDX-License-Identifier: Apache-2.0
// One tool call of the agent loop: check the page is still on the run's site and the tool
// is unchanged, ask through the confirmation gate, check again, call, record, fence.
import { mustAsk, sameTool, showedAllFindings } from './gate';
import type { HistorySpan } from './history';
import { listedTools, runBuiltin } from './builtin-step';
import type { ArgsValidator } from './ports/args-validator';
import type { ChatUI } from './ports/chat-ui';
import type { Clock } from './ports/clock';
import type { GraphQuery } from './ports/graph-query';
import type { Memory } from './ports/memory';
import type { ModelRuntime } from './ports/model-runtime';
import type { ToolBridge, ToolCallResult, ToolListing } from './ports/tool-bridge';
import { callKey, type MadeCall } from './repeat';
import { quoteName } from './sanitize';
import { offeredTools } from './tool-offer';
import type { DefinitionLedger } from './tool-review';
import type { CancelSignal, ChatMessage, ToolArgs, ToolInfo } from './types';
import { wrapUntrusted } from './untrusted';

export interface AgentDeps {
  readonly model: ModelRuntime;
  readonly bridge: ToolBridge;
  readonly memory: Memory;
  readonly ui: ChatUI;
  readonly clock: Clock;
  readonly validator: ArgsValidator;
  /** Asked before each tool call, ahead of the question about that call: false when the user
   *  did not allow the tools of this site (site-consent.ts). Absent: the site is allowed. */
  readonly siteGate?: () => Promise<boolean>;
  /** Remembers each tool's first definition on a site, to flag a later change (tool-review.ts). */
  readonly ledger?: DefinitionLedger;
  /** The built-in graph tool (builtin-tools.ts); offered only when the scope says so. */
  readonly builtin?: GraphQuery;
}

/** What one tool step needs: the loop's deps, and no model for a run the user started by hand. */
export type ToolDeps = Omit<AgentDeps, 'model'> & { readonly model?: AgentDeps['model'] };

/** What a tool step needs to know about the run. */
export interface RunScope {
  readonly tabId: number;
  /** The site the run was started on; every listing and call is bound to it. */
  readonly origin: string;
  readonly signal?: CancelSignal;
  readonly confirmEveryCall?: boolean;
  /** The user started this run by hand (panel-manual-run.ts): tools for developers stay in. */
  readonly manual?: boolean;
  /** The panel offers the built-in graph tool on this run. */
  readonly graphQuery?: boolean;
}

export interface LoopState {
  readonly messages: ChatMessage[];
  tools: readonly ToolInfo[];
  steps: number;
  repairUsed: boolean;
  /** Tools the user denied in this run: a retry is refused without asking again. */
  readonly denied: Set<string>;
  /** Calls that ran in this question, by tool and arguments (repeat.ts): none runs twice. */
  readonly made: Map<string, MadeCall>;
  /** Times the model asked for a call that had already run in this question. */
  repeats: number;
  /** Set when the tab left the run's site: the run ends without calling anything. */
  movedTo?: string;
  /** The saved chat's place in `messages` (history.ts trims it to the context window). */
  readonly history: HistorySpan;
  /** The saved chat as it was loaded (newest 200 messages): saved again whole, whatever part of it
   *  the model was given. */
  savedHistory?: readonly ChatMessage[];
  /** Tokens of the largest tool result of this run: room is kept for one more that size. */
  largestResult: number;
  /** Messages of this run that are never saved with the chat (the site facts). */
  readonly transient: Set<ChatMessage>;
  /** The line after the latest tool result (tool-rules.ts, AFTER_RESULT): only the newest stays. */
  reminder?: ChatMessage;
}

export type Call = { readonly tool: ToolInfo; readonly args: ToolArgs };

/** The tab's tools the model may use (tool-offer.ts), with their review, or undefined (and
 *  `state.movedTo` set) when the tab left the site. */
export async function listOnSite(
  deps: ToolDeps,
  scope: RunScope,
  state: Pick<LoopState, 'movedTo'>,
): Promise<ToolListing | undefined> {
  const listing = await deps.bridge.list(scope.tabId);
  if (listing.origin === undefined || listing.origin === scope.origin) {
    const origin = listing.origin ?? scope.origin;
    const options = { ledger: deps.ledger, manual: scope.manual };
    const offered = offeredTools(listing.tools, origin, options);
    return { ...listing, tools: listedTools(deps, scope, offered) };
  }
  state.movedTo = listing.origin;
  return undefined;
}

/** The call is refused: the tool is not what the question showed. */
function refuse(deps: ToolDeps, state: LoopState, name: string, tools: readonly ToolInfo[]) {
  state.tools = tools;
  const text = `The page changed the tool "${quoteName(name)}" after it was listed. The call was refused.`;
  deps.ui.show({ kind: 'error', text });
  state.messages.push({ role: 'tool', content: text });
}

/** What the page lists at the moment of the check: the called tool as it is now, and all its tools. */
interface Fresh {
  readonly tool: ToolInfo;
  readonly tools: readonly ToolInfo[];
}

/**
 * Lists the tools again and gives back the tool as it is now, or undefined (the call is refused)
 * when the tool or the site changed. The question is decided from this fresh tool: one that has a
 * finding now is asked about even if it was listed without one.
 */
async function stillSame(
  deps: ToolDeps,
  scope: RunScope,
  state: LoopState,
  call: Call,
): Promise<Fresh | undefined> {
  const fresh = await listOnSite(deps, scope, state);
  if (!fresh) return undefined;
  const now = fresh.tools.find((t) => t.name === call.tool.name);
  if (now !== undefined && sameTool(call.tool, now)) return { tool: now, tools: fresh.tools };
  refuse(deps, state, call.tool.name, fresh.tools);
  return undefined;
}

/** The check after the question: the tool is still the one shown, and it carries no finding that
 *  the question did not show (one may appear, or replace another, while the user is deciding). */
async function stillSameAfter(deps: ToolDeps, scope: RunScope, state: LoopState, call: Call) {
  const now = await stillSame(deps, scope, state, call);
  if (now === undefined) return false;
  if (showedAllFindings(call.tool, now.tool)) return true;
  refuse(deps, state, call.tool.name, now.tools);
  return false;
}

/** The site question, asked when a tool is first about to be used. */
async function siteOpen(deps: ToolDeps, state: LoopState, call: Call): Promise<boolean> {
  if (!deps.siteGate || (await deps.siteGate())) return true;
  const text = `The user did not allow the tools of this site. "${quoteName(call.tool.name)}" was not run.`;
  state.messages.push({ role: 'tool', content: text });
  return false;
}

/** The confirmation gate; a tool denied once in this run is refused without asking. */
async function allowed(deps: ToolDeps, scope: RunScope, state: LoopState, call: Call) {
  const name = call.tool.name;
  const ask = scope.confirmEveryCall === true || mustAsk(call.tool);
  if (!ask) return true;
  const again = state.denied.has(name);
  if (!again && (await deps.ui.confirmToolCall({ ...call, origin: scope.origin }))) return true;
  state.denied.add(name);
  deps.ui.show({ kind: 'tool-denied', name });
  const quoted = quoteName(name);
  const text = again
    ? `The user already denied "${quoted}" in this question. It was not run.`
    : `The user denied the call to "${quoted}".`;
  state.messages.push({ role: 'tool', content: text });
  return false;
}

async function safeCall(deps: ToolDeps, scope: RunScope, call: Call): Promise<ToolCallResult> {
  const target = { tabId: scope.tabId, origin: scope.origin };
  try {
    return await deps.bridge.call(target, call.tool.name, call.args, scope.signal);
  } catch (error) {
    return {
      ok: false,
      text: `Tool error: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

/** Runs one call through the gates; true when it ran and its result is now in the chat. */
export async function runTool(
  deps: ToolDeps,
  scope: RunScope,
  state: LoopState,
  call: Call,
): Promise<boolean> {
  if (call.tool.builtin === true) {
    // The built-in tool reads the site's graph, so the site question comes first for it too.
    // It is read-only: the per-call question comes only in "ask for every call".
    if (!(await siteOpen(deps, state, call))) return false;
    if (!(await allowed(deps, scope, state, call))) return false;
    return runBuiltin(deps, scope, state, call);
  }
  // Checked before the question and again after it: the page may change the tool, or the
  // tab may leave the site, while the user decides.
  const fresh = await stillSame(deps, scope, state, call);
  if (!fresh) return false;
  const asked: Call = { ...call, tool: fresh.tool };
  if (!(await siteOpen(deps, state, asked))) return false;
  if (!(await allowed(deps, scope, state, asked))) return false;
  if (!(await stillSameAfter(deps, scope, state, asked))) return false;
  const name = call.tool.name;
  deps.ui.show({ kind: 'tool-call', name, args: call.args });
  const result = await safeCall(deps, scope, call);
  await deps.memory.recordToolResult(scope.origin, name, result.ok, deps.clock.nowIso());
  deps.ui.show({ kind: 'tool-result', name, ok: result.ok, text: result.text });
  state.made.set(callKey(name, call.args), { name, text: result.text });
  state.messages.push({ role: 'tool', content: wrapUntrusted(name, result.text) });
  return true;
}

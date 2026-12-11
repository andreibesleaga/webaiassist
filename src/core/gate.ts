// SPDX-License-Identifier: Apache-2.0
// The confirmation gate: which tool calls need the user's Allow, and whether a tool
// still matches what the user and the model saw when it was listed.
import type { ToolFlag, ToolInfo } from './types';

/**
 * Read-only and not consequential: runs without asking.
 * Consequential, not read-only, or no annotations at all: asks every time.
 */
export function needsConfirmation(tool: ToolInfo): boolean {
  const hints = tool.annotations;
  if (!hints || hints.consequentialHint === true) return true;
  return hints.readOnlyHint !== true;
}

/**
 * Asks whatever the mode: the gate above, or a tool the security review flagged (tool-review.ts).
 * A flagged tool is never run without a question, in every confirmation mode.
 */
export function mustAsk(tool: ToolInfo): boolean {
  return needsConfirmation(tool) || (tool.review?.length ?? 0) > 0;
}

/** JSON with object keys sorted at every depth, so two equal values give one string. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (typeof value === 'object' && value !== null) {
    const entries = Object.entries(value as Record<string, unknown>)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`);
    return `{${entries.join(',')}}`;
  }
  return JSON.stringify(value ?? null);
}

/** The definition alone: what the page wrote about the tool, not who registered it. */
const definition = (tool: ToolInfo): unknown[] => [
  tool.name,
  tool.title,
  tool.description,
  tool.inputSchema,
  tool.annotations,
  tool.form,
];

const fingerprint = (tool: ToolInfo): string =>
  canonicalJson([...definition(tool), tool.registeredBy]);

/** True when `current` has the same name, title, description, schema, annotations, form
 *  promise and registering script as `seen`: the question showed all of them. */
export function sameTool(seen: ToolInfo, current: ToolInfo | undefined): boolean {
  return current !== undefined && fingerprint(seen) === fingerprint(current);
}

/** True when `current` has the same definition as `seen`, whoever registered it. The ledger of
 *  "changed since first seen" uses this; the registering script has its own rule (`other-script`)
 *  and is compared by `sameTool` at the call. */
export function sameDefinition(seen: ToolInfo, current: ToolInfo | undefined): boolean {
  return (
    current !== undefined && canonicalJson(definition(seen)) === canonicalJson(definition(current))
  );
}

/** A finding as a question shows it: its kind and the word or name it carries. */
const flagKey = (flag: ToolFlag): string => `${flag.id}\u0000${flag.detail ?? ''}`;

/** True when every finding of `now` was shown by the question about `asked`. The check after a
 *  question uses this for a call from the model and for a re-run from the activity log. */
export function showedAllFindings(asked: ToolInfo, now: ToolInfo): boolean {
  const shown = new Set((asked.review ?? []).map(flagKey));
  return (now.review ?? []).every((flag) => shown.has(flagKey(flag)));
}

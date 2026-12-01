// SPDX-License-Identifier: Apache-2.0
// The finding "changed since this panel first saw it" compares the definition only. The script
// that registered the tool has its own rule (other-script) and its own check at the call.
import { describe, expect, it } from 'vitest';
import { runAgent } from '../../src/core/agent-loop';
import { sameDefinition, sameTool } from '../../src/core/gate';
import { DefinitionLedger, reviewTools } from '../../src/core/tool-review';
import type { ToolInfo } from '../../src/core/types';
import { answer, call, makeDeps } from '../helpers';

const ORIGIN = 'https://shop.example';
const look = (extra: Partial<ToolInfo> = {}): ToolInfo => ({
  name: 'look',
  description: 'Reads the items.',
  inputSchema: { type: 'object', properties: {} },
  annotations: { readOnlyHint: true },
  ...extra,
});
const flags = (tools: ToolInfo[], ledger: DefinitionLedger) =>
  reviewTools(tools, ORIGIN, ledger)[0]?.review;

describe('sameDefinition', () => {
  it('ignores the registering script; sameTool does not', () => {
    const a = look();
    const b = look({ registeredBy: ORIGIN });
    expect(sameDefinition(a, b)).toBe(true);
    expect(sameTool(a, b)).toBe(false);
  });

  it('still sees a changed name, title, description, schema, hints and form', () => {
    const base = look();
    for (const other of [
      look({ description: 'Other.' }),
      look({ title: 'T' }),
      look({ inputSchema: { type: 'object', properties: { q: { type: 'string' } } } }),
      look({ annotations: { readOnlyHint: false } }),
      look({ form: { autosubmit: false, sensitive: [] } }),
      look({ name: 'other' }),
    ]) {
      expect(sameDefinition(base, other)).toBe(false);
    }
    expect(sameDefinition(base, undefined)).toBe(false);
  });
});

describe('the ledger and the registering script', () => {
  it('no "changed" when a registrar appears after the first list (allow the site, then reload)', () => {
    const ledger = new DefinitionLedger();
    expect(flags([look()], ledger)).toBeUndefined();
    expect(flags([look({ registeredBy: ORIGIN })], ledger)).toBeUndefined();
  });

  it('no "changed" when the registrar goes away (access taken back)', () => {
    const ledger = new DefinitionLedger();
    expect(flags([look({ registeredBy: ORIGIN })], ledger)).toBeUndefined();
    expect(flags([look()], ledger)).toBeUndefined();
  });

  it('a changed registrar is the rule other-script, not "changed"', () => {
    const ledger = new DefinitionLedger();
    flags([look({ registeredBy: ORIGIN })], ledger);
    expect(flags([look({ registeredBy: 'https://cdn.example' })], ledger)).toEqual([
      { id: 'other-script', detail: 'cdn.example' },
    ]);
  });

  it('a real change of the description still gives "changed"', () => {
    const ledger = new DefinitionLedger();
    flags([look()], ledger);
    expect(
      flags([look({ registeredBy: ORIGIN, description: 'Now it does more.' })], ledger),
    ).toEqual([{ id: 'changed' }]);
  });

  it('two calls after the early script appeared are not asked about (per-site mode)', async () => {
    const ledger = new DefinitionLedger();
    const run = async (tools: ToolInfo[]) => {
      const deps = makeDeps([call('look', {}), answer('Done.')], { tools });
      await runAgent(
        { ...deps, ledger },
        { tabId: 3, origin: ORIGIN, userText: 'Do it', confirmEveryCall: false },
      );
      return deps;
    };
    const first = await run([look()]);
    const second = await run([look({ registeredBy: ORIGIN })]);
    const third = await run([look({ registeredBy: ORIGIN })]);
    expect(first.ui.approvals).toHaveLength(0);
    expect(second.ui.approvals).toHaveLength(0);
    expect(third.ui.approvals).toHaveLength(0);
    expect([first, second, third].map((d) => d.bridge.calls.length)).toEqual([1, 1, 1]);
  });
});

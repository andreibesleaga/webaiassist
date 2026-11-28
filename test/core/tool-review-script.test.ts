// SPDX-License-Identifier: Apache-2.0
// Rule 10 of the tool security review: a tool registered by a script of another origin than the
// page. The finding asks every time (gate.ts mustAsk) and changes nothing the model is given.
import { describe, expect, it } from 'vitest';
import { mustAsk, needsConfirmation } from '../../src/core/gate';
import { buildMessages, buildSystemPrompt, toolLine } from '../../src/core/prompt';
import { reviewTool, reviewTools } from '../../src/core/tool-review';
import { FLAG_REASONS, flagReason } from '../../src/core/tool-review-text';
import type { ToolInfo } from '../../src/core/types';

const ORIGIN = 'https://shop.example';
const tool = (name: string, extra: Partial<ToolInfo> = {}): ToolInfo => ({
  name,
  description: 'Lists the items.',
  inputSchema: { type: 'object', properties: {} },
  annotations: { readOnlyHint: true },
  ...extra,
});

describe('rule: a script of another origin registered the tool', () => {
  it('flags a tool whose registering script came from another origin, naming its host', () => {
    const [reviewed] = reviewTools([tool('a', { registeredBy: 'https://cdn.example' })], ORIGIN);
    expect(reviewed?.review).toEqual([{ id: 'other-script', detail: 'cdn.example' }]);
  });

  it('flags another port and another scheme of the same host', () => {
    for (const by of ['https://shop.example:8443', 'http://shop.example']) {
      expect(reviewTools([tool('a', { registeredBy: by })], ORIGIN)[0]?.review?.[0]?.id).toBe(
        'other-script',
      );
    }
  });

  it("does not flag a script of the page's own origin, or a tool with no known script", () => {
    const own = reviewTools([tool('a', { registeredBy: ORIGIN }), tool('b')], ORIGIN);
    expect(own.every((t) => t.review === undefined)).toBe(true);
  });

  it('is not part of the per-tool rules that need no origin', () => {
    expect(reviewTool(tool('a', { registeredBy: 'https://cdn.example' }), [])).toEqual([]);
  });

  it('is asked about every time, whatever the hints say and whatever the mode', () => {
    const plain = tool('a');
    const flagged = reviewTools([tool('a', { registeredBy: 'https://cdn.example' })], ORIGIN)[0];
    expect(needsConfirmation(flagged as ToolInfo)).toBe(false);
    expect(mustAsk(plain)).toBe(false);
    expect(mustAsk(flagged as ToolInfo)).toBe(true);
  });

  it('has a plain sentence, with the host in it', () => {
    expect(Object.keys(FLAG_REASONS)).toContain('other-script');
    expect(flagReason({ id: 'other-script', detail: 'cdn.example' })).toBe(
      'A script from another site (cdn.example) added this tool.',
    );
  });

  it('adds nothing to what the model is given: the prompt text is the same', () => {
    const plain = [tool('a'), tool('b', { annotations: { readOnlyHint: false } })];
    const marked = reviewTools(
      plain.map((t) => ({ ...t, registeredBy: 'https://cdn.example' })),
      ORIGIN,
    );
    expect(marked.every((t) => (t.review?.length ?? 0) > 0)).toBe(true);
    expect(buildSystemPrompt(marked, [])).toBe(buildSystemPrompt(plain, []));
    expect(buildSystemPrompt(marked, [], { node: true })).toBe(
      buildSystemPrompt(plain, [], { node: true }),
    );
    expect(marked.map(toolLine)).toEqual(plain.map(toolLine));
    expect(buildMessages(buildSystemPrompt(marked, []), [], 'hi')).toEqual(
      buildMessages(buildSystemPrompt(plain, []), [], 'hi'),
    );
    expect(buildSystemPrompt(marked, [])).not.toContain('cdn.example');
  });
});

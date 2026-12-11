// SPDX-License-Identifier: Apache-2.0
// Reading which script registered a tool: stack formats, missing and hostile stacks, the recorder.
import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import {
  installRecorder,
  readRegistrars,
  registrarFor,
  scriptOriginFromStack,
} from '../../src/adapters/script-source';

const V8 = [
  'Error',
  '    at registerTool (chrome-extension://abc/content-early.js:10:5)',
  '    at start (https://cdn.example/lib.js:3:9)',
  '    at https://shop.example/app.js:7:1',
].join('\n');

describe('scriptOriginFromStack', () => {
  it('takes the first web address of a V8 stack, skipping the extension frames', () => {
    expect(scriptOriginFromStack(V8)).toBe('https://cdn.example');
  });

  it('reads a frame without a function name', () => {
    expect(scriptOriginFromStack('Error\n    at https://shop.example:8443/app.js:7:1')).toBe(
      'https://shop.example:8443',
    );
  });

  it('reads an async frame', () => {
    expect(scriptOriginFromStack('Error\n    at async go (https://a.example/x.js:1:2)')).toBe(
      'https://a.example',
    );
  });

  it('reads the Firefox and Safari format', () => {
    expect(
      scriptOriginFromStack('register@https://a.example/x.js:1:2\nrun@https://b.example/y.js:3:4'),
    ).toBe('https://a.example');
    expect(scriptOriginFromStack('@http://127.0.0.2:9000/lib.js:1:2')).toBe(
      'http://127.0.0.2:9000',
    );
  });

  it('names the script that made an eval frame', () => {
    const stack =
      'Error\n    at eval (eval at make (https://lib.example/l.js:5:5), <anonymous>:1:1)';
    expect(scriptOriginFromStack(stack)).toBe('https://lib.example');
  });

  it('skips native frames', () => {
    const stack = 'Error\n    at Array.forEach (<anonymous>)\n    at https://a.example/x.js:1:1';
    expect(scriptOriginFromStack(stack)).toBe('https://a.example');
  });

  it('can skip a number of frames at the top', () => {
    expect(scriptOriginFromStack(V8, 2)).toBe('https://shop.example');
  });

  it('says nothing for a frame it cannot place (data:, no address)', () => {
    expect(
      scriptOriginFromStack(
        'Error\n    at f (data:text/javascript,1:1)\n    at https://a.example/x.js:1:1',
      ),
    ).toBeUndefined();
    expect(scriptOriginFromStack('Error\n    at f (<anonymous>:1:1)')).toBeUndefined();
  });

  it('says nothing for a missing or non-text stack', () => {
    for (const bad of [undefined, null, 42, {}, ['at https://a.example/x.js:1:1'], '', '\n\n']) {
      expect(scriptOriginFromStack(bad)).toBeUndefined();
    }
  });

  it('survives hostile strings', () => {
    const hostile = [
      'x'.repeat(5_000_000),
      `Error\n${'    at '.repeat(100_000)}`,
      'Error\n    at https://[::1/x.js:1:1',
      'Error\n    at https://a b.example/x.js:1:1',
      'Error\n    at javascript:alert(1)',
      'Error: at https://evil.example/x.js:1:1 (header, not a frame)',
      '\u0000\u202e at https://\u202eevil.example/x.js:1:1',
    ];
    for (const stack of hostile) {
      const origin = scriptOriginFromStack(stack);
      expect(origin === undefined || /^https?:\/\/[a-z0-9.:-]+$/.test(origin), String(origin)).toBe(
        true,
      );
    }
  });

  it('reads the script location, not a function name that looks like an address', () => {
    const forged = 'Error\n    at https://own.example/x.js:1:1 (https://evil.example/real.js:3:4)';
    expect(scriptOriginFromStack(forged)).toBe('https://evil.example');
    expect(
      scriptOriginFromStack('https://own.example/x.js:1:1@https://evil.example/real.js:3:4'),
    ).toBe('https://evil.example');
  });

  it('a data: location ends the search even when its text holds an address', () => {
    const stack = 'Error\n    at f (data:text/javascript,fetch("https://own.example/x.js"):1:1)';
    expect(scriptOriginFromStack(stack)).toBeUndefined();
    expect(scriptOriginFromStack('Error\n    at f (blob:https://cdn.example/uuid:1:1)')).toBe(
      'https://cdn.example',
    );
  });

  it('does not take an address from the header line', () => {
    expect(scriptOriginFromStack('Error: https://evil.example/x.js:1:1')).toBeUndefined();
  });
});

/** A new class per test: the recorder wraps the method on the prototype, and wraps it once. */
const fakeContextClass = () =>
  class FakeContext {
    readonly registered: string[] = [];
    registerTool(tool: { name: string; description?: string }): Promise<undefined> {
      if (this.registered.includes(tool.name)) return Promise.reject(new Error('duplicate'));
      this.registered.push(tool.name);
      return Promise.resolve(undefined);
    }
  };

const STACK = (host: string) => `Error\n    at https://${host}/l.js:1:1`;
const PAGE = 'https://shop.example';

const setup = (stacks: string[]) => {
  const win = {} as object;
  const context = new (fakeContextClass())();
  let call = 0;
  const wrapped = installRecorder({
    win,
    doc: { modelContext: context },
    nav: {},
    capture: () => stacks[Math.min(call++, stacks.length - 1)],
  });
  return { win, context, wrapped };
};
const tool = (name: string, description = 'd') => ({ name, description });
const originOf = (win: object, name: string, description = 'd'): string | undefined =>
  registrarFor(readRegistrars(win), name, description, PAGE);

describe('installRecorder', () => {
  it('records the origin of the script that registers a tool, without changing the call', async () => {
    const { win, context, wrapped } = setup([STACK('cdn.example')]);
    expect(wrapped).toBe(true);
    await context.registerTool(tool('a'));
    expect(context.registered).toEqual(['a']);
    expect(originOf(win, 'a')).toBe('https://cdn.example');
  });

  it('has the record before the browser is asked to register: a tool can never be listed without it', () => {
    const win = {} as object;
    let during: string | undefined = 'not called';
    const Context = class {
      registerTool(t: { name: string; description: string }): Promise<undefined> {
        during = registrarFor(readRegistrars(win), t.name, t.description, PAGE);
        return Promise.resolve(undefined);
      }
    };
    installRecorder({
      win,
      doc: { modelContext: new Context() },
      nav: {},
      capture: () => STACK('cdn.example'),
    });
    void new Context().registerTool(tool('early'));
    expect(during).toBe('https://cdn.example');
  });

  it('keeps each registrar per definition: a failed duplicate does not displace the real one', async () => {
    const { win, context } = setup([STACK('one.example'), STACK('shop.example')]);
    await context.registerTool(tool('a', 'real'));
    await expect(context.registerTool(tool('a', 'other text'))).rejects.toThrow('duplicate');
    expect(originOf(win, 'a', 'real')).toBe('https://one.example');
  });

  it('asks rather than hides: two scripts with the same definition give the other-origin one', async () => {
    const { win, context } = setup([STACK('cdn.example'), STACK('shop.example')]);
    await context.registerTool(tool('a'));
    await expect(context.registerTool(tool('a'))).rejects.toThrow('duplicate');
    expect(originOf(win, 'a')).toBe('https://cdn.example');
  });

  it('a stale record does not survive a changed definition under the same name', async () => {
    const { win, context } = setup([STACK('cdn.example')]);
    await context.registerTool(tool('a', 'old text'));
    expect(originOf(win, 'a', 'old text')).toBe('https://cdn.example');
    expect(originOf(win, 'a', 'new text from someone else')).toBeUndefined();
  });

  it('records nothing for a script it cannot place', async () => {
    const { win, context } = setup(['nothing']);
    await context.registerTool(tool('a'));
    expect(readRegistrars(win)).toEqual([]);
  });

  it('ignores a hostile tool object', async () => {
    const { win, context } = setup([STACK('a.example')]);
    const hostile = {
      name: 'h',
      get description(): string {
        throw new Error('boom');
      },
    };
    // The browser's own call is not disturbed; the recorder just keeps nothing.
    await expect(context.registerTool(hostile as never)).resolves.toBeUndefined();
    expect(readRegistrars(win)).toEqual([]);
    await context.registerTool({ name: 'x'.repeat(500), description: 'd' });
    expect(readRegistrars(win).every((r) => r.name !== 'x'.repeat(500))).toBe(true);
  });

  it('bounds how many records it keeps', async () => {
    const { win, context } = setup([STACK('a.example')]);
    for (let i = 0; i < 600; i++) await context.registerTool(tool(`t${i}`));
    expect(readRegistrars(win).length).toBe(512);
  });

  it('wraps once, even when two scripts install it', () => {
    const win = {} as object;
    const context = new (fakeContextClass())();
    expect(installRecorder({ win, doc: { modelContext: context }, nav: {} })).toBe(true);
    expect(installRecorder({ win, doc: { modelContext: context }, nav: {} })).toBe(true);
    const wrapper = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(context), 'registerTool');
    installRecorder({ win, doc: { modelContext: context }, nav: {} });
    expect(Object.getOwnPropertyDescriptor(Object.getPrototypeOf(context), 'registerTool')).toEqual(
      wrapper,
    );
  });

  it('reports false when the page has no tool interface yet', () => {
    expect(installRecorder({ win: {}, doc: {}, nav: {} })).toBe(false);
  });

  it('wraps the shared prototype method, so a call through the prototype is seen too', async () => {
    const win = {} as object;
    const Context = fakeContextClass();
    installRecorder({
      win,
      doc: { modelContext: new Context() },
      nav: {},
      capture: () => STACK('cdn.example'),
    });
    await Context.prototype.registerTool.call(new Context(), tool('p'));
    expect(originOf(win, 'p')).toBe('https://cdn.example');
  });

  it('readRegistrars gives an empty list when nothing was installed or the value is forged', () => {
    expect(readRegistrars({})).toEqual([]);
    const forged = {} as Record<symbol, unknown>;
    forged[Symbol.for('webaiassist.script-sources')] = { snapshot: () => 'no' };
    expect(readRegistrars(forged)).toEqual([]);
    forged[Symbol.for('webaiassist.script-sources')] = {
      snapshot: () => [
        ['ok', 'https://a.example', 'd'],
        ['bad', 'javascript:1', 'd'],
        [1, 2, 3],
        'x',
      ],
    };
    expect(readRegistrars(forged)).toEqual([{ name: 'ok', origin: 'https://a.example', sig: 'd' }]);
  });
});

describe('what the page sees of a failed registration', () => {
  const run = (script: string): string[] => {
    const file = new URL('../../src/adapters/script-source.ts', import.meta.url).href;
    const source = `
      import { installRecorder } from ${JSON.stringify(file)};
      const seen = [];
      process.on('unhandledRejection', (r) => seen.push(String(r.message)));
      class Ctx { registerTool() { return Promise.reject(new Error('refused')); } }
      const ctx = new Ctx();
      ${script.includes('RECORD') ? "installRecorder({ win: {}, doc: { modelContext: ctx }, nav: {}, capture: () => 'Error\\n    at https://a.example/x.js:1:1' });" : ''}
      ${script.replace('RECORD', '')}
      setTimeout(() => { console.log(JSON.stringify(seen)); }, 50);
    `;
    const out = spawnSync(process.execPath, ['--input-type=module', '-e', source], {
      encoding: 'utf8',
    });
    if (out.status !== 0) throw new Error(out.stderr);
    return JSON.parse(out.stdout.trim()) as string[];
  };

  it('an uncaught rejection is reported once, as without the extension', () => {
    const page = "ctx.registerTool({ name: 'a', description: 'd' });";
    expect(run(page)).toEqual(['refused']);
    expect(run(`RECORD ${page}`)).toEqual(['refused']);
  });

  it('a rejection the page catches is reported nowhere, as without the extension', () => {
    const page = "ctx.registerTool({ name: 'a', description: 'd' }).catch(() => undefined);";
    expect(run(page)).toEqual([]);
    expect(run(`RECORD ${page}`)).toEqual([]);
  });
});

// SPDX-License-Identifier: Apache-2.0
// Which script registered a WebMCP tool. An early script (content-early.ts, or the polyfill
// script of compat mode) runs in the page's own JavaScript world before the page's scripts and
// wraps `registerTool`. At each registration it reads the call stack and keeps the origin of
// the script that made the call, with the tool's name and a short signature of its description,
// before the browser is asked to register: a tool can never be listed without its record. The MAIN-world bridge reads that list and puts
// the origin on the tool it lists (page-bridge-main.ts); the tool review compares it with the
// page's own origin (core/tool-review.ts, rule 10).
// Everything here runs where the page can see and change things, so it is a hint, not proof:
// the page can forge the stack or the list. A wrong or missing answer only means no mark.
// What it cannot tell is written in docs/TOOL-REVIEW.md ("Gaps") and docs/THREAT-MODEL.md.

/** Where the recorder keeps its list on the window; the bridge reads it from there. */
export const SOURCES_KEY = Symbol.for('webaiassist.script-sources');
const WRAPPED_KEY = Symbol.for('webaiassist.registerTool-wrapped');
const MAX_NAMES = 512;
const NAME_CAP = 128;
const STACK_CAP = 20_000;
const MAX_FRAMES = 60;
const ORIGIN = /^https?:\/\/[a-z0-9_.:[\]-]{1,253}$/;
const FRAME = /^\s*at\s|@/;
const HEAD_SCHEME = /^(?:data|file|about|javascript):/i;
const EXTENSION = /^(?:chrome|moz)-extension:/i;
const WEB = /^(?:blob:)?(https?:\/\/[^\s()<>"'\\]+)/i;

/** The origin of an address, or undefined when it is not a plain http(s) one. */
function originOf(address: string): string | undefined {
  try {
    const url = new URL(address.replace(/(?::\d+){1,2}$/, ''));
    const origin = url.origin;
    return (url.protocol === 'https:' || url.protocol === 'http:') && ORIGIN.test(origin)
      ? origin
      : undefined;
  } catch {
    return undefined;
  }
}

/** The script location of a stack line: after the last " (" (V8 with a function name, an eval
 *  frame names the script that made it), after "at " (V8 without), after the last "@" (Firefox,
 *  Safari). A function name that looks like an address is never read as the location. */
function locationOf(line: string): string {
  const paren = line.lastIndexOf(' (');
  if (paren >= 0) return line.slice(paren + 2).trim();
  const at = /^\s*at\s+(?:async\s+)?(.*)$/.exec(line);
  if (at) return (at[1] ?? '').trim();
  return line.slice(line.lastIndexOf('@') + 1).trim();
}

const PASS_OVER = Symbol('pass over');

/** The origin one frame names; PASS_OVER for a frame to look past (native code, the extension's
 *  own); undefined for a kind of frame that ends the search (data:, a bad address). */
function frameOrigin(line: string): string | undefined | typeof PASS_OVER {
  const where = locationOf(line);
  if (EXTENSION.test(where)) return PASS_OVER;
  if (HEAD_SCHEME.test(where)) return undefined;
  const found = WEB.exec(where)?.[1];
  return found === undefined ? PASS_OVER : originOf(found);
}

/**
 * The origin of the first script a stack names: V8 ("at f (https://a/x.js:1:2)") and the
 * Firefox/Safari format ("f@https://a/x.js:1:2"). `skip` frames at the top are left out (the
 * recorder's own). Frames with no address (native code) and the extension's own are passed over;
 * a frame of another kind (data:, a bad address) ends the search with no answer, because the
 * script behind it is not known. Text that is not a stack gives undefined; the header line of a
 * stack is never read as a frame.
 */
export function scriptOriginFromStack(stack: unknown, skip = 0): string | undefined {
  if (typeof stack !== 'string' || stack === '') return undefined;
  const lines = stack.slice(0, STACK_CAP).split('\n', MAX_FRAMES + 1);
  const frames = lines.slice(0, MAX_FRAMES).filter((line) => FRAME.test(line));
  for (const line of frames.slice(skip)) {
    const verdict = frameOrigin(line);
    if (verdict !== PASS_OVER) return verdict;
  }
  return undefined;
}

export interface Registrar {
  readonly name: string;
  readonly origin: string;
  /** The first characters of the tool's description when it was registered. */
  readonly sig: string;
}

interface Store {
  snapshot(): [string, string, string][];
  set(name: string, origin: string, sig: string): void;
}

type Holder = Record<symbol, unknown>;
const PER_NAME = 4;
const SIG_CAP = 200;

/** The part of a description that keys a record to the definition it was made for. */
export const definitionSig = (description: unknown): string =>
  typeof description === 'string' ? description.slice(0, SIG_CAP) : '';

function newStore(): Store {
  const records: [string, string, string][] = [];
  return {
    snapshot: () => records.map((r) => [...r]),
    set(name, origin, sig) {
      const same = records.findIndex((r) => r[0] === name && r[1] === origin && r[2] === sig);
      if (same >= 0) records.splice(same, 1);
      const mine = records.filter((r) => r[0] === name);
      if (mine.length >= PER_NAME) records.splice(records.indexOf(mine[0] as never), 1);
      if (records.length < MAX_NAMES) records.push([name, origin, sig]);
    },
  };
}

/** The recorder's list on `win`; made on first use, and not replaceable afterwards. */
function storeOn(win: object): Store {
  const holder = win as Holder;
  const existing = holder[SOURCES_KEY] as Store | undefined;
  if (existing && typeof existing.set === 'function') return existing;
  const store = newStore();
  Object.defineProperty(holder, SOURCES_KEY, { value: store });
  return store;
}

function validRow(row: unknown): Registrar | undefined {
  if (!Array.isArray(row)) return undefined;
  const [name, origin, sig] = row as unknown[];
  if (typeof name !== 'string' || typeof origin !== 'string' || typeof sig !== 'string') {
    return undefined;
  }
  if (!ORIGIN.test(origin)) return undefined;
  return { name: name.slice(0, NAME_CAP), origin, sig: sig.slice(0, SIG_CAP) };
}

/** The records the recorder holds, re-checked: anything that is not [name, http(s) origin, text]
 *  is dropped. */
export function readRegistrars(win: object): Registrar[] {
  try {
    const store = (win as Holder)[SOURCES_KEY] as { snapshot?: () => unknown } | undefined;
    const rows = typeof store?.snapshot === 'function' ? store.snapshot() : undefined;
    if (!Array.isArray(rows)) return [];
    return (rows.slice(0, MAX_NAMES) as unknown[])
      .map(validRow)
      .filter((r): r is Registrar => r !== undefined);
  } catch {
    return [];
  }
}

/** A wire tool with `scriptOrigin` set from the records (registrarFor); undefined stays undefined. */
export function withRegistrar<T extends { name: string; description: string }>(
  tool: T | undefined,
  records: readonly Registrar[],
  pageOrigin: string,
): (T & { scriptOrigin?: string }) | undefined {
  if (!tool) return undefined;
  const origin = registrarFor(records, tool.name, tool.description, pageOrigin);
  return origin === undefined ? tool : { ...tool, scriptOrigin: origin };
}

/**
 * The origin to give a listed tool: among the records made for this name and this description,
 * one that is not the page's own if there is one (two scripts that registered the same
 * definition, or a duplicate that the browser refused, are told apart by asking rather than by
 * guessing), else the page's own. None when no record fits: a stale record is not used.
 */
export function registrarFor(
  records: readonly Registrar[],
  name: string,
  description: unknown,
  pageOrigin: string,
): string | undefined {
  const sig = definitionSig(description);
  const fits = records.filter((r) => r.name === name && r.sig === sig);
  return fits.find((r) => r.origin !== pageOrigin)?.origin ?? fits.at(-1)?.origin;
}

type Capture = () => unknown;
type AnyFunction = (this: unknown, ...args: unknown[]) => unknown;

/** The call stack above `wrapper`, read with V8's captureStackTrace when there is one. */
function stackCapture(): (wrapper: AnyFunction) => { stack: unknown; skip: number } {
  const engine = Error as { captureStackTrace?: (target: object, above?: AnyFunction) => void };
  const capture =
    typeof engine.captureStackTrace === 'function' ? engine.captureStackTrace : undefined;
  const bound = capture?.bind(Error);
  return (wrapper) => {
    try {
      if (bound) {
        const holder: { stack?: unknown } = {};
        bound(holder, wrapper);
        return { stack: holder.stack, skip: 0 };
      }
      return { stack: new Error().stack, skip: 2 };
    } catch {
      return { stack: undefined, skip: 0 };
    }
  };
}

function nameOf(tool: unknown): string | undefined {
  try {
    const name = (tool as { name?: unknown } | null)?.name;
    return typeof name === 'string' && name !== '' && name.length <= NAME_CAP ? name : undefined;
  } catch {
    return undefined;
  }
}

/** The object up the prototype chain that holds `registerTool` itself. */
function ownerOf(context: object): object | undefined {
  let at: object | null = context;
  for (let depth = 0; at !== null && at !== Object.prototype && depth < 6; depth++) {
    if (Object.prototype.hasOwnProperty.call(at, 'registerTool')) return at;
    at = Object.getPrototypeOf(at) as object | null;
  }
  return undefined;
}

function wrapRegisterTool(
  context: object,
  store: Store,
  read: (wrapper: AnyFunction) => { stack: unknown; skip: number },
): boolean {
  const owner = ownerOf(context);
  const descriptor = owner && Object.getOwnPropertyDescriptor(owner, 'registerTool');
  const original = descriptor?.value as AnyFunction | undefined;
  if (!owner || !descriptor || typeof original !== 'function') return false;
  if ((original as unknown as Holder)[WRAPPED_KEY] === true) return true;
  if (!descriptor.writable && !descriptor.configurable) return false;
  const wrapper: AnyFunction = function (this: unknown, ...args: unknown[]) {
    // Recorded before the browser is asked, so no listing can see the tool without its record.
    // The page's promise is returned as it is, with no handler attached: what the page sees of a
    // failed registration is what it would see without the extension.
    const seen = read(wrapper);
    record(store, args[0], scriptOriginFromStack(seen.stack, seen.skip));
    return Reflect.apply(original, this, args);
  };
  Object.defineProperty(wrapper, 'name', { value: original.name });
  Object.defineProperty(wrapper, WRAPPED_KEY, { value: true });
  Object.defineProperty(owner, 'registerTool', { ...descriptor, value: wrapper });
  return true;
}

function record(store: Store, tool: unknown, origin: string | undefined): void {
  try {
    const name = nameOf(tool);
    if (name === undefined || origin === undefined) return;
    store.set(name, origin, definitionSig((tool as { description?: unknown }).description));
  } catch {
    // A tool object that throws when read: the browser's own call will report it.
  }
}

export interface RecorderEnv {
  readonly win: object;
  readonly doc: unknown;
  readonly nav: unknown;
  /** A replacement for reading the stack, for tests: returns the stack text. */
  readonly capture?: Capture;
}

const contextOf = (holder: unknown): object | undefined => {
  const context = (holder as { modelContext?: unknown } | null)?.modelContext;
  return typeof context === 'object' && context !== null ? context : undefined;
};

/**
 * Wraps `registerTool` of the page's tool interface (`document.modelContext`, and the older
 * `navigator.modelContext`). True when a wrapper is in place (made now or before). False when
 * the page has no such interface yet: nothing is recorded, and that is not an error.
 */
export function installRecorder(env: RecorderEnv): boolean {
  const contexts = [contextOf(env.doc), contextOf(env.nav)].filter(
    (c): c is object => c !== undefined,
  );
  if (contexts.length === 0) return false;
  const store = storeOn(env.win);
  const real = stackCapture();
  const read = env.capture
    ? (): { stack: unknown; skip: number } => ({ stack: env.capture?.(), skip: 0 })
    : real;
  return contexts.map((c) => wrapRegisterTool(c, store, read)).some(Boolean);
}

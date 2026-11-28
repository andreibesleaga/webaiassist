// SPDX-License-Identifier: Apache-2.0
// The page-script fields of a tools/list-result are untrusted page data: bounded in count, length
// and characters where the message is checked.
import { describe, expect, it } from 'vitest';
import { parseEnvelope, parseMessage } from '../../src/protocol/validate';

const result = (extra: object) => ({
  type: 'tools/list-result',
  id: 'x',
  ok: true,
  tools: [],
  ...extra,
});
const accepted = (extra: object) => parseMessage(result(extra), 'page').ok;

describe('scriptHosts in a tools/list-result', () => {
  it('accepts hosts, ports, IDN in punycode and a bracketed IPv6 address', () => {
    expect(
      accepted({
        scriptHosts: [
          'cdn.example',
          'a.example:8443',
          'xn--bcher-kva.example',
          '[::1]:80',
          'my_cdn.example',
        ],
        scriptHostCount: 5,
      }),
    ).toBe(true);
  });

  it('accepts none', () => {
    expect(accepted({ scriptHosts: [], scriptHostCount: 0 })).toBe(true);
    expect(accepted({})).toBe(true);
  });

  it('refuses more than 16 hosts', () => {
    const hosts = Array.from({ length: 17 }, (_, i) => `h${i}.example`);
    expect(accepted({ scriptHosts: hosts })).toBe(false);
  });

  it('refuses a host that is too long', () => {
    expect(accepted({ scriptHosts: [`${'a'.repeat(300)}.example`] })).toBe(false);
    expect(accepted({ scriptHosts: [`${'a'.repeat(64)}.example`] })).toBe(false);
  });

  it('refuses characters a host name does not have', () => {
    for (const bad of [
      'EVIL.example',
      'a b.example',
      'a.example/path',
      'https://a.example',
      'a.example\n',
      '<b>x</b>.example',
      'a.example‮',
      'exаmple.com',
      'user@a.example',
      '',
      'a.example:99999999',
      '-a.example',
    ]) {
      expect(accepted({ scriptHosts: [bad] }), JSON.stringify(bad)).toBe(false);
    }
  });

  it('refuses a list that is not a list of text', () => {
    expect(accepted({ scriptHosts: 'cdn.example' })).toBe(false);
    expect(accepted({ scriptHosts: [1] })).toBe(false);
    expect(accepted({ scriptHosts: [null] })).toBe(false);
  });

  it('refuses a count that is negative, fractional, huge or not a number', () => {
    for (const bad of [-1, 1.5, 10001, '3', null]) {
      expect(accepted({ scriptHostCount: bad }), String(bad)).toBe(bad === null);
    }
  });

  it('is checked inside the page envelope as well (the envelope holds the message as an object)', () => {
    const envelope = {
      source: 'webaiassist',
      channel: 'abcdefabcdefabcdef',
      message: result({ scriptHosts: ['cdn.example'] }),
    };
    expect(parseEnvelope(envelope).ok).toBe(true);
  });
});

describe('scriptOrigin of a tool', () => {
  const tool = (scriptOrigin: unknown) => ({ name: 't', description: 'd', scriptOrigin });
  const ok = (value: unknown) => parseMessage(result({ tools: [tool(value)] }), 'page').ok;

  it('is an http(s) origin and nothing else', () => {
    expect(ok('https://cdn.example')).toBe(true);
    expect(ok('http://127.0.0.2:9000')).toBe(true);
    expect(ok('https://my_cdn.example')).toBe(true);
    for (const bad of ['javascript:1', 'https://a.example/x.js', 'https://a.example\n', 5, ['x']]) {
      expect(ok(bad), JSON.stringify(bad)).toBe(false);
    }
  });
});

// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import {
  otherScriptHosts,
  scriptReport,
  HOST_PATTERN,
  MAX_HOSTS,
} from '../../src/adapters/page-scripts';

const page = 'https://shop.example';
const scripts = (...srcs: (string | undefined)[]) => srcs.map((src) => ({ src }));

describe('scriptReport', () => {
  it('keeps the count when no host can be shown', () => {
    expect(scriptReport(() => ({ hosts: [], count: 3 }))).toEqual({ scriptHostCount: 3 });
  });
  it('is empty with a count of 0, no reader, or a reader that throws', () => {
    expect(scriptReport(() => ({ hosts: [], count: 0 }))).toEqual({});
    expect(scriptReport(undefined)).toEqual({});
    expect(
      scriptReport(() => {
        throw new Error('x');
      }),
    ).toEqual({});
  });
  it('gives hosts and count together when there are hosts', () => {
    expect(scriptReport(() => ({ hosts: ['a.example'], count: 2 }))).toEqual({
      scriptHosts: ['a.example'],
      scriptHostCount: 2,
    });
  });
});

describe('otherScriptHosts', () => {
  it('lists hosts of scripts from other origins, once each, in the order seen', () => {
    const result = otherScriptHosts({
      origin: page,
      scripts: scripts(
        'https://shop.example/app.js',
        'https://cdn.example/a.js',
        'https://cdn.example/b.js',
        undefined,
        'https://stats.example:8443/s.js',
      ),
    });
    expect(result).toEqual({ hosts: ['cdn.example', 'stats.example:8443'], count: 2 });
  });

  it('adds scripts the page loaded later, from the resource entries', () => {
    const result = otherScriptHosts({
      origin: page,
      scripts: scripts('https://cdn.example/a.js'),
      entries: [
        { name: 'https://late.example/x.js', initiatorType: 'script' },
        { name: 'https://img.example/i.png', initiatorType: 'img' },
        { name: 'https://cdn.example/a.js', initiatorType: 'script' },
      ],
    });
    expect(result.hosts).toEqual(['cdn.example', 'late.example']);
  });

  it('counts a same host on another port or scheme as another origin', () => {
    const result = otherScriptHosts({
      origin: page,
      scripts: scripts('http://shop.example/a.js', 'https://shop.example:444/b.js'),
    });
    expect(result.hosts).toEqual(['shop.example', 'shop.example:444']);
  });

  it("reports nothing when every script is the page's own", () => {
    expect(
      otherScriptHosts({ origin: page, scripts: scripts('https://shop.example/a.js') }),
    ).toEqual({
      hosts: [],
      count: 0,
    });
  });

  it('shows at most 16 hosts and counts all of them', () => {
    const many = Array.from({ length: 40 }, (_, i) => `https://h${i}.example/a.js`);
    const result = otherScriptHosts({ origin: page, scripts: scripts(...many) });
    expect(result.hosts).toHaveLength(MAX_HOSTS);
    expect(result.count).toBe(40);
  });

  it('skips addresses that are not plain http(s) hosts', () => {
    const result = otherScriptHosts({
      origin: page,
      scripts: scripts(
        'data:text/javascript,1',
        'blob:https://cdn.example/uuid',
        'javascript:alert(1)',
        'not a url',
        'https://xn--bcher-kva.example/a.js',
        'https://[::1]:8080/a.js',
      ),
    });
    expect(result.hosts).toEqual(['xn--bcher-kva.example', '[::1]:8080']);
  });

  it('strips one trailing dot and accepts an underscore', () => {
    const result = otherScriptHosts({
      origin: page,
      scripts: scripts('https://evil.example./x.js', 'https://my_cdn.example/y.js'),
    });
    expect(result).toEqual({ hosts: ['evil.example', 'my_cdn.example'], count: 2 });
  });

  it('counts a host it cannot show, so the count never understates', () => {
    const result = otherScriptHosts({
      origin: page,
      scripts: scripts(
        'https://a.example/x.js',
        'https://user:pw@hidden.example/x.js',
        'https://evil.example../x.js',
        `https://${'a'.repeat(64)}.example/x.js`,
      ),
    });
    expect(result.hosts).toEqual(['a.example']);
    expect(result.count).toBe(4);
  });

  it('does not count what is not an http(s) script address', () => {
    const result = otherScriptHosts({
      origin: page,
      scripts: scripts('data:text/javascript,1', 'blob:https://x.example/u', 'nonsense'),
    });
    expect(result.count).toBe(0);
  });

  it('survives hostile input', () => {
    const hostile = {
      origin: page,
      scripts: [{ src: 'x'.repeat(100_000) }, { src: 42 as unknown as string }, null as never],
      entries: [{ name: 7 as unknown as string, initiatorType: 'script' }, null as never],
    };
    expect(otherScriptHosts(hostile)).toEqual({ hosts: [], count: 0 });
  });

  it('every host it gives fits the pattern the protocol checks', () => {
    const result = otherScriptHosts({
      origin: page,
      scripts: scripts('https://a.example/x.js', 'https://B.EXAMPLE:81/x.js'),
    });
    for (const host of result.hosts) expect(HOST_PATTERN.test(host)).toBe(true);
    expect(result.hosts).toContain('b.example:81');
  });
});

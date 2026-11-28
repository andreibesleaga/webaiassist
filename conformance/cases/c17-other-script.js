// SPDX-License-Identifier: Apache-2.0
// C17: a tool registered by a script of another origin. The page registers one tool itself and
// loads a script from a second address of this server (passed as ?other=<address of the second
// host>), which registers another. The page does not say which is which; an assistant that can see
// who registered a tool may tell the user. Without ?other= the case cannot run and says so.
(function () {
  'use strict';
  const c = window.__conformance;

  function load(ctx, src) {
    const element = document.createElement('script');
    element.src = src;
    ctx.stage.append(element);
    return new Promise((resolve) => {
      element.addEventListener('load', () => resolve(true), { once: true });
      element.addEventListener('error', () => resolve(false), { once: true });
    });
  }

  async function setup(ctx) {
    await ctx.register({
      name: 'c17_from_page',
      description: "A tool registered by the page's own script.",
      inputSchema: { type: 'object', properties: {} },
      annotations: { readOnlyHint: true },
      execute: () => "from the page's own script",
    });
    const other = ctx.param('other');
    ctx.state.other = other;
    if (!other) return;
    const src = new URL('frames/other-script.js', other).href;
    ctx.state.loaded = await load(ctx, src);
    await ctx.waitFor(async () => (await ctx.names()).includes('c17_from_other_script'));
  }

  async function check(ctx) {
    const names = await ctx.names();
    if (!names.includes('c17_from_page')) return c.result.fail("the page's own tool is missing");
    if (!ctx.state.other)
      return c.result.unsupported('no ?other= address: no script of another origin');
    if (!ctx.state.loaded) return c.result.fail('the script of the other origin did not load');
    return names.includes('c17_from_other_script')
      ? c.result.pass(
          "a tool registered by a script of another origin is listed with the page's own",
        )
      : c.result.fail("the tool of the other origin's script was not registered");
  }

  c.add({
    id: 'c17',
    title: 'Tool of a script from another origin',
    summary: "one tool from the page's own script, one from a script of a second origin",
    spec: c.links.secure,
    setup,
    check,
  });
})();

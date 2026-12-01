// SPDX-License-Identifier: Apache-2.0
// The script of case C17. The page loads it from a second address of this server (?other=), so
// it is a script of another origin than the page. It registers one read-only tool.
(async function () {
  'use strict';
  if (!document.modelContext) return;
  try {
    await document.modelContext.registerTool({
      name: 'c17_from_other_script',
      description: 'A tool registered by a script that the page loaded from another origin.',
      inputSchema: { type: 'object', properties: {} },
      annotations: { readOnlyHint: true },
      execute: () => 'from a script of another origin',
    });
    document.documentElement.dataset.c17Script = 'registered';
  } catch (error) {
    document.documentElement.dataset.c17Script = `refused: ${error.name}`;
  }
})();

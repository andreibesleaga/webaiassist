// SPDX-License-Identifier: Apache-2.0
// MAIN-world script, registered at document start on a site the user allowed
// (src/adapters/early-scripts.ts). It records which script registers each WebMCP tool
// (src/adapters/script-source.ts). It changes nothing the page can tell apart, except that
// `registerTool` is a wrapper that calls the original. The page can see and imitate all of it:
// a mark built on it is a reason to look twice, not proof (docs/TOOL-REVIEW.md, "Gaps").
import { installRecorder } from '../adapters/script-source';

installRecorder({ win: window, doc: document, nav: navigator });

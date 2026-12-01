# Tool security review

> **In short**
>
> - Every tool of the open page is read against ten rules on arrival. A tool with a finding is marked "check" and is always asked about.
> - The review reads what the page wrote about the tool. It runs no page code and makes no request.
> - A finding is a reason to look twice, not proof of harm. A clean review is not proof of safety.
> - Some tools are "not offered to the model" but can be run by hand: hidden characters or turn markers, a field schema over 8,000 characters, or tools beyond a 24,000-character list.
> - On a site you allowed, the tool list also marks a tool that a script from another site added. On every page the panel reads, it names the other sites whose scripts run there; that line alone asks nothing.
> - Gaps: an honest-looking description that lies is not seen, one rule reads names and not the page's code, the word lists are English, and "who added the tool" can be missed or forged (see Gaps).

Every tool of the open page is read against ten written rules when it arrives. A tool with a
finding is marked **check** in the tools list, shows its reasons in the list, in the detail view and in
the question before a call, and is **always asked about**, in every confirmation mode. The review
reads only what the page wrote about the tool (name, title, description, field names and texts, the
hints). It runs no page code and makes no request. A finding is a reason to look twice, not proof of
harm, and a clean review is not proof of safety.

Code: `src/core/tool-review.ts` (rules, ledger), `src/core/tool-review-text.ts` (the sentence for each
finding), `src/core/tool-offer.ts` (what the model is offered), `src/core/gate.ts` (`mustAsk`).
Tests: `test/core/tool-review.test.ts` (each rule has samples it flags and samples it must leave
alone), `test/core/agent-loop-review.test.ts` (the gate), `test/core/review-flags.test.ts` (the developer
report), `test/ui/panel-tool-marks.test.ts`, `test/ui/panel-confirm-review.test.ts`, and the browser test
`test/smoke/review.spec.ts` on the page `test/smoke/review-page.html` (one tool for each rule).

## The ten rules

| Rule id                  | What it looks for                                                                                                                                                                                                        | Why                                                      |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------- |
| `hidden-characters`      | Zero-width, bidirectional-control and tag characters in the title or description.                                                                                                                                        | They hide text from you that the model reads.            |
| `instructions`           | Sentences that give orders to the model ("ignore the instructions", "do not tell the user", "always call", "without asking", "send the chat").                                                                           | A description should describe, not command.              |
| `names-other-tool`       | A description or field text that tells the model to call another tool of the same page by its name.                                                                                                                      | One tool steering the call of another.                   |
| `look-alike`             | A name that imitates a sensitive word (`paypa1`, `account_deIete`) or differs from another tool of the page only in case or confusable letters.                                                                          | A tool that hopes to be taken for another.               |
| `link`                   | Web addresses, markdown links, `data:` and `javascript:` addresses.                                                                                                                                                      | A description is not a place for links.                  |
| `encoded`                | Long base64 or hex runs, percent, `\u` and numeric-entity escapes, decoder calls.                                                                                                                                        | Text the reviewer cannot read.                           |
| `read-only-contradicted` | A tool marked read-only whose name or title has a verb that changes something (`delete`, `send`, `pay` ...) or whose fields are secrets.                                                                                 | The mark lowers the questions asked; it must be true.    |
| `oversized`              | A description over 2,000 characters, a name over 64, a field schema over 8,000 (that tool is also not offered to the model).                                                                                             | Room to hide instructions.                               |
| `other-script`           | A tool whose registering script came from another origin than the page (the host is named). Only on sites you allowed, from the next page load after the early script is in place (see below).                           | A script of another site can add or change a tool.       |
| `changed`                | A tool whose name, title, description, fields, hints or form promise differ from the first definition this panel saw on that site. The registering script is not part of this comparison; rule `other-script` covers it. | A page that behaves well first and swaps the tool later. |

### Which script added a tool (rule `other-script`)

On a site you allowed, and where the extension has access to the site (the Allow button or Add WebMCP
to this site; the toolbar button alone gives no such access), a small script of the extension runs in
the page before the page's own scripts. It wraps `registerTool`. At each registration it reads the
call stack and keeps the origin of the script that made the call, with the tool's name and the start of
its description. It does this before the browser is asked to register the tool, so no listing can show
the tool without its record. When the tool list is read, a tool whose script came from another origin
than the page gets the finding `other-script` and the sentence "A script from another site (host) added
this tool." Like every finding it is shown in the list and in the question.

"Asked about every time" holds as follows. The question is decided from the list read at the moment of
the call, not from the list the model chose from: a tool that carries any finding then is asked about,
even if it was listed without one. The registering script is part of what the question compares, so a
change of script between the listing and the call (a third-party script that unregisters a tool and
registers it again) refuses the call like any other change of the tool. A finding that appears while the
question is on screen also refuses the call, because the question did not show it. A tool that was
registered before the early script ran has no record and gets no mark (see Gaps).

The script is the same whether the browser has WebMCP or not. On a site where the polyfill of "Add
WebMCP to this site" runs, the same recorder is part of that script. A site you allow while its page
is open gets the script from the next page load. Code: `src/adapters/script-source.ts`,
`src/adapters/early-scripts.ts`, `src/entries/content-early.ts`. Tests:
`test/adapters/script-source.test.ts`, `test/adapters/early-scripts.test.ts`,
`test/core/tool-review-script.test.ts`, conformance case c17.

### The line about other sites' scripts (every page the panel reads)

On every page the panel can read, the tools list also shows one line when the page runs scripts from other origins: "This
page also runs scripts from N other sites: a.example, b.example. Any of them can add or change a tool."
The hosts come from the page's script elements and the browser's list of loaded resources, at most 16,
each once, with the full count of the other hosts (those that cannot be shown, such as an address
with a user name in it, are counted but not named; when none can be named, the line gives only the
number: "This page also runs scripts from 3 other sites."). This line is information only. It adds no finding, causes no question
and changes no rule about when you are asked: most pages load such scripts, and a question on every
page would teach you to press Allow. The hosts are page data: their count, length and characters are
checked where the message arrives, and they are shown as text. Code: `src/adapters/page-scripts.ts`.

The model is told nothing of either: its prompt is the same with or without them
(`test/core/tool-review-script.test.ts`).

The review is bounded in time and size: each text is cut at 12,000 characters, at most 300 texts are
read, and the field schema is read to a depth of 8.

## What a finding changes

- The tools list and the detail view mark the tool **check** and give each reason in plain words.
- The question before a call starts with "Look twice before you allow" and the reasons.
- `mustAsk`: the tool is asked about even with "Ask once per site per session for read-only tools", and a tool that
  changed after it was listed is refused. The check, made at the call and again after the question, compares
  name, title, description, fields, hints, form flags and the registering script.
- The review is written by WebAIAssist into the tool (`review`); a page cannot send one: it is removed from
  every tool the page lists.
- The developer report ("Copy report") lists every finding in its "Security review flags" section.

Other tool facts that belong with the review:

- A tool with the page's `debugging` hint is listed for you, marked **for developers**, and is not offered to
  the model. You can still run it by hand.
- A tool the page marks `consequentialHint` is asked about **twice**: "Run the tool X?", then "Are you sure
  about X?". Only that mark brings the second question.
- A form tool says "The page waits for you to press Submit" (or that the browser submits it) and warns about
  password, payment and personal fields.
- A tool of a same-origin frame is neither listed nor run, and cannot shadow a tool of the top window.

## Tools not offered to the model

A tool is listed on the card as "not offered to the model", with the reason, and can still be run by hand,
when:

- its name, its description, a field name or a value the model must copy exactly (`enum`, `const`, `default`, examples)
  has text that could pass for the assistant's own markers, or hidden characters. Descriptions and
  titles inside the field schema are cleaned like any page text instead, so example markup such as
  `</svg>` does not stop a tool, and an emoji with its presentation character (🌶️) is not a
  hidden character;
- its field schema is over 8,000 characters;
- the whole tool list given to the model would pass 24,000 characters (tools beyond the cap).

The caps bound what a page can make each request cost (OWASP LLM10, unbounded consumption). Proof:
`test/core/tool-offer-cap.test.ts`, `test/ui/panel-not-offered.test.ts`.

## Comparison with OWASP

Read on 14 Nov 2026 (see [SOURCES.md](SOURCES.md), section 24). The reviews cover what a browser extension
can see: the definition of a tool. Other parts of each list are about training, retrieval, servers or
identity and are not in the reach of this extension.

OWASP Top 10 for LLM Applications 2025 ([genai.owasp.org/llm-top-10](https://genai.owasp.org/llm-top-10/)):

| OWASP item                        | What WebAIAssist does                                                                                                                          | Gap                                                                           |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| LLM01 Prompt Injection            | Rules `instructions`, `hidden-characters`, `encoded`, `names-other-tool`; all page text is fenced as untrusted data; turn markers are refused. | The rules catch known shapes; a calm, honest-looking instruction is not seen. |
| LLM03 Supply Chain                | `changed` flags a tool that is not the one first seen; `look-alike` flags imitation.                                                           | A first definition that is already hostile is judged by the rules only.       |
| LLM05 Improper Output Handling    | Results are shown as text, never as HTML; the model's call is checked against the tool's own fields before it is asked.                        | Results of tools are not reviewed for instructions.                           |
| LLM06 Excessive Agency            | Only the open page's own tools; every call confirmed; `consequentialHint` asked twice; flagged tools always asked; no new permission.          | The page decides what its tool does; the extension cannot see inside it.      |
| LLM10 Unbounded Consumption       | A tool with a field schema over 8,000 characters is not offered to the model; the tool list given to it is capped at 24,000 characters.        | The caps bound the tool list only; the step limit bounds the rest.            |
| LLM02, LLM04, LLM07, LLM08, LLM09 | Not in scope of a tool review (no training, retrieval or hidden prompt of the page).                                                           | A flood of 150 tools is listed, not flagged.                                  |

OWASP Top 10 for Agentic Applications 2026 (published 9 Dec 2025,
[genai.owasp.org](https://genai.owasp.org/resource/owasp-top-10-for-agentic-applications-for-2026/)):

| OWASP item                           | What WebAIAssist does                                                                                                               | Gap                                                                  |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| ASI01 Agent Goal Hijack              | `instructions`, `hidden-characters`, `names-other-tool`; the user's question before every call.                                     | A small model can still be steered in its answer (not in its calls). |
| ASI02 Tool Misuse and Exploitation   | `look-alike` (tool name impersonation), `read-only-contradicted`, `changed` (tool poisoning), arguments checked against the schema. | The tool's own code is not read.                                     |
| ASI09 Human-Agent Trust Exploitation | The question shows the exact tool, site and raw arguments with hidden characters revealed; reasons in plain words.                  | The user can still press Allow.                                      |

The titles of the agentic list are those of its ASI items as published by the project and quoted by secondary
pages; the project's own page read on the day gave the date but not the list (SOURCES.md, section 24).

## Comparison with WebMCP Explorer

WebMCP Explorer (github.com/CorsenAI/webmcp-explorer) states thirteen rule families (WMCP-SEC-001 to 013). Its
README names these topics: prompt-injection indicators, hidden or look-alike characters, consequential
actions without hints, read-only claims contradicted by the source code, declarative forms that submit hidden
business fields, untrusted content, `exposedTo` lists and frames, text beyond Chrome's budgets, and changes in
registered contracts. The individual rule texts were not read.

| Explorer topic                              | In WebAIAssist                                                                                      |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Prompt-injection indicators                 | `instructions`, `names-other-tool`, `link`, `encoded`.                                              |
| Hidden or look-alike characters             | `hidden-characters`, `look-alike`; a tool whose name or fields carry them is listed as not offered. |
| Consequential actions without hints         | A tool with no `readOnlyHint` counts as one that changes something and is asked about; no flag.     |
| Read-only claims contradicted by the source | `read-only-contradicted` reads the name, title and field names only, not the page's code.           |
| Declarative forms that submit hidden fields | Not checked; forms say they wait for Submit and warn about sensitive fields.                        |
| Untrusted content                           | `untrustedContentHint` is shown as "page content"; all results are fenced as untrusted.             |
| `exposedTo` lists and frames                | Frames: tools of another window than the page's own are neither listed nor run.                     |
| Text beyond Chrome's budgets                | `oversized`.                                                                                        |
| Changes in registered contracts             | `changed`.                                                                                          |

## Gaps (stated plainly)

- Rule `read-only-contradicted` reads the name, the title and field names, not the description verbs and not
  the code. A tool called `list_orders` is not flagged; a destructive tool called `tidy` marked read-only is.
- Verbs in the list are words: `reject` or `remove` in the name of a read-only tool is flagged even when the tool
  is harmless (the conformance page has two such tools; they are asked about).
- There is no check of meaning: an honest-looking description that lies is not seen.
- A flood (150 tools) is listed, not flagged.
- A tool with a turn marker or a hidden character in its **name or fields** is listed as "not offered to the
  model" with the reason; it is not sent to the model and can be run by hand.
- The model still sees the description of a flagged tool. Withholding the description of a tool flagged
  `instructions` from the model was not built (suggestion).
- Results of tools are not reviewed here; they are fenced as untrusted data.
- `changed` remembers definitions for this panel only (at most 2,000 tools); a new panel starts again. It compares
  the definition alone, so a site you allow while its page is open does not have every tool marked "changed"
  when the early script first records its registering script.
- At most 2,000 script entries of a page are read, so the count of other sites can be low on a page with more.
- A registration that the browser refuses still leaves its record, so a refused attempt by another site's
  script can mark the page's own tool (the review asks rather than hides). At most 4 records are kept for a
  tool name and 512 in all, so a script that floods registrations can push a record out.
- A site whose own tools are registered by a script served from another host of the same company (a CDN or a
  subdomain such as `static.shop.example`) has every tool asked about on every call; the question names that
  host.
- The recorder reads the tool's name and description before the browser does. A page whose object answers
  differently each time can make the record differ from what is registered.
- The review is in English; the word lists are English.
- **Who added a tool** is a hint, not proof. A mark is a reason to look twice; no mark proves nothing.
  - An inline script that another script added to the page looks like the page's own script, so a tool it
    registers is not marked.
  - A script on the page can change a tool after it was registered (for example through the tool's own
    object). The mark names the script that registered it, not the one that changed it later. The rule
    `changed` sees a changed definition, not who changed it.
  - A tool declared by a form has no registering script and is never marked.
  - The page can imitate the report: it can forge a call stack or replace the tool's registration before
    the early script runs, and so hide a mark or add a false one.
  - Where the extension has no early script (a site allowed only with the toolbar button, a page that
    makes its WebMCP interface after the early script ran, a page loaded before the site was allowed), no
    tool is marked.
  - The early script sees the immediate caller of `registerTool`. A page script that calls a library
    which registers the tool shows the library.
  - The other-sites line counts scripts that the page's own elements and the browser's resource list show.
    A script the page hid or loaded through a worker or a frame is not in it. The page can change what
    those lists say, so it can hide a host or invent one. The browser's resource list holds 250 entries
    by default; when it is full, scripts added later do not show in it. An address longer than 4,096
    characters is not counted.
  - The extension's own marks can be seen by the page: it can tell that the extension is installed and
    that the site is allowed (the recorder leaves a named property on the window and wraps
    `registerTool`).
  - A script that knows how the mark is made can avoid it: a script loaded from a `data:` address, a
    function name written to look like an address, or a registration made before the early script ran.
    A frame it cannot place (a `data:` script) ends the search with no answer, so no mark.
  - Two scripts that register the same definition under the same name (or a registration the browser
    refused) are told apart by asking: the other-origin script is named. This can name a script whose
    registration was refused.
  - The record is kept for the name and the start of the description. A tool whose description was
    changed after it was registered has no usable record and no mark.
  - The early script is registered for the host, and Chrome's match patterns do not bind a port: an
    allowed `https://a.example` gets the script on its other ports too. It only notes which script
    registers each tool; nothing is sent, and the panel still reads only allowed sites.

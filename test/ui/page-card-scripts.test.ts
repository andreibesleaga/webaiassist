// @vitest-environment jsdom
// SPDX-License-Identifier: Apache-2.0
// The line about scripts from other sites must reach the user also on a page with no tools, and
// the tool list must look as before on a page with tools or with neither. Every case is drawn in
// both orders (scripts first, tools first) because the card is redrawn page after page.
import { beforeEach, describe, expect, it } from 'vitest';
import { toolRow } from '../../src/core/tool-card';
import { bindToolsToggle, renderCard, type CardView } from '../../src/ui/page-card';
import { byId, click, loadPage } from './dom';

const row = toolRow({ name: 'list_items', description: 'Lists.' });
const scripts = { hosts: ['cdn.example'], count: 1 };
const base: CardView = {
  tools: [],
  looking: false,
  node: false,
  blocked: false,
  overridden: false,
  canOverride: true,
};
const draw = (view: Partial<CardView>): void => renderCard(document, { ...base, ...view });
const withScripts = { scripts };
const withTools = { tools: [row] };

function hiddenAncestor(element: HTMLElement): boolean {
  for (let node: HTMLElement | null = element; node; node = node.parentElement) {
    if (node.hidden) return true;
  }
  return false;
}

describe('the card with scripts from other sites', () => {
  beforeEach(() => {
    loadPage('sidepanel.html');
    bindToolsToggle(document);
  });

  it('shows the line, with no hidden parent, when the page has scripts and no tools', () => {
    draw(withScripts);
    expect(byId('tools-scripts').textContent).toContain('cdn.example');
    expect(hiddenAncestor(byId('tools-scripts'))).toBe(false);
    expect(byId('tools-toggle').hidden).toBe(true);
    expect(byId('tools-note').hidden).toBe(true);
  });

  it('keeps the list closed behind the button when the page has tools and scripts', () => {
    draw({ ...withTools, ...withScripts });
    expect(byId('tools-toggle').hidden).toBe(false);
    expect(byId('tools-toggle').getAttribute('aria-expanded')).toBe('false');
    expect(byId('tools-list').hidden).toBe(true);
    click('tools-toggle');
    expect(byId('tools-toggle').getAttribute('aria-expanded')).toBe('true');
    expect(hiddenAncestor(byId('tools-scripts'))).toBe(false);
    expect(byId('tools-note').hidden).toBe(false);
  });

  it('looks as before when the page has neither tools nor scripts', () => {
    draw({});
    expect(byId('tools-list').hidden).toBe(true);
    expect(byId('tools-toggle').hidden).toBe(true);
    expect(byId('tools-toggle').getAttribute('aria-expanded')).toBe('false');
    expect(byId('tools-scripts').hidden).toBe(true);
    expect(byId('tools-scripts').textContent).toBe('');
  });

  it('is the same whichever page was drawn before: scripts only, then tools', () => {
    draw(withScripts);
    draw({ ...withTools, ...withScripts });
    expect(byId('tools-list').hidden).toBe(true);
    expect(byId('tools-toggle').hidden).toBe(false);
    expect(byId('tools-toggle').getAttribute('aria-expanded')).toBe('false');
    click('tools-toggle');
    expect(hiddenAncestor(byId('tools-scripts'))).toBe(false);
  });

  it('is the same whichever page was drawn before: tools, then scripts only', () => {
    draw({ ...withTools, ...withScripts });
    click('tools-toggle');
    draw(withScripts);
    expect(hiddenAncestor(byId('tools-scripts'))).toBe(false);
    expect(byId('tools-toggle').hidden).toBe(true);
    draw({});
    expect(byId('tools-list').hidden).toBe(true);
    expect(byId('tools-toggle').getAttribute('aria-expanded')).toBe('false');
  });
});

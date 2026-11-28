// SPDX-License-Identifier: Apache-2.0
// What the page card knows once the page has been read: the title, the site's facts and the
// scripts of other sites. Each part is left out until it is known.
import type { PanelController } from './panel-controller';
import type { CardView } from './page-card';

export function knownParts(state: PanelController['state']): Partial<CardView> {
  const { page, site } = state;
  return {
    ...(page?.title === undefined ? {} : { title: page.title }),
    ...(site?.facts ? { facts: site.facts } : {}),
    ...(page?.info?.scripts ? { scripts: page.info.scripts } : {}),
  };
}

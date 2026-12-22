import { expect, type Page } from '@playwright/test';
import { sidebarContextMenuZh as text } from '../../src/renderer/locales/sidebarContextMenu.zh-CN';
import { clickSidebarAction } from './sidebar-menu';

/** 以完整导航身份定位，覆盖跨库同名表、带句点的标识符和 PostgreSQL 限定名。 */
export async function tableMenu(page: Page, id: string, database: string, table: string, central = false) {
  const row = (kind: string, db: string | null, name: string | null) => page.locator(central ? '.object-browser:visible' : '.sidebar')
    .locator('[data-sidebar-node=' + JSON.stringify(JSON.stringify([id, db, kind, name])) + ']');
  if (!central) {
    for (const element of [row('connection', null, null), row('database', database, null)]) {
      const label = element.locator(':scope > .tree-label');
      await expect(label).toBeVisible();
      if (await label.getAttribute('aria-expanded') !== 'true') await label.click();
    }
  }
  const element = row('table', database, table);
  await expect(element).toBeVisible({ timeout: 15000 });
  return {
    element,
    action: (key: 'setSource' | 'changeSource' | 'clearSource' | 'compareData' | 'compareStructure' | 'transferData') =>
      clickSidebarAction(element, { name: text[key], exact: true }),
  };
}

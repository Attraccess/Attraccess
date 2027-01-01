import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BUILT_IN_DASHBOARD_PAGE_PATHS, BUILT_IN_DASHBOARD_WIDGET_IDS } from './dashboard-items';

describe('BUILT_IN_DASHBOARD_PAGE_PATHS', () => {
  it('lists exactly the internal pages of the frontend sidebar and the unlisted pinnable pages', () => {
    const pathsIn = (file: string) => {
      const source = readFileSync(join(__dirname, '../../../frontend/src/app', file), 'utf8');
      return [...source.matchAll(/path: '(\/[^']*)'/g)].map(([, path]) => path);
    };
    const sidebarPaths = pathsIn('layout/sidebar/navigation.tsx').filter((path) => path !== '/dashboard');
    const unlistedPaths = pathsIn('dashboard/unlistedPinnablePages.ts');

    expect(unlistedPaths).toContain('/csv-export');
    expect(sidebarPaths).not.toContain('/csv-export');
    expect([...BUILT_IN_DASHBOARD_PAGE_PATHS].sort()).toEqual([...sidebarPaths, ...unlistedPaths].sort());
  });
});

describe('BUILT_IN_DASHBOARD_WIDGET_IDS', () => {
  it('lists exactly the widgets of the frontend registry', () => {
    const registry = readFileSync(join(__dirname, '../../../frontend/src/app/dashboard/widgets/ids.ts'), 'utf8');
    const widgetIds = [...registry.matchAll(/^\s+'([a-z0-9-]+)',$/gm)].map(([, id]) => id);

    expect(widgetIds.length).toBeGreaterThan(0);
    expect([...BUILT_IN_DASHBOARD_WIDGET_IDS].sort()).toEqual(widgetIds.sort());
  });
});

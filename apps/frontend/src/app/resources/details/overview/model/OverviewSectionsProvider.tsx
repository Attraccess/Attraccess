import { PluginLiveUpdatesIdentityProvider, RESOURCE_OVERVIEW_SLOT } from '@attraccess/plugins-frontend-sdk';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { PropsWithChildren, useCallback, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useMediaQuery } from '../../../../../hooks/useIsDesktop';
import { PluginSlotBoundary } from '../../../../plugins/PluginSlotBoundary';
import { SectionDrawer } from '../components/SectionDrawer';
import de from '../resourceOverview.de.json';
import en from '../resourceOverview.en.json';
import { bySeverity } from './attention';
import { SectionProbe } from './SectionProbe';
import { OverviewSectionsContext, OverviewSectionsValue } from './sectionsContext';
import type { AttentionEntry, OverviewSection, OverviewSectionDef, SectionState } from './types';
import { useCoreSections } from './useCoreSections';
import { usePluginSections } from './usePluginSections';
import { useResourceViewer } from './useResourceViewer';

/** The app shell's mobile breakpoint. */
const PHONE_QUERY = '(max-width: 47.999rem)';

/**
 * Collects every section of one resource page (core and plugins), so the header, tabs, overview and drawer
 * read the same state.
 */
export function OverviewSectionsProvider({
  resourceId,
  children,
}: Readonly<PropsWithChildren<{ resourceId: number }>>) {
  const { t } = useTranslations({ en, de });
  const viewer = useResourceViewer(resourceId);
  const core = useCoreSections(viewer);
  const plugins = usePluginSections(viewer.canUpdate, t('sections.plugin'));
  const isPhone = useMediaQuery(PHONE_QUERY, false);
  const { pathname } = useLocation();

  // Keyed per resource, so a navigation to another resource never shows the last one's states.
  const [states, setStates] = useState<Record<string, SectionState>>({});
  const [dropped, setDropped] = useState<ReadonlySet<string>>(new Set());
  const [open, setOpen] = useState<{ key: string; pathname: string } | null>(null);

  const onState = useCallback((key: string, state: SectionState | null) => {
    setStates((previous) => {
      if (state) return { ...previous, [key]: state };
      if (!(key in previous)) return previous;
      const next = { ...previous };
      delete next[key];
      return next;
    });
  }, []);
  const dropSection = useCallback((key: string) => setDropped((previous) => new Set(previous).add(key)), []);
  const openSection = useCallback((key: string) => setOpen({ key, pathname }), [pathname]);
  const closeSection = useCallback(() => setOpen(null), []);

  // The plugins' manage tiles come before Usage and Settings.
  const defs: OverviewSectionDef[] = useMemo(() => {
    const tail = core.findIndex((def) => def.key === 'usage' || def.key === 'settings');
    const at = tail < 0 ? core.length : tail;
    return [...core.slice(0, at), ...plugins, ...core.slice(at)];
  }, [core, plugins]);

  const sections = useMemo<OverviewSection[]>(
    () =>
      defs.flatMap((def) => {
        if (dropped.has(def.key)) return [];
        if (!def.useSection) return [{ ...def, state: {} }];
        const state = states[def.key];
        return state && !state.isEmpty ? [{ ...def, state }] : [];
      }),
    [defs, states, dropped],
  );

  const attention = useMemo<AttentionEntry[]>(
    () =>
      bySeverity(
        sections.flatMap((section) =>
          (section.state.attention ?? []).map((item) => ({
            ...item,
            id: `${section.key}:${item.id}`,
            source: section.title,
          })),
        ),
      ),
    [sections],
  );

  const isManager =
    viewer.canUpdate ||
    viewer.canManageMaintenance ||
    viewer.isIntroducer ||
    viewer.canManageAccess ||
    viewer.canManageBilling;
  const hasManagerRegion = isManager && (attention.length > 0 || sections.some((section) => section.zone === 'manage'));

  const value = useMemo<OverviewSectionsValue>(
    () => ({
      resourceId,
      sections,
      attention,
      hasManagerRegion,
      isPhone,
      // A link followed from the drawer closes it.
      openKey: open && open.pathname === pathname ? open.key : null,
      openSection,
      closeSection,
      dropSection,
    }),
    [
      resourceId,
      sections,
      attention,
      hasManagerRegion,
      isPhone,
      open,
      pathname,
      openSection,
      closeSection,
      dropSection,
    ],
  );

  const context = useMemo(() => ({ resourceId }), [resourceId]);

  return (
    <OverviewSectionsContext.Provider value={value}>
      {defs.map((def) => {
        if (!def.useSection || dropped.has(def.key)) return null;
        const probe = <SectionProbe def={{ ...def, useSection: def.useSection }} context={context} onState={onState} />;
        return (
          <PluginSlotBoundary
            key={def.key}
            slotId={RESOURCE_OVERVIEW_SLOT}
            pluginName={def.plugin?.pluginName ?? 'core'}
            contributionKey={def.plugin?.contributionKey ?? def.key}
            onError={() => dropSection(def.key)}
          >
            {def.plugin ? (
              <PluginLiveUpdatesIdentityProvider name={def.plugin.manifestName}>
                {probe}
              </PluginLiveUpdatesIdentityProvider>
            ) : (
              probe
            )}
          </PluginSlotBoundary>
        );
      })}
      {children}
      <SectionDrawer />
    </OverviewSectionsContext.Provider>
  );
}

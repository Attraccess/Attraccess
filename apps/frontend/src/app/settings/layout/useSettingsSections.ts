import { useMemo } from 'react';
import { useAuth } from '../../../hooks/useAuth';
import { useLicensedModules } from '../../../components/licenseRefusal/useLicensedModules';
import { SETTINGS_GROUPS, SETTINGS_SECTIONS, type SettingsGroupKey, type SettingsSectionDef } from './settingsSections';

export interface SettingsGroup {
  key: SettingsGroupKey;
  sections: SettingsSectionDef[];
}

/**
 * The registry narrowed to what this operator may open and what the license has in effect, in group order. Groups that end up empty
 * drop out, so the directory never shows a heading with nothing under it.
 *
 * Kept out of `settingsSections.ts` so the registry stays a plain module the spec can import
 * without dragging in auth and react-query.
 */
export function useSettingsSections(): { sections: SettingsSectionDef[]; groups: SettingsGroup[] } {
  const { hasPermission } = useAuth();
  const { isModuleLicensed } = useLicensedModules();

  return useMemo(() => {
    const sections = SETTINGS_SECTIONS.filter(
      (section) =>
        hasPermission(section.permission) && (!section.licenseModule || isModuleLicensed(section.licenseModule)),
    );
    const groups = SETTINGS_GROUPS.map((key) => ({
      key,
      sections: sections.filter((section) => section.group === key),
    })).filter((group) => group.sections.length > 0);

    return { sections, groups };
  }, [hasPermission, isModuleLicensed]);
}

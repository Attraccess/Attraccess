import {
  DataTableCell,
  dataTableRowProps,
  PINNED_ACTIONS_CELL_CLASS,
  TableRowActions,
} from '@attraccess/plugins-frontend-ui';
import type { InstalledNpmPluginDto, LoadedPluginManifest } from '@attraccess/react-query-client';
import { Chip, TableCell, TableRow, Tooltip, TooltipContent, TooltipTrigger } from '@heroui/react';
import { AlertTriangle, CheckCircle2, History, Info, KeyRound, Trash2 } from 'lucide-react';
import { useModuleName } from '../../../../../components/licenseRefusal/useModuleName';
import { PluginClassificationBadge } from '../PluginClassificationBadge';
import type { FailedPlugin, MarketplaceDetailRequest, VersionPlugin } from '../types';
import { InstalledFromFileBadge } from './InstalledFromFileBadge';
import { usePluginsTranslations } from '../usePluginsTranslations';

interface Props {
  plugin: LoadedPluginManifest;
  /** The npm record of this plugin, when it was installed from a registry. */
  installed: InstalledNpmPluginDto | undefined;
  onShowError: (plugin: FailedPlugin) => void;
  onShowDetails: (request: MarketplaceDetailRequest) => void;
  onManageVersion: (plugin: VersionPlugin) => void;
  onDelete: (pluginId: string) => void;
}

export function PluginRow({ plugin, installed, onShowError, onShowDetails, onManageVersion, onDelete }: Props) {
  const { t } = usePluginsTranslations();
  const moduleName = useModuleName();
  const missingModules = plugin.missingLicenseModules ?? [];
  // Every missing module is only switched off: the license covers the plugin.
  const isSwitchedOff = missingModules.length > 0 && missingModules.length === plugin.disabledLicenseModules?.length;
  const licenseNote = isSwitchedOff ? 'moduleOff' : 'licenseMissing';
  // Only a plugin installed from a registry has marketplace details; the row opens them like the ⋮ Details item.
  // Details and versions belong to the npm package, whose name can differ from the loaded plugin's.
  const showDetails = installed
    ? () => onShowDetails({ name: installed.name, registryId: installed.registryId ?? 'npm' })
    : undefined;
  // Such a directory came from a registry; without its record nothing is known about it.
  const isRegistryDirectory = plugin.pluginDirectory?.startsWith('npm-') ?? false;
  return (
    // The id is per plugin directory: a refused 1.x copy and a valid 2.0 copy of the same name are both listed, and
    // the table drops rows with a duplicate key.
    <TableRow key={plugin.id} id={plugin.id} {...dataTableRowProps({ onAction: showDetails })}>
      <TableCell>
        <div className="flex flex-wrap items-center gap-2">
          {/* A plugin whose name cannot be read is listed under its directory, which can be such a token (see below). */}
          <span className="wrap-anywhere">{plugin.name}</span>
          {installed ? (
            <PluginClassificationBadge classification={installed.classification} />
          ) : isRegistryDirectory ? null : (
            <InstalledFromFileBadge />
          )}
        </div>
        {plugin.status === 'license_missing' ? (
          <p className="mt-1 text-xs text-muted" data-cy={`plugins-list-license-missing-${plugin.id}`}>
            {missingModules.length
              ? t(`status.${licenseNote}Modules`, {
                  count: missingModules.length,
                  modules: missingModules.map(moduleName).join(', '),
                })
              : t('status.licenseMissingRequired')}
          </p>
        ) : null}
        {installed?.registryUrl ? (
          <p className="mt-1 break-all text-xs text-muted md:hidden">{installed.registryUrl}</p>
        ) : null}
      </TableCell>
      <TableCell>
        {/* A plugin whose plugin.json cannot be read has no version. */}
        {plugin.version ? (
          <Chip variant="soft" color="accent">
            {plugin.version}
          </Chip>
        ) : (
          '-'
        )}
        {installed?.updateCheck?.state === 'available' ? (
          <Chip variant="soft" color="warning">
            {t('updatePolicy.available')}
          </Chip>
        ) : null}
      </TableCell>
      {/* npm directories are an opaque `npm-<base64>` token and registry URLs have no spaces: let both break anywhere so
          they do not set the column's minimum width. */}
      <TableCell className="hidden sm:table-cell break-all">{plugin.pluginDirectory || '-'}</TableCell>
      <TableCell className="hidden sm:table-cell">
        {plugin.permissions && plugin.permissions.length > 0 ? (
          <div className="flex flex-wrap gap-1" data-cy={`plugins-list-permissions-${plugin.id}`}>
            {plugin.permissions.map((permission) => (
              <Chip key={permission} variant="soft" color="warning">
                {permission}
              </Chip>
            ))}
          </div>
        ) : (
          // Without a version its plugin.json could not be read, so its permissions are unknown.
          <span className="text-muted">{plugin.version ? t('noPermissions') : '-'}</span>
        )}
      </TableCell>
      <TableCell className="hidden md:table-cell break-all text-xs text-muted">
        {installed?.registryUrl ?? '-'}
      </TableCell>
      {/* The error status is a plain button: DataTableCell keeps it from also opening the row's details. */}
      <DataTableCell>
        {plugin.status === 'error' ? (
          <button
            type="button"
            className="rounded-medium outline-none focus-visible:ring-2 focus-visible:ring-focus"
            onClick={() =>
              onShowError({
                id: plugin.id,
                name: plugin.name,
                error: plugin.error ?? '',
                refused: plugin.refused === true,
              })
            }
            aria-label={t('status.viewError', { pluginName: plugin.name })}
            data-cy={`plugins-list-status-${plugin.id}`}
          >
            <Tooltip>
              <Chip variant="soft" color="danger">
                <span className="inline-flex items-center gap-1">
                  <AlertTriangle size={14} />
                  {plugin.refused ? t('status.refused') : t('status.error')}
                </span>
              </Chip>
              <TooltipContent>{t('status.errorTooltip')}</TooltipContent>
            </Tooltip>
          </button>
        ) : plugin.status === 'license_missing' ? (
          // An expected state, not a failure: the plugin needs a license the installation does not have.
          <Tooltip>
            <TooltipTrigger tabIndex={0}>
              <Chip variant="soft" color="warning" data-cy={`plugins-list-status-${plugin.id}`}>
                <span className="inline-flex items-center gap-1">
                  <KeyRound size={14} />
                  {t(`status.${licenseNote}`)}
                </span>
              </Chip>
            </TooltipTrigger>
            <TooltipContent>{t(`status.${licenseNote}Tooltip`)}</TooltipContent>
          </Tooltip>
        ) : plugin.status === 'loaded' ? (
          <Chip variant="soft" color="success" data-cy={`plugins-list-status-${plugin.id}`}>
            <span className="inline-flex items-center gap-1">
              <CheckCircle2 size={14} />
              {t('status.loaded')}
            </span>
          </Chip>
        ) : (
          <Chip variant="soft" color="default" data-cy={`plugins-list-status-${plugin.id}`}>
            {t('status.unknown')}
          </Chip>
        )}
      </DataTableCell>
      <TableCell className={PINNED_ACTIONS_CELL_CLASS}>
        <TableRowActions
          itemName={plugin.name}
          data-cy={`plugins-list-actions-button-${plugin.id}`}
          actions={[
            {
              key: 'details',
              label: t('marketplace.details'),
              icon: Info,
              isHidden: !installed,
              onPress: () => showDetails?.(),
              'data-cy': `plugins-list-details-button-${plugin.id}`,
            },
            {
              key: 'manageVersion',
              label: t('manageVersion'),
              icon: History,
              isHidden: !installed,
              onPress: () => installed && onManageVersion(installed),
              'data-cy': `plugins-list-manage-version-button-${plugin.id}`,
            },
            {
              key: 'delete',
              label: t('deleteTooltip'),
              icon: Trash2,
              tone: 'danger',
              onPress: () => onDelete(plugin.id),
              'data-cy': `plugins-list-delete-plugin-button-${plugin.id}`,
            },
          ]}
        />
      </TableCell>
    </TableRow>
  );
}

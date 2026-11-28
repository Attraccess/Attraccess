import type {
  MarketplacePluginDto,
  PluginDependencyPlanDto,
  ResolvedPluginDependencyDto,
} from '@attraccess/react-query-client';
import { Alert, AlertContent, AlertDescription, AlertTitle, Checkbox, Label, ModalBody } from '@heroui/react';
import { dependencyError } from '../dependencies/dependencyError';
import { DependencyPlanDetails } from '../dependencies/DependencyPlanDetails';
import { PluginClassificationBadge } from '../PluginClassificationBadge';
import { usePluginsTranslations } from '../usePluginsTranslations';

interface Props {
  plugin: MarketplacePluginDto | null;
  /** The plugin's own entry in the resolved install plan, which can differ from the catalogue listing. */
  planRoot: ResolvedPluginDependencyDto | undefined;
  hasDependencies: boolean;
  dependencyPlan: PluginDependencyPlanDto | undefined;
  planError: unknown;
  isResolvingDependencies: boolean;
  approved: boolean;
  onApprovedChange: (approved: boolean) => void;
  failure: string | null;
}

export function InstallPlan({
  plugin,
  planRoot,
  hasDependencies,
  dependencyPlan,
  planError,
  isResolvingDependencies,
  approved,
  onApprovedChange,
  failure,
}: Props) {
  const { t } = usePluginsTranslations();
  return (
    <ModalBody>
      {plugin ? (
        <div className="flex flex-col gap-3">
          <PluginClassificationBadge classification={planRoot?.classification ?? plugin.classification} />
          <p>{t('marketplace.installDescription')}</p>
          <p>{t('marketplace.source', { registry: planRoot?.registryUrl ?? plugin.registry.url })}</p>
          <p>{t('marketplace.version', { version: planRoot?.version ?? plugin.version ?? '-' })}</p>
          <p>
            {t('marketplace.permissions', {
              permissions: (planRoot?.permissions ?? plugin.permissions).join(', ') || t('noPermissions'),
            })}
          </p>
          {hasDependencies ? (
            <DependencyPlanDetails
              dependencies={planRoot?.dependencies ?? plugin.dependencies ?? []}
              plan={dependencyPlan}
              error={dependencyError(planError)}
              loading={isResolvingDependencies}
            />
          ) : null}
          <Checkbox isSelected={approved} onChange={onApprovedChange} data-cy="marketplace-install-approval">
            <Checkbox.Content>
              <Checkbox.Control>
                <Checkbox.Indicator />
              </Checkbox.Control>
              <Label className="text-sm">{t('marketplace.installApproval')}</Label>
            </Checkbox.Content>
          </Checkbox>
          <p className="text-warning text-sm">{t('marketplace.restartWarning')}</p>
          {failure ? (
            <Alert status="danger">
              <AlertContent>
                <AlertTitle>{t('marketplace.installError')}</AlertTitle>
                <AlertDescription>{failure}</AlertDescription>
              </AlertContent>
            </Alert>
          ) : null}
        </div>
      ) : null}
    </ModalBody>
  );
}

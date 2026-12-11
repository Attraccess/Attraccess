import { Button, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { isNamingRelevant } from '../devices/endpointType';
import { LabelField } from '../devices/LabelField';
import { labelTooLong } from '../devices/labelLimits';
import { useEndpointLabel } from '../devices/useEndpointLabel';
import { MatterTerm } from '../glossary/MatterTerm';
import { useMatterTranslations } from '../i18n';
import { matterDevicePath } from '../matterPaths';
import { useMatterErrorText } from '../useMatterErrorText';
import { finishSession, type CommissioningSessionView } from './api';
import { PartDetails } from './PartDetails';
import { StepHeading } from './StepHeading';
import { usePartDetails } from './usePartDetails';
import { useFocusOnChange } from './useFocusOnChange';

/**
 * Step 3: the device is added. Name it and its parts (written to the device as NodeLabel, where it can be
 * written), or skip: the device stays as it is. `onDone` runs when the page should return to the start of the flow.
 * Parts that only serve the device (root, bridge, power source, software updates) are not offered.
 */
export function FinishStep({ session, onDone }: Readonly<{ session: CommissioningSessionView; onDone: () => void }>) {
  const { t } = useMatterTranslations();
  const errorText = useMatterErrorText();
  const { numbered } = useEndpointLabel();
  const detailsOf = usePartDetails();
  const navigate = useNavigate();
  const [name, setName] = useState(session.nodeLabel ?? '');
  const [partNames, setPartNames] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [saved, setSaved] = useState(false);
  const parts = session.endpoints.filter(
    (endpoint) => endpoint.endpointId !== 0 && endpoint.labelWritable && isNamingRelevant(endpoint),
  );
  const invalid = [name, ...Object.values(partNames)].some(labelTooLong);
  const done = saved || session.finished;
  const container = useFocusOnChange<HTMLDivElement>(done ? 'done' : 'naming');

  const finish = async (withNames: boolean): Promise<boolean> => {
    setBusy(true);
    setError(null);
    try {
      // Only what was changed and is not empty: an untouched name is not written again. A part is compared with its
      // own NodeLabel, not with a Fixed or User Label it shows instead.
      const label = name.trim();
      const endpoints = parts.flatMap((part) => {
        const next = partNames[part.endpointId]?.trim();
        return next && next !== (part.nodeLabel ?? '') ? [{ endpointId: part.endpointId, label: next }] : [];
      });
      await finishSession(
        session.id,
        withNames
          ? {
              ...(session.labelWritable && label && label !== session.nodeLabel ? { label } : {}),
              ...(endpoints.length ? { endpoints } : {}),
            }
          : {},
      );
      setSaved(true);
      return true;
    } catch (failure) {
      setError(failure);
      return false;
    } finally {
      setBusy(false);
    }
  };

  // Opening the device while naming still saves what was typed: a name must not be dropped silently.
  const openDevice = async () => {
    if (!done && !invalid && !(await finish(true))) return;
    navigate(matterDevicePath(session.nodeId as string));
  };
  const deviceLink = session.nodeId ? (
    <Button
      variant="primary"
      isPending={busy}
      isDisabled={!done && invalid}
      onPress={() => void openDevice()}
      data-cy="matter-finish-open-device"
    >
      {t('commissioning.finish.openDevice')}
    </Button>
  ) : null;

  if (done) {
    return (
      <div ref={container} className="mt:flex mt:flex-col mt:gap-3" data-cy="matter-finish-done">
        <StepHeading>{t('commissioning.finish.doneTitle')}</StepHeading>
        <StatusAlert status="success">{t('commissioning.finish.doneText')}</StatusAlert>
        <div className="mt:flex mt:flex-wrap mt:gap-2">
          {deviceLink}
          <Button variant="secondary" onPress={onDone} data-cy="matter-finish-another">
            {t('commissioning.finish.another')}
          </Button>
        </div>
      </div>
    );
  }

  const nameable = session.labelWritable || parts.length > 0;
  return (
    <div ref={container} className="mt:flex mt:flex-col mt:gap-4" data-cy="matter-finish-step">
      <StepHeading>{t('commissioning.finish.title')}</StepHeading>
      {session.attestation?.status === 'overridden' && (
        <StatusAlert status="warning" data-cy="matter-finish-overridden">
          {t('commissioning.finish.overridden')} <MatterTerm term="attestation" />
        </StatusAlert>
      )}
      {!nameable && (
        <p className="mt:text-sm" data-cy="matter-finish-not-nameable">
          {t('commissioning.finish.notNameable')}
        </p>
      )}
      {session.labelWritable && (
        <LabelField
          label={t('commissioning.finish.name')}
          value={name}
          onChange={setName}
          help={t('help.field.name')}
          dataCy="matter-finish-name"
        />
      )}
      {parts.length > 0 && (
        <fieldset className="mt:flex mt:flex-col mt:gap-3" data-cy="matter-finish-endpoints">
          {/* The "?" sits in the intro, not the legend, so the group's accessible name stays the heading alone. */}
          <legend className="mt:font-medium">{t('commissioning.finish.endpoints')}</legend>
          <p className="mt:text-sm" data-cy="matter-finish-endpoints-intro">
            {t('commissioning.finish.endpointsHint')} <MatterTerm term="endpoint" />
          </p>
          {parts.map((part) => {
            // What the part is and can do, so parts of the same type can be told apart before naming them.
            const details = detailsOf(part);
            const hasDetails = details.chip !== null || details.capabilities.length > 0;
            return (
              <LabelField
                key={part.endpointId}
                label={numbered(part)}
                value={partNames[part.endpointId] ?? part.nodeLabel ?? ''}
                placeholder={part.nodeLabel ? undefined : (part.label ?? undefined)}
                onChange={(next) => setPartNames((previous) => ({ ...previous, [part.endpointId]: next }))}
                details={
                  hasDetails ? (
                    <PartDetails {...details} dataCy={`matter-finish-endpoint-${part.endpointId}-details`} />
                  ) : undefined
                }
                dataCy={`matter-finish-endpoint-${part.endpointId}`}
              />
            );
          })}
        </fieldset>
      )}
      {error !== null && (
        <StatusAlert status="danger" title={t('commissioning.finish.failed')} data-cy="matter-finish-error">
          {errorText(error, (code) => `devices.label.error.${code}`)}
        </StatusAlert>
      )}
      <div className="mt:flex mt:flex-wrap mt:gap-2">
        {nameable && (
          <Button
            variant="primary"
            isPending={busy}
            isDisabled={invalid}
            onPress={() => void finish(true)}
            data-cy="matter-finish-save"
          >
            {t('commissioning.finish.save')}
          </Button>
        )}
        <Button variant="tertiary" isDisabled={busy} onPress={() => void finish(false)} data-cy="matter-finish-skip">
          {t(nameable ? 'commissioning.finish.skip' : 'commissioning.finish.done')}
        </Button>
        {deviceLink}
      </div>
    </div>
  );
}

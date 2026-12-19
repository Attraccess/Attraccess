import { Button, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { Description, FieldError, Form, Input, Label, Spinner, TextField } from '@heroui/react';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { getBatteryLevels, saveBatteryLevels, type BatteryLevels } from '../api';
import { errorMessage } from '../errorMessage';
import { useMatterTranslations } from '../i18n';
import { queryKeys } from '../queryKeys';
import { useMatterQuery } from '../useMatterQuery';
import { levelsProblem } from './levelsProblem';

/**
 * The battery levels of the notifications (manage): below "warning" everyone who may see Matter devices gets a low
 * battery notice, below "critical" a critical one. Each is sent once, until the battery is charged or replaced.
 */
export function BatteryLevelsForm() {
  const { t } = useMatterTranslations();
  const queryClient = useQueryClient();
  // Read once: no refetch on window focus, which would disturb an edit.
  const stored = useMatterQuery({
    queryKey: queryKeys.batteryLevels(),
    queryFn: () => getBatteryLevels(),
    enabled: true,
  });
  const [warning, setWarning] = useState('');
  const [critical, setCritical] = useState('');
  const [busy, setBusy] = useState(false);
  // null: nothing saved yet; '' saved; otherwise why saving failed.
  const [result, setResult] = useState<string | null>(null);

  // An edit not saved yet: a later read (e.g. the host refreshing every query) does not overwrite it.
  const edited = useRef(false);
  const adopt = (levels: BatteryLevels) => {
    edited.current = false;
    setWarning(String(levels.warningPercent));
    setCritical(String(levels.criticalPercent));
  };
  const edit = (set: (value: string) => void) => (value: string) => {
    edited.current = true;
    set(value);
  };
  useEffect(() => {
    if (stored.data && !edited.current) adopt(stored.data);
  }, [stored.data]);

  const problem = levelsProblem(warning, critical);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (problem) return;
    setBusy(true);
    setResult(null);
    try {
      const saved = await saveBatteryLevels({ warningPercent: Number(warning), criticalPercent: Number(critical) });
      queryClient.setQueryData(queryKeys.batteryLevels(), saved);
      adopt(saved);
      setResult('');
    } catch (error) {
      setResult(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="mt:flex mt:flex-col mt:gap-3" data-cy="matter-battery-levels">
      <h2 className="mt:text-lg mt:font-semibold">{t('batteryLevels.title')}</h2>
      <p className="mt:text-sm mt:text-muted">{t('batteryLevels.text')}</p>
      <div>
        {stored.loading && <Spinner />}
        {stored.error && (
          <StatusAlert status="danger" title={t('batteryLevels.loadError')}>
            {stored.error}
          </StatusAlert>
        )}
        {stored.data && (
          <Form onSubmit={submit} className="mt:flex mt:flex-col mt:gap-4">
            <div className="mt:flex mt:flex-wrap mt:gap-4">
              <TextField
                type="number"
                value={warning}
                onChange={edit(setWarning)}
                isInvalid={problem === 'warning' || problem === 'order'}
              >
                <Label>{t('batteryLevels.warning')}</Label>
                <Input min={1} max={100} step={1} inputMode="numeric" data-cy="matter-battery-warning" />
                <Description>{t('batteryLevels.warningHint')}</Description>
                {problem === 'warning' && <FieldError>{t('batteryLevels.invalid.warning')}</FieldError>}
                {problem === 'order' && <FieldError>{t('batteryLevels.invalid.order')}</FieldError>}
              </TextField>
              <TextField type="number" value={critical} onChange={edit(setCritical)} isInvalid={problem === 'critical'}>
                <Label>{t('batteryLevels.critical')}</Label>
                <Input min={1} max={99} step={1} inputMode="numeric" data-cy="matter-battery-critical" />
                <Description>{t('batteryLevels.criticalHint')}</Description>
                {problem === 'critical' && <FieldError>{t('batteryLevels.invalid.critical')}</FieldError>}
              </TextField>
            </div>
            {result !== null && (
              <div data-cy="matter-battery-levels-result">
                <StatusAlert
                  status={result === '' ? 'success' : 'danger'}
                  title={t(result === '' ? 'batteryLevels.saved' : 'batteryLevels.saveError')}
                >
                  {result === '' ? undefined : result}
                </StatusAlert>
              </div>
            )}
            <div>
              <Button type="submit" isDisabled={problem !== null} isPending={busy} data-cy="matter-battery-levels-save">
                {t('batteryLevels.save')}
              </Button>
            </div>
          </Form>
        )}
      </div>
    </section>
  );
}

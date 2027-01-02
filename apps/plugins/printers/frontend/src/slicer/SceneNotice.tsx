// What stands in place of a 3D view that cannot be shown.
import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import { usePrinterTranslations } from '../i18n';
import { errorText } from '../shared/errorText';
import type { SceneProblem } from './useScene';

export function SceneNotice({ problem }: { problem: SceneProblem }) {
  const { t, language } = usePrinterTranslations();
  return problem.kind === 'unsupported' ? (
    <StatusAlert status="warning" title={t('slicer.noWebGl')} />
  ) : (
    <StatusAlert status="danger" title={errorText(problem.reason, language)} />
  );
}

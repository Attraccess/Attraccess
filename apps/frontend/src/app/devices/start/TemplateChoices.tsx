import type { CustomDeviceProviderKey } from '@attraccess/application-models';
import { Button } from '@attraccess/plugins-frontend-ui';
import { Card } from '@heroui/react';
import { ArrowLeftIcon, PenLineIcon } from 'lucide-react';
import { deviceTemplatesOf, type DeviceTemplate } from './deviceTemplatesOf';
import { useStartTranslations } from './useStartTranslations';

interface TemplateChoicesProps {
  kind: CustomDeviceProviderKey;
  onEmpty: () => void;
  onTemplate: (template: DeviceTemplate) => void;
  /** Without it there is no way back. */
  onBack?: () => void;
}

/** The ways to a new device of one kind: a template of its own, or an empty form. */
export function TemplateChoices({ kind, onEmpty, onTemplate, onBack }: Readonly<TemplateChoicesProps>) {
  const { t, language } = useStartTranslations();
  return (
    <div className="flex flex-col gap-6" data-cy="device-start-choices">
      {onBack && (
        <Button variant="ghost" size="sm" className="self-start" onPress={onBack} data-cy="device-start-back">
          <ArrowLeftIcon className="size-4" />
          {t('new.back')}
        </Button>
      )}
      <section>
        <h2 className="font-semibold">{t('new.templates')}</h2>
        <p className="mb-3 text-sm text-muted">{t('new.templatesText')}</p>
        <ul className="grid gap-3 sm:grid-cols-2">
          {deviceTemplatesOf(kind).map((template) => (
            <li key={template.id}>
              <Card className="items-start p-3">
                <Button
                  variant="outline"
                  className="h-auto min-h-9 max-w-full whitespace-normal"
                  onPress={() => onTemplate(template)}
                  data-cy={`device-template-${template.id}`}
                >
                  {template.name[language]}
                </Button>
              </Card>
            </li>
          ))}
        </ul>
      </section>
      <section>
        <h2 className="font-semibold">{t('new.other')}</h2>
        <Card className="mt-2 items-start gap-2 p-4">
          <Button variant="secondary" onPress={onEmpty} data-cy="device-start-empty">
            <PenLineIcon className="size-4" />
            {t('new.empty')}
          </Button>
          <p className="text-sm text-muted">{t('new.emptyText')}</p>
        </Card>
      </section>
    </div>
  );
}

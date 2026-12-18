import { Button } from '@attraccess/plugins-frontend-ui';
import { Card } from '@heroui/react';
import { PenLineIcon } from 'lucide-react';
import type { DeviceTemplate } from './deviceTemplate';
import { useStartTranslations } from './useStartTranslations';

interface TemplateChoicesProps<Definition> {
  /** The templates of the kind of device. */
  templates: readonly DeviceTemplate<Definition>[];
  onEmpty: () => void;
  onTemplate: (template: DeviceTemplate<Definition>) => void;
  onCancel: () => void;
  /** Without it there is no way back, as on the first screen. */
  onBack?: () => void;
}

/** The ways to a new device of one kind: a template of its own, or an empty form. */
export function TemplateChoices<Definition>(props: Readonly<TemplateChoicesProps<Definition>>) {
  const { templates, onEmpty, onTemplate, onCancel, onBack } = props;
  const { t, language } = useStartTranslations();
  return (
    <div className="flex flex-col gap-6" data-cy="device-start-choices">
      <section>
        <h2 className="font-semibold">{t('new.templates')}</h2>
        <p className="mb-3 text-sm text-muted">{t('new.templatesText')}</p>
        <ul className="grid gap-3 sm:grid-cols-2">
          {templates.map((template) => (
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
      <div className="flex flex-wrap justify-end gap-2">
        {onBack && (
          <Button variant="secondary" onPress={onBack} data-cy="device-start-back">
            {t('back')}
          </Button>
        )}
        <Button variant="secondary" onPress={onCancel} data-cy="device-start-cancel">
          {t('cancel')}
        </Button>
      </div>
    </div>
  );
}

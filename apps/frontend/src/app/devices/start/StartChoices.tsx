import { CUSTOM_DEVICE_TEMPLATES, type CustomDeviceTemplate } from '@attraccess/application-models';
import { Button } from '@attraccess/plugins-frontend-ui';
import { Card } from '@heroui/react';
import { PenLineIcon, SearchIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { FIND_DEVICES_PATH } from '../shared/devicePaths';
import { useStartTranslations } from './useStartTranslations';

function Choice({ text, children }: Readonly<{ text: string; children: ReactNode }>) {
  return (
    <Card className="items-start gap-2 p-4">
      {children}
      <p className="text-sm text-muted">{text}</p>
    </Card>
  );
}

interface StartChoicesProps {
  onEmpty: () => void;
  onTemplate: (template: CustomDeviceTemplate) => void;
}

/** The ways to a new device. */
export function StartChoices({ onEmpty, onTemplate }: Readonly<StartChoicesProps>) {
  const { t, language } = useStartTranslations();
  const navigate = useNavigate();
  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-4 sm:grid-cols-2">
        <Choice text={t('new.findText')}>
          <Button variant="secondary" onPress={() => navigate(FIND_DEVICES_PATH)} data-cy="device-start-find">
            <SearchIcon className="size-4" />
            {t('new.find')}
          </Button>
        </Choice>
        <Choice text={t('new.emptyText')}>
          <Button variant="secondary" onPress={onEmpty} data-cy="device-start-empty">
            <PenLineIcon className="size-4" />
            {t('new.empty')}
          </Button>
        </Choice>
      </div>
      <section>
        <h2 className="font-semibold">{t('new.templates')}</h2>
        <p className="mb-3 text-sm text-muted">{t('new.templatesText')}</p>
        <ul className="flex flex-wrap gap-2">
          {CUSTOM_DEVICE_TEMPLATES.map((template) => (
            <li key={template.id} className="max-w-full">
              <Button
                variant="outline"
                className="h-auto min-h-9 max-w-full whitespace-normal"
                onPress={() => onTemplate(template)}
                data-cy={`device-template-${template.id}`}
              >
                {template.name[language]}
              </Button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

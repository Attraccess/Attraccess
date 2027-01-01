import { Button, Dropdown, DropdownItem, DropdownItemIndicator, DropdownMenu, DropdownPopover } from '@heroui/react';
import { Globe } from 'lucide-react';
import { useTranslations } from '@attraccess/plugins-frontend-ui';

/** Each language in its own words, whatever the page's language is. */
const LANGUAGES = { en: 'English', de: 'Deutsch' } as const;

/** The language switch of the pages before sign-in. The choice is remembered on this device. */
export function LanguageSwitch() {
  const { t, language, setLanguage } = useTranslations({ en: { label: 'Language' }, de: { label: 'Sprache' } });

  return (
    <Dropdown>
      <Button variant="ghost" aria-label={t('label')} className="gap-1 px-2" data-cy="language-switch">
        <Globe className="size-4" aria-hidden />
        {language.toUpperCase()}
      </Button>
      <DropdownPopover placement="bottom end">
        <DropdownMenu
          aria-label={t('label')}
          selectionMode="single"
          disallowEmptySelection
          selectedKeys={[language]}
          onAction={(key) => setLanguage(key === 'de' ? 'de' : 'en')}
        >
          {Object.entries(LANGUAGES).map(([key, name]) => (
            <DropdownItem key={key} id={key} textValue={name} data-cy={`language-switch-${key}`}>
              <span lang={key}>{name}</span>
              <DropdownItemIndicator />
            </DropdownItem>
          ))}
        </DropdownMenu>
      </DropdownPopover>
    </Dropdown>
  );
}

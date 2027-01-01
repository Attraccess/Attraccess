import { Button, Dropdown, DropdownItem, DropdownItemIndicator, DropdownMenu, DropdownPopover } from '@heroui/react';
import { Globe } from 'lucide-react';
import { useTranslations, type Language } from '@attraccess/plugins-frontend-ui';

/** Each language in its own words, whatever the page's language is. */
const LANGUAGES: { code: Language; name: string }[] = [
  { code: 'en', name: 'English' },
  { code: 'de', name: 'Deutsch' },
];

/** The language switch of the pages before sign-in. The choice is remembered on this device. */
export function LanguageSwitch() {
  const { t, language, setLanguage } = useTranslations({ en: { label: 'Language' }, de: { label: 'Sprache' } });
  const current = language.toUpperCase();

  return (
    <Dropdown>
      {/* The name holds the visible text: voice control goes by it, and it says which language is on. */}
      <Button variant="ghost" aria-label={`${t('label')}: ${current}`} className="gap-1 px-2" data-cy="language-switch">
        <Globe className="size-4" aria-hidden />
        {current}
      </Button>
      <DropdownPopover placement="bottom end">
        <DropdownMenu
          aria-label={t('label')}
          selectionMode="single"
          disallowEmptySelection
          selectedKeys={[language]}
          onAction={(key) => {
            const picked = LANGUAGES.find(({ code }) => code === key);
            if (picked) setLanguage(picked.code);
          }}
        >
          {LANGUAGES.map(({ code, name }) => (
            <DropdownItem key={code} id={code} textValue={name} data-cy={`language-switch-${code}`}>
              <span lang={code}>{name}</span>
              <DropdownItemIndicator />
            </DropdownItem>
          ))}
        </DropdownMenu>
      </DropdownPopover>
    </Dropdown>
  );
}

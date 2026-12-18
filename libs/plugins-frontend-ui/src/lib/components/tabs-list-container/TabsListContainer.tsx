import { Tabs } from '@heroui/react';
import { ComponentProps, useEffect, useRef } from 'react';
import { useTranslations } from '../../i18n';

/** The labels HeroUI hard-codes on the scroll buttons of `Tabs.ListContainer`, by direction; also our English ones. */
const EN = {
  left: 'Scroll tabs left',
  right: 'Scroll tabs right',
  up: 'Scroll tabs up',
  down: 'Scroll tabs down',
} as const;

const DE = {
  left: 'Tabs nach links scrollen',
  right: 'Tabs nach rechts scrollen',
  up: 'Tabs nach oben scrollen',
  down: 'Tabs nach unten scrollen',
} as const;

type Direction = keyof typeof EN;

/**
 * Use this instead of `Tabs.ListContainer`. HeroUI renders the two scroll buttons of the container with fixed English
 * `aria-label`s and offers no way to change them (checked up to @heroui/react 3.2.9), so this wrapper sets the labels
 * in the user's language after render and whenever HeroUI renders them again (for example on a change of orientation).
 */
export function TabsListContainer(props: Readonly<ComponentProps<typeof Tabs.ListContainer>>) {
  const { t, language } = useTranslations({ en: EN, de: DE });
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = ref.current;
    if (!container) return;
    const directions = Object.keys(EN) as Direction[];
    const translate = () => {
      for (const button of container.querySelectorAll<HTMLButtonElement>('button[aria-label]')) {
        const current = button.getAttribute('aria-label');
        const direction = directions.find((candidate) => current === EN[candidate] || current === DE[candidate]);
        if (direction && current !== t(direction)) button.setAttribute('aria-label', t(direction));
      }
    };
    translate();
    const observer = new MutationObserver(translate);
    observer.observe(container, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-label'] });
    return () => observer.disconnect();
  }, [t, language]);

  return <Tabs.ListContainer {...props} ref={ref} />;
}

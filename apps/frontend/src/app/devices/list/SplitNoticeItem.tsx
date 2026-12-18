import { I18nTransComponent } from '@attraccess/plugins-frontend-ui';
import type { DeviceSplitDto } from '@attraccess/react-query-client';
import { Fragment, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { devicePath } from '../shared/devicePaths';
import { useListTranslations } from './useListTranslations';

interface SplitNoticeItemProps {
  split: DeviceSplitDto;
  /** What a half is called now; the fallback is what the update called it. */
  nameOf: (provider: string, id: string, fallback: string) => string;
}

/** Puts links between the words of a list in the language of the page: "A and B", "A, B und C". */
function listOf(links: readonly ReactNode[], language: string): ReactNode[] {
  let next = 0;
  return new Intl.ListFormat(language, { type: 'conjunction' })
    .formatToParts(links.map((_, index) => String(index)))
    .map((part, index) => (part.type === 'element' ? <Fragment key={index}>{links[next++]}</Fragment> : part.value));
}

/** One device the update split: what it used, and a link to each device it became. */
export function SplitNoticeItem({ split, nameOf }: Readonly<SplitNoticeItemProps>) {
  const { t, language } = useListTranslations();
  const { name, httpDeviceId, mqttDeviceId, otherMqttDeviceIds, unresolvedNodes = 0 } = split;
  const halves = [
    ...(httpDeviceId ? [{ provider: 'http', id: httpDeviceId, fallback: t('split.http', { name }) }] : []),
    ...(mqttDeviceId ? [{ provider: 'mqtt', id: mqttDeviceId, fallback: t('split.mqtt', { name }) }] : []),
    ...otherMqttDeviceIds.map((id, index) => ({
      provider: 'mqtt',
      id,
      fallback: t('split.otherMqtt', { name, count: index + 2 }),
    })),
  ];
  const links = halves.map(({ provider, id, fallback }) => (
    <Link key={id} to={devicePath({ provider, id })} className="text-accent hover:underline">
      {nameOf(provider, id, fallback)}
    </Link>
  ));

  return (
    <li className="wrap-anywhere">
      <I18nTransComponent
        i18nKey={httpDeviceId ? 'split.text' : 'split.textServers'}
        values={{ name }}
        t={t}
        components={{ halves: <span>{listOf(links, language)}</span> }}
      />
      {unresolvedNodes > 0 && ` ${t('split.unresolved', { count: unresolvedNodes })}`}
    </li>
  );
}

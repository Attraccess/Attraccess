import { Alert, AlertContent, AlertTitle, Card, Chip, Spinner } from '@heroui/react';
import { DownloadIcon, MonitorIcon } from 'lucide-react';
import { buttonVariants } from '@heroui/styles';
import { Button, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { useGetCompanionVersions } from '@attraccess/react-query-client';
import { useState } from 'react';
import { getBaseUrl } from '../../../api/index';
import { isNotFoundError } from '../../../api/isNotFoundError';
import { useCompanionTranslations } from './useCompanionTranslations';

/** Label for a manifest entry from download.platforms; platforms without a translation show "<platform> <arch>". */
function platformLabel(platform: string, arch: string, t: (key: string) => string): string {
  if (platform === 'win32' || platform === 'windows') return t('download.platforms.windows-x64');
  if (platform === 'darwin' || platform === 'macos')
    return t(arch === 'arm64' ? 'download.platforms.macos-arm64' : 'download.platforms.macos-x64');
  if (platform === 'linux')
    return t(arch === 'arm64' ? 'download.platforms.linux-arm64' : 'download.platforms.linux-x64');
  return `${platform} ${arch}`;
}

const downloadUrl = (platform: string, arch: string) => `${getBaseUrl()}/api/companion/download/${platform}/${arch}`;

export function CompanionDownloadCard() {
  const { t } = useCompanionTranslations();
  const { data: manifest, isLoading: manifestLoading, isFetching, error, refetch } = useGetCompanionVersions();
  // The server answers 404 when it has no downloads; anything else says nothing about them. A new attempt forgets the
  // error, but the button to try again has to stay until it is over.
  const isRefused = !manifest && !!error && !isNotFoundError(error);
  const [hasFailed, setHasFailed] = useState(false);
  if (!isFetching && hasFailed !== isRefused) setHasFailed(isRefused);
  return (
    <Card>
      <Card.Header className="flex flex-col items-start gap-1">
        <div className="flex items-center gap-2 flex-wrap">
          <Card.Title className="text-base" render={({ children, ...props }) => <h2 {...props}>{children}</h2>}>
            {t('download.title')}
          </Card.Title>
          {manifest && !manifestLoading && (manifest.platforms?.length ?? 0) > 0 && (
            <Chip color="success" size="sm">
              {t('version.label', { version: manifest.version })}
            </Chip>
          )}
        </div>
        <Card.Description>{t('download.subtitle')}</Card.Description>
      </Card.Header>
      <Card.Content>
        {hasFailed ? (
          <StatusAlert status="danger" role="alert" title={t('download.loadError')}>
            <Button size="sm" variant="secondary" isPending={isFetching} onPress={() => void refetch()}>
              {t('download.retry')}
            </Button>
          </StatusAlert>
        ) : (!manifest || (manifest.platforms?.length ?? 0) === 0) && !manifestLoading ? (
          <Alert color="default">
            <AlertContent>
              <AlertTitle>{t('download.noBinaries')}</AlertTitle>
            </AlertContent>
          </Alert>
        ) : manifestLoading ? (
          <Spinner size="sm" />
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(min(12rem,100%),1fr))] gap-4">
            {manifest?.platforms.map((entry) => (
              <Card key={`${entry.platform}-${entry.arch}`} className="border border-border">
                <Card.Content className="flex h-full flex-col items-center gap-3 py-4">
                  <MonitorIcon size={28} className="text-muted" />
                  <span className="text-sm font-medium text-center">
                    {platformLabel(entry.platform, entry.arch, t)}
                  </span>
                  <a
                    href={downloadUrl(entry.platform, entry.arch)}
                    download={entry.filename}
                    aria-label={`${t('download.button')}: ${platformLabel(entry.platform, entry.arch, t)}`}
                    className={`${buttonVariants({ variant: 'primary', size: 'sm' })} mt-auto w-full`}
                  >
                    <DownloadIcon className="w-4 h-4" />
                    {t('download.button')}
                  </a>
                </Card.Content>
              </Card>
            ))}
          </div>
        )}
      </Card.Content>
    </Card>
  );
}

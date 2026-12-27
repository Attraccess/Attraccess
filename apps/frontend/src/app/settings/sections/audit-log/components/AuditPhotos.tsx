import { Button, Card, Spinner } from '@heroui/react';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { AuditPhotoDto, client } from '@attraccess/react-query-client';
import { useState } from 'react';
import { FormImageLightbox } from '../../../../forms/images/FormImageLightbox';
import { useAuthenticatedImageUrl } from '../../../../forms/images/useAuthenticatedImageUrl';
import en from '../en.json';
import de from '../de.json';

interface AuditPhotosProps {
  operationId: string;
  photos: AuditPhotoDto[];
}

/** The photos an iPad took after a wrong PIN, or why there are none. */
export function AuditPhotos({ operationId, photos }: Readonly<AuditPhotosProps>) {
  const { t } = useTranslations({ en, de });
  return (
    <section className="space-y-3" data-cy="audit-photos">
      <h3 className="font-semibold">{t('photos.title')}</h3>
      <div className="grid gap-4 sm:grid-cols-2">
        {photos.map((photo) => (
          <Card key={photo.camera} variant="secondary">
            <Card.Header>
              <Card.Title className="text-sm">{t(`photos.${photo.camera}`)}</Card.Title>
            </Card.Header>
            <Card.Content>
              {photo.state === 'stored' ? (
                <StoredPhoto operationId={operationId} camera={photo.camera} />
              ) : (
                <p className="text-sm text-muted">
                  {photo.state === 'waiting' ? t('photos.waiting') : t(`photos.reasons.${photo.reason ?? 'failed'}`)}
                </p>
              )}
            </Card.Content>
          </Card>
        ))}
      </div>
    </section>
  );
}

function StoredPhoto({ operationId, camera }: Readonly<{ operationId: string; camera: AuditPhotoDto['camera'] }>) {
  const { t } = useTranslations({ en, de });
  const [isOpen, setIsOpen] = useState(false);
  const url = `${client.getConfig().baseUrl ?? ''}/api/admin/audit-log/photos/${encodeURIComponent(operationId)}/${camera}`;
  const { src, isLoading, isError } = useAuthenticatedImageUrl(url);
  const label = t('photos.alt', { camera: t(`photos.${camera}`) });
  if (isLoading) return <Spinner size="sm" color="accent" />;
  if (isError || !src) return <p className="text-sm text-muted">{t('photos.loadError')}</p>;
  return (
    <>
      <Button
        variant="ghost"
        className="h-auto w-full p-0"
        aria-label={t('photos.enlarge', { camera: t(`photos.${camera}`) })}
        onPress={() => setIsOpen(true)}
      >
        <img src={src} alt={label} className="w-full rounded-lg object-contain" />
      </Button>
      <FormImageLightbox url={url} label={label} isOpen={isOpen} onClose={() => setIsOpen(false)} />
    </>
  );
}

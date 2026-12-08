import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { Button } from '@heroui/react';
import { useGetOneResourceById } from '@attraccess/react-query-client';
import { BookOpenIcon } from 'lucide-react';
import { useContext } from 'react';
import { useNavigate } from 'react-router-dom';
import { OverviewSectionsContext } from '../../../details/overview/model/sectionsContext';
import en from './translations/en.json';
import de from './translations/de.json';

/** Opens the documentation drawer on the resource page, the documentation page elsewhere. */
export function ReadSafetyRulesButton({ resourceId }: Readonly<{ resourceId: number }>) {
  const { t } = useTranslations({ en, de });
  const navigate = useNavigate();
  const page = useContext(OverviewSectionsContext);
  const { data: resource } = useGetOneResourceById({ path: { id: resourceId } });
  const hasDocumentation =
    (resource?.documentationType === 'markdown' && !!resource.documentationMarkdown) ||
    (resource?.documentationType === 'url' && !!resource.documentationUrl);

  if (!hasDocumentation) return null;

  return (
    <Button
      variant="ghost"
      size="sm"
      onPress={() => (page ? page.openSection('docs') : navigate(`/resources/${resourceId}/documentation`))}
      data-cy="read-safety-rules"
    >
      <BookOpenIcon className="size-4" />
      {t('readRules')}
    </Button>
  );
}

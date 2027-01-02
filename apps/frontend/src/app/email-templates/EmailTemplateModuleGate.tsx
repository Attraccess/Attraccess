import type { ReactNode } from 'react';
import { useParams } from 'react-router-dom';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { ModuleLicenseGate } from '../../components/licenseRefusal/ModuleLicenseGate';
import { emailTemplateModule } from './emailTemplateModule';
import en from './en.json';
import de from './de.json';

/** Keeps the editor of a template that belongs to a missing module closed, also by direct URL. */
export function EmailTemplateModuleGate({ children }: Readonly<{ children: ReactNode }>) {
  const { type = '' } = useParams<{ type: string }>();
  const { t, tExists } = useTranslations({ en, de });
  const module = emailTemplateModule(type);
  if (!module) return children;
  // Plugin templates carry their label in the template list, which is not loaded here.
  const title = tExists(`templateTypes.${type}`) ? t(`templateTypes.${type}`) : t('title');
  return (
    <ModuleLicenseGate module={module} title={title} backTo="/settings/email/templates">
      {children}
    </ModuleLicenseGate>
  );
}

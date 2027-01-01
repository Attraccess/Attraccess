import type { ReactNode } from 'react';
import { useParams } from 'react-router-dom';
import { ModuleLicenseGate } from '../../components/licenseRefusal/ModuleLicenseGate';
import { emailTemplateModule } from './emailTemplateModule';

/** Keeps the editor of a template that belongs to a missing module closed, also by direct URL. */
export function EmailTemplateModuleGate({ children }: Readonly<{ children: ReactNode }>) {
  const { type = '' } = useParams<{ type: string }>();
  const module = emailTemplateModule(type);
  if (!module) return children;
  return (
    <ModuleLicenseGate module={module} title={type} backTo="/settings/email/templates">
      {children}
    </ModuleLicenseGate>
  );
}

import type { ReactNode } from 'react';
import { FlatSection } from '../../../../components/flatSection';

interface FormSectionProps {
  icon: ReactNode;
  title: string;
  intro?: string;
  children: ReactNode;
}

export function FormSection({ icon, title, intro, children }: Readonly<FormSectionProps>) {
  return (
    <FlatSection icon={icon} title={title}>
      <div className="flex flex-col items-stretch gap-4">
        {intro && <p className="text-sm text-muted">{intro}</p>}
        {children}
      </div>
    </FlatSection>
  );
}

import type { ReactNode } from 'react';

/**
 * A group of fields on the editor. A bordered surface rather than a HeroUI Card: form fields never sit on a Card
 * surface (ATT-294).
 */
export function FormCard({
  title,
  children,
  'data-cy': dataCy,
}: Readonly<{ title: string; children: ReactNode; 'data-cy'?: string }>) {
  return (
    <section className="w-full flex flex-col gap-4 rounded-2xl border border-default-200 p-4 md:p-6" data-cy={dataCy}>
      <h2 className="text-sm uppercase tracking-wide font-semibold text-default-700">{title}</h2>
      {children}
    </section>
  );
}

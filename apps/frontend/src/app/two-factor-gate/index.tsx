import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { SignedOutControls } from '../../components/SignedOutControls';
import { TwoFactorCard } from '../account/two-factor';
import { useTwoFactorGate } from '../../hooks/useTwoFactorGate';
import { useAuth } from '../../hooks/useAuth';
import en from './en.json';
import de from './de.json';

interface TwoFactorGateProps {
  children: React.ReactNode;
}

export function TwoFactorGate({ children }: TwoFactorGateProps) {
  const { t } = useTranslations({ en, de });
  const gate = useTwoFactorGate();
  const { twoFactorStatus } = useAuth();

  if (!gate.shouldShow) {
    return <div className="contents">{children}</div>;
  }

  return (
    <div className="flex h-[var(--vvh,100dvh)] w-full flex-col overflow-y-auto px-4 pb-8 pt-[calc(1rem+var(--page-top-inset))]">
      <SignedOutControls className="self-end" />
      <section className="my-auto mx-auto max-w-lg w-full pt-4 flex flex-col gap-6">
        <header className="flex flex-col gap-2 border-b border-separator pb-4">
          <h2 className="text-2xl font-bold">{t('title')}</h2>
          <p className="text-sm text-muted">
            {t(twoFactorStatus?.recoveryRequired ? 'recoveryDescription' : 'requiredDescription')}
          </p>
        </header>
        <TwoFactorCard />
      </section>
    </div>
  );
}

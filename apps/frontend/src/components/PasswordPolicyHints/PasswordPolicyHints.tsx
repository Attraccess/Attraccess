import React, { useMemo } from 'react';
import { Meter } from '@heroui/react';
import { Check, Circle, X, AlertCircle } from 'lucide-react';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { PolicyError, PolicyErrorCode, PublicPasswordPolicy } from '@attraccess/shared';
import { checkPasswordLocally } from './checkPasswordLocally';
import { useZxcvbn } from './useZxcvbn';
import en from './PasswordPolicyHints.en.json';
import de from './PasswordPolicyHints.de.json';

export interface PasswordPolicyHintsProps {
  password: string;
  username: string;
  email: string;
  policy: PublicPasswordPolicy;
  serverErrors?: PolicyError[];
}

interface RuleSpec {
  id: string;
  label: string;
  satisfied: boolean;
  active: boolean;
}

export function PasswordPolicyHints({ password, username, email, policy, serverErrors }: PasswordPolicyHintsProps) {
  const { t } = useTranslations({ en, de });
  const localResult = useMemo(
    () => checkPasswordLocally(password, policy, { username, email }),
    [password, policy, username, email],
  );

  const failingCodes = useMemo(
    () => new Set(localResult.errors.map((e) => e.code as PolicyErrorCode)),
    [localResult.errors],
  );

  const zxcvbn = useZxcvbn(password, [username, email]);
  const score = zxcvbn.result?.score ?? 0;
  const meetsScore = score >= policy.minZxcvbnScore;

  const rules: RuleSpec[] = useMemo(() => {
    const items: RuleSpec[] = [
      {
        id: 'length',
        label: t('rules.length', { min: policy.minLength, max: policy.maxLength }),
        satisfied: password.length >= policy.minLength && password.length <= policy.maxLength,
        active: true,
      },
      {
        id: 'uppercase',
        label: t('rules.uppercase'),
        satisfied: !failingCodes.has('MISSING_UPPER'),
        active: !!policy.requireUppercase,
      },
      {
        id: 'lowercase',
        label: t('rules.lowercase'),
        satisfied: !failingCodes.has('MISSING_LOWER'),
        active: !!policy.requireLowercase,
      },
      {
        id: 'digit',
        label: t('rules.digit'),
        satisfied: !failingCodes.has('MISSING_DIGIT'),
        active: !!policy.requireDigit,
      },
      {
        id: 'special',
        label: t('rules.special'),
        satisfied: !failingCodes.has('MISSING_SPECIAL'),
        active: !!policy.requireSpecial,
      },
      {
        id: 'similarity',
        label: t('rules.similarity'),
        satisfied: !failingCodes.has('SIMILAR_TO_EMAIL') && !failingCodes.has('SIMILAR_TO_USERNAME'),
        active: true,
      },
    ];
    items.push({
      id: 'strength',
      label: t('rules.strength'),
      satisfied: meetsScore,
      active: policy.minZxcvbnScore > 0,
    });
    if (!policy.allowAllUnicode) {
      items.push({
        id: 'ascii',
        label: t('rules.ascii'),
        satisfied: !failingCodes.has('DISALLOWED_CHARACTER'),
        active: true,
      });
    }
    return items.filter((r) => r.active);
  }, [t, password, policy, failingCodes, meetsScore]);

  // Until something is typed, every rule is shown as pending rather than passed or failed.
  const isEmpty = password.length === 0;
  // Green is reserved for a password that passes every client-side check, not just the strength score.
  const passesAllRules = meetsScore && rules.every((rule) => rule.satisfied);
  const strengthColor = passesAllRules
    ? 'success'
    : meetsScore || score === policy.minZxcvbnScore - 1
      ? 'warning'
      : 'danger';

  // "Too easy to guess" is said once: not next to "too common", nor again when the checklist shows it. The checklist
  // marks it with a silent icon only, so a screen reader still gets the line.
  const isStrengthMarked = !isEmpty && policy.minZxcvbnScore > 0 && !meetsScore;
  const isTooCommon = !!serverErrors?.some((error) => error.code === 'COMMON_PASSWORD');
  const shownServerErrors = (serverErrors ?? []).filter((error) => error.code !== 'ZXCVBN_SCORE' || !isTooCommon);

  return (
    <div className="space-y-3" data-cy="password-policy-hints">
      <ul className="space-y-1 text-sm" data-cy="password-policy-checklist">
        {rules.map((rule) => (
          <li
            key={rule.id}
            className="flex items-center gap-2"
            data-cy={`password-policy-rule-${rule.id}`}
            data-satisfied={!isEmpty && rule.satisfied}
          >
            {isEmpty ? (
              <Circle className="h-4 w-4 shrink-0 text-foreground-400" aria-hidden />
            ) : rule.satisfied ? (
              <Check className="h-4 w-4 shrink-0 text-green-600" aria-hidden />
            ) : (
              <X className="h-4 w-4 shrink-0 text-red-500" aria-hidden />
            )}
            <span className={!isEmpty && rule.satisfied ? 'text-foreground' : 'text-foreground-500'}>{rule.label}</span>
          </li>
        ))}
      </ul>

      {!isEmpty && (
        <Meter
          aria-label={t('strength.label')}
          value={score + 1}
          minValue={0}
          maxValue={5}
          valueLabel={t(`strength.score.${score}` as const)}
          color={strengthColor}
          size="sm"
          data-cy="password-strength-meter"
          data-score={score}
        >
          <Meter.Track>
            <Meter.Fill />
          </Meter.Track>
        </Meter>
      )}

      {shownServerErrors.length > 0 && (
        <div role="alert">
          <ul className="space-y-1 text-sm text-danger" data-cy="password-policy-server-errors">
            {shownServerErrors.map((err, idx) => (
              <li
                key={`${err.code}-${idx}`}
                className={err.code === 'ZXCVBN_SCORE' && isStrengthMarked ? 'sr-only' : 'flex items-center gap-2'}
              >
                <AlertCircle className="h-4 w-4 shrink-0" aria-hidden />
                <span>{t(`serverErrors.${err.code}` as const, err.params as Record<string, string | number>)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

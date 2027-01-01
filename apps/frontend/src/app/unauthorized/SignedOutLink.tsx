import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Link as ActionLink, cn, linkVariants } from '@heroui/react';

const textLink = 'text-sm font-medium text-accent underline';

type SignedOutLinkProps = Readonly<{ children: ReactNode; 'data-cy'?: string; 'data-testid'?: string }> &
  (
    | Readonly<{ to: string; state?: unknown; onPress?: never; isDisabled?: never }>
    | Readonly<{ onPress: () => void; isDisabled?: boolean; to?: never; state?: never }>
  );

/** A text link of the pages before sign-in: a real link to another page, or an action in place. */
export function SignedOutLink(props: SignedOutLinkProps) {
  const { children, to, state, onPress, isDisabled, ...rest } = props;

  if (to !== undefined) {
    return (
      <Link to={to} state={state} className={cn(linkVariants().base(), textLink)} {...rest}>
        {children}
      </Link>
    );
  }

  return (
    <ActionLink className={textLink} onPress={onPress} isDisabled={isDisabled} {...rest}>
      {children}
    </ActionLink>
  );
}

import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { cn, linkVariants } from '@heroui/react';

const textLink = cn(linkVariants().base(), 'text-sm font-medium text-accent underline');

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
      <Link to={to} state={state} className={textLink} {...rest}>
        {children}
      </Link>
    );
  }

  // A button, which the Space key works on too. HeroUI's `Link` without an address calls itself a link.
  return (
    <button
      type="button"
      onClick={onPress}
      disabled={isDisabled}
      // The link styles know only the attribute.
      aria-disabled={isDisabled || undefined}
      className={textLink}
      {...rest}
    >
      {children}
    </button>
  );
}

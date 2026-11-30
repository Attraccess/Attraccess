import type { ReleaseDenialReason } from '@attraccess/application-models';
import { ForbiddenException } from '@nestjs/common';
import { ReleaseNotPermittedException } from '../../exceptions/release.not.permitted.exception';
import { ResourceIntroductionRequiredException } from '../../exceptions/resource.introduction.required.exception';
import { ResourceUsageImpossibleMaintenanceInProgressException } from '../../exceptions/resource.maintenance.inUse.exception';
import { ResourceNotFoundException } from '../../exceptions/resource.notFound.exception';
import { ResourceRetrainingRequiredException } from '../../exceptions/resource.retraining.required.exception';
import { ResourceUnhealthyException } from '../../exceptions/resource.unhealthy.exception';
import { AlreadyHasActiveSessionError } from '../usage/errors/already-has-active-session.error';
import { LifecycleInProgressError } from '../usage/errors/lifecycle-in-progress.error';
import { MachineBusyError } from '../usage/errors/machine-busy.error';
import { ResourceFullError } from '../usage/errors/resource-full.error';
import { ResourceInUseError } from '../usage/errors/resource-in-use.error';
import {
  StartBlockedException,
  StartConfirmationRequiredException,
} from '../usage/pre-start/start-confirmation.errors';

type ErrorClass = abstract new (...args: never[]) => unknown;

/** First match wins, so a subclass stands before its base class. */
const REASONS: ReadonlyArray<readonly [ErrorClass, ReleaseDenialReason]> = [
  [ResourceRetrainingRequiredException, 'retraining_required'],
  [ResourceIntroductionRequiredException, 'no_introduction'],
  [ResourceUsageImpossibleMaintenanceInProgressException, 'maintenance'],
  [ResourceUnhealthyException, 'out_of_order'],
  [ResourceInUseError, 'in_use'],
  [ResourceFullError, 'in_use'],
  [AlreadyHasActiveSessionError, 'in_use'],
  [MachineBusyError, 'in_use'],
  [LifecycleInProgressError, 'in_use'],
  [StartBlockedException, 'plugin_blocked'],
  [ReleaseNotPermittedException, 'not_permitted'],
  [ForbiddenException, 'not_permitted'],
];

/** The server asks for the session duration and the user tries again: a question, not an outcome. */
const QUESTION_CODE_PREFIX = 'SESSION_DURATION_ESTIMATE_';

/**
 * The denial reason of a refused start, takeover or door release. Null when the error does not decide the attempt: a
 * question to the user, or a resource that does not exist.
 */
export function releaseDenialReason(error: unknown): ReleaseDenialReason | null {
  if (error instanceof StartConfirmationRequiredException || error instanceof ResourceNotFoundException) return null;
  const response = (error as { getResponse?: () => unknown } | null)?.getResponse?.() as { code?: unknown } | undefined;
  if (typeof response?.code === 'string' && response.code.startsWith(QUESTION_CODE_PREFIX)) return null;
  return REASONS.find(([type]) => error instanceof type)?.[1] ?? 'other';
}

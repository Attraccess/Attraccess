import { RELEASE_DENIAL_REASONS } from '@attraccess/application-models';
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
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
import { SessionDurationEstimateRequiredException } from '../usage/session-duration/session-duration.errors';
import { releaseDenialReason } from './release-denial-reason';

describe('releaseDenialReason', () => {
  const cases: [unknown, string][] = [
    [new ResourceIntroductionRequiredException(), 'no_introduction'],
    [new ResourceRetrainingRequiredException(), 'retraining_required'],
    [new ResourceUsageImpossibleMaintenanceInProgressException(1), 'maintenance'],
    [new ResourceUnhealthyException(1), 'out_of_order'],
    [new ResourceInUseError(), 'in_use'],
    [new ResourceFullError(2, 2), 'in_use'],
    [new AlreadyHasActiveSessionError(), 'in_use'],
    [new MachineBusyError(), 'in_use'],
    [new LifecycleInProgressError(), 'in_use'],
    [new ReleaseNotPermittedException('This resource requires a supervisor'), 'not_permitted'],
    [new ForbiddenException('The selected supervisor is not authorized'), 'not_permitted'],
    [new StartBlockedException({ code: 'RESERVED', title: 'Reserved', body: 'Later' }), 'plugin_blocked'],
    [new BadRequestException('INSUFFICIENT_BALANCE'), 'other'],
    [new ConflictException('The tentative usage session was cancelled'), 'other'],
    [new Error('database away'), 'other'],
    [new NotFoundException('Supervisor not found'), 'other'],
  ];

  it.each(cases)('maps %s to %s', (error, reason) => {
    expect(releaseDenialReason(error)).toBe(reason);
  });

  it('covers every reason but unknown_card, which no error stands for', () => {
    expect(new Set([...cases.map(([, reason]) => reason), 'unknown_card'])).toEqual(new Set(RELEASE_DENIAL_REASONS));
  });

  it.each([
    new ResourceNotFoundException(1),
    new SessionDurationEstimateRequiredException(null),
    new StartConfirmationRequiredException('step', { title: 't', body: 'b', expiresAtMs: 1 }),
  ])('decides nothing for a question or a missing resource (%s)', (error) => {
    expect(releaseDenialReason(error)).toBeNull();
  });
});

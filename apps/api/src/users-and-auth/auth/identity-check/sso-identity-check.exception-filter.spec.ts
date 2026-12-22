import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host';
import {
  SsoIdentityCheckExceptionFilter,
  SsoIdentityCheckFailedException,
} from './sso-identity-check.exception-filter';

describe('SsoIdentityCheckExceptionFilter', () => {
  const check = { userId: 7, sessionId: 'session-1', redirectTo: '/account' };
  const confirmation = { returnToAccount: jest.fn() };
  const filter = new SsoIdentityCheckExceptionFilter(confirmation as never);
  const request = {};
  const response = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  const host = new ExecutionContextHost([request, response]);

  it('brings the browser back to the account page with the refusal', async () => {
    await filter.catch(new SsoIdentityCheckFailedException(check), host);
    expect(confirmation.returnToAccount).toHaveBeenCalledWith(check, request, response, 'SsoConfirmationFailed');
    expect(response.status).not.toHaveBeenCalled();
  });

  it('answers 403 itself when there is no page to return to', async () => {
    confirmation.returnToAccount.mockRejectedValueOnce(new Error('no page'));
    await filter.catch(new SsoIdentityCheckFailedException(check), host);
    expect(response.status).toHaveBeenCalledWith(403);
    expect(response.json).toHaveBeenCalledWith(expect.objectContaining({ message: 'SsoConfirmationFailed' }));
  });
});

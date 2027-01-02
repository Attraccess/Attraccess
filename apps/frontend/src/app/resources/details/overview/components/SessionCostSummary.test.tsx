import { render } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useLiveSessionBill } from '../../resourceBillingInfo/metering/useLiveSessionBill';
import { useResourceBilling } from '../../resourceBillingInfo/useResourceBilling';
import { SessionCostSummary } from './SessionCostSummary';

vi.mock('../../resourceBillingInfo/metering/useLiveSessionBill', () => ({ useLiveSessionBill: vi.fn(() => null) }));
vi.mock('../../resourceBillingInfo/useResourceBilling', () => ({ useResourceBilling: vi.fn() }));
vi.mock('../../../../../hooks/useMeterValueFormatter', () => ({ useMeterValueFormatter: () => String }));
vi.mock('@attraccess/plugins-frontend-ui', () => ({ useTranslations: () => ({ t: (key: string) => key }) }));

describe('SessionCostSummary', () => {
  beforeEach(() => vi.clearAllMocks());

  it.each([true, false])('asks for the bill of the running session only with billing (%s)', (applies) => {
    vi.mocked(useResourceBilling).mockReturnValue({ applies, currency: 'EUR', minorUnit: 2 } as ReturnType<
      typeof useResourceBilling
    >);

    render(<SessionCostSummary resourceId={7} />);

    expect(useLiveSessionBill).toHaveBeenCalledWith(7, 'EUR', 2, applies);
  });
});

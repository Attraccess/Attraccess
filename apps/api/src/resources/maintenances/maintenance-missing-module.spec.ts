import { LicenseError } from '../../license/license.service';
import { ResourceMaintenanceService } from './maintenance.service';

describe('Maintenances while the maintenance module is missing', () => {
  const store = {
    hasActive: jest.fn().mockResolvedValue(true),
    findOverlapping: jest.fn().mockResolvedValue([{ id: 1 }]),
    activeResourceIds: jest.fn().mockResolvedValue(new Set([1])),
    activeOf: jest.fn().mockResolvedValue([{ id: 1 }]),
  };
  const license = { verifyLicense: jest.fn() };
  const service = new ResourceMaintenanceService(
    store as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    license as never,
  );
  const answers = async () => ({
    active: await service.hasActiveMaintenance(1),
    overlapping: (await service.findOverlappingMaintenances(1, new Date(), new Date())).length,
    resources: (await service.getActiveMaintenanceResourceIds([1])).size,
    list: (await service.getActiveMaintenances([1])).length,
  });

  it('blocks and shows nothing', async () => {
    license.verifyLicense.mockRejectedValue(new LicenseError('maintenance is not licensed'));
    expect(await answers()).toEqual({ active: false, overlapping: 0, resources: 0, list: 0 });
  });

  it('applies the stored maintenances again once the module is back', async () => {
    license.verifyLicense.mockResolvedValue(undefined);
    expect(await answers()).toEqual({ active: true, overlapping: 1, resources: 1, list: 1 });
  });

  it('does not take a failed license lookup for a missing module', async () => {
    license.verifyLicense.mockRejectedValue(new Error('database is away'));
    await expect(service.hasActiveMaintenance(1)).rejects.toThrow('database is away');
  });
});

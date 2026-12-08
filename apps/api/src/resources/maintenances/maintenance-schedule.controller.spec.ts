import type { AuthenticatedRequest } from '@attraccess/plugins-backend-sdk';
import { MaintenanceScheduleController } from './maintenance-schedule.controller';
import type { MaintenanceScheduleService } from './maintenance-schedule.service';
import type { ResourceMaintenanceService } from './maintenance.service';

describe('MaintenanceScheduleController list', () => {
  const schedule = { id: 3, resourceId: 1 };
  const progress = { current: 17, threshold: 20, unit: 'hours', ratio: 0.85 };

  function setup(canManage: boolean) {
    const schedules = {
      findAllByResourceId: jest.fn().mockResolvedValue([schedule]),
      getProgress: jest.fn().mockResolvedValue(new Map([[3, progress]])),
    };
    const maintenance = { canManageMaintenance: jest.fn().mockResolvedValue(canManage) };
    const controller = new MaintenanceScheduleController(
      schedules as unknown as MaintenanceScheduleService,
      maintenance as unknown as ResourceMaintenanceService,
    );
    return { controller, schedules };
  }
  const request = { user: { id: 9 } } as AuthenticatedRequest;

  it('adds the progress for people who may manage maintenance', async () => {
    const { controller } = setup(true);

    const [dto] = await controller.findSchedules(1, request);

    expect(dto.progress).toEqual(expect.objectContaining({ current: 17, threshold: 20 }));
  });

  it('leaves the usage figures out for everyone else', async () => {
    const { controller, schedules } = setup(false);

    const [dto] = await controller.findSchedules(1, request);

    expect(dto.progress).toBeUndefined();
    expect(schedules.getProgress).not.toHaveBeenCalled();
  });
});

import { BadRequestException, NotFoundException, ValidationPipe } from '@nestjs/common';
import { CompanionController } from './companion.controller';
import { UpdateCompanionDeviceDto } from './dtos/update-companion-device.dto';
import { CompanionService } from './companion.service';
import { CompanionDeviceManagementService } from './companion-device-management.service';
import { CompanionGatewayService } from './companion-gateway.service';
import { FakeCompanionDeviceStore } from './fake-companion-device.store';

describe('CompanionController device endpoints', () => {
  let store: FakeCompanionDeviceStore;
  let controller: CompanionController;
  let gatewayService: {
    isConnected: jest.Mock;
    disconnectDevice: jest.Mock;
    deviceRemoved: jest.Mock;
    sendDeviceRenamed: jest.Mock;
    sendAutoLogoffChanged: jest.Mock;
    getResourcesForDevice: jest.Mock;
  };
  // Machine list visibility (ATT-843): machine 2 is hidden from the caller.
  const listVisibility = {
    filterVisible: jest.fn(async (_user: unknown, ids: number[]) => ids.filter((id) => id !== 2)),
  };

  beforeEach(() => {
    store = new FakeCompanionDeviceStore();
    // The manifest is irrelevant here; the service only needs the store.
    const service = new CompanionService(store);
    gatewayService = {
      isConnected: jest.fn(() => false),
      disconnectDevice: jest.fn(),
      deviceRemoved: jest.fn(),
      sendDeviceRenamed: jest.fn(),
      sendAutoLogoffChanged: jest.fn(),
      getResourcesForDevice: jest.fn(),
    };
    controller = new CompanionController(
      service,
      new CompanionDeviceManagementService(store, gatewayService as unknown as CompanionGatewayService),
      gatewayService as unknown as CompanionGatewayService,
      listVisibility as never,
      { of: async () => null } as never,
    );
  });

  it('keeps the fields through the global whitelisting pipe and rejects bad values', async () => {
    const pipe = new ValidationPipe({ whitelist: true, transform: true });
    const meta = { type: 'body' as const, metatype: UpdateCompanionDeviceDto };

    await expect(pipe.transform({ name: 'Desk PC' }, meta)).resolves.toMatchObject({ name: 'Desk PC' });
    for (const autoLogoffSeconds of [10, 3600])
      await expect(pipe.transform({ autoLogoffSeconds }, meta)).resolves.toMatchObject({ autoLogoffSeconds });
    await expect(pipe.transform({ name: ' Desk PC ' }, meta)).resolves.toMatchObject({ name: 'Desk PC' });
    for (const name of ['', '   ', null])
      await expect(pipe.transform({ name }, meta)).rejects.toBeInstanceOf(BadRequestException);
    for (const autoLogoffSeconds of [0, 9, 3601, 30.5, null, 'soon'])
      await expect(pipe.transform({ autoLogoffSeconds }, meta)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('never returns the token hash when listing, reading or renaming', async () => {
    const device = await store.registerDevice({ name: 'abcd', tokenHash: 'secret-hash' });
    gatewayService.isConnected.mockReturnValue(true);

    const listed = await controller.list();
    const one = await controller.getOne(device.id);
    const renamed = await controller.update(device.id, { name: 'Desk PC' });

    expect(JSON.stringify([listed, one, renamed])).not.toContain('secret-hash');
    expect(one).toMatchObject({ id: device.id, connected: true, locked: false });
    expect(renamed.name).toBe('Desk PC');
    expect(gatewayService.sendDeviceRenamed).toHaveBeenCalledWith(device.id, 'Desk PC');
    expect(gatewayService.sendAutoLogoffChanged).not.toHaveBeenCalled();
  });

  it('changes the automatic sign-out alone and tells the PC only when it changed', async () => {
    const device = await store.registerDevice({ name: 'abcd', tokenHash: 'h' });

    const updated = await controller.update(device.id, { autoLogoffSeconds: 90 });
    await controller.update(device.id, { autoLogoffSeconds: 90 });

    expect(updated).toMatchObject({ name: 'abcd', autoLogoffSeconds: 90 });
    expect(gatewayService.sendAutoLogoffChanged).toHaveBeenCalledTimes(1);
    expect(gatewayService.sendAutoLogoffChanged).toHaveBeenCalledWith(device.id, 90);
    expect(gatewayService.sendDeviceRenamed).not.toHaveBeenCalled();
  });

  it('reports 404 for unknown devices, and disconnects a deleted one', async () => {
    await expect(controller.getOne(7)).rejects.toThrow(NotFoundException);
    await expect(controller.update(7, { name: 'x' })).rejects.toThrow(NotFoundException);
    await expect(controller.remove(7)).rejects.toThrow(NotFoundException);
    const device = await store.registerDevice({ name: 'abcd', tokenHash: 'h' });
    await controller.remove(device.id);
    expect(gatewayService.disconnectDevice).toHaveBeenCalledWith(device.id);
    expect(await store.findDevice(device.id)).toBeNull();
    expect(gatewayService.deviceRemoved).toHaveBeenCalledWith(device.id);
  });

  it('lists only the machines of a device that the caller may see (ATT-843)', async () => {
    const device = await store.registerDevice({ name: 'abcd', tokenHash: 'h' });
    gatewayService.getResourcesForDevice.mockResolvedValueOnce([
      { id: 1, name: 'Laser' },
      { id: 2, name: 'Hidden lathe' },
    ]);
    await expect(controller.getResources(device.id, { user: { id: 5 } } as never)).resolves.toEqual([
      { id: 1, name: 'Laser' },
    ]);
  });
});

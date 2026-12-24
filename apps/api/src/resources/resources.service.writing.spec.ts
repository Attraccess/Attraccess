import { AUDIT_RECORDER } from '../audit/recorder/audit-event';
/* eslint-disable @typescript-eslint/no-explicit-any */

import {
  DocumentationType,
  FailedSessionEndAction,
  ResourceType,
  type ResourceRecord,
} from '@attraccess/application-models';

import { EventEmitter2 } from '@nestjs/event-emitter';

import { Test, TestingModule } from '@nestjs/testing';

import { projectAuditRow } from './../audit/recorder/audit-row';

import { ResourceNotFoundException } from './../exceptions/resource.notFound.exception';

import { LicenseService } from './../license/license.service';

import { MetricsService } from './../metrics/metrics.service';

import { inheritTestScope } from './../test-utils/inherit-test-scope';

import { createMockResource } from './../test-utils/resource.fixtures';

import { UpdateResourceDto } from './dtos/updateResource.dto';

import { ResourceImageService } from './resourceImage.service';

import { ResourceChangedEvent } from './events/resource-changed.event';
import { ResourceSessionLimitChangedEvent } from './events/resource-session-limit-changed.event';

import { ResourcesService } from './resources.service';

import { RESOURCE_STORE } from './resource-store.port';

import { ACCESS_ONLY_DOORS_ONLY_MESSAGE, ACCESS_ONLY_WITH_SEPARATE_UNLATCH_MESSAGE } from './door-options';

import { mockMetricsService } from './resources.service.spec.mock-metrics-service';

type Resource = ResourceRecord;
type ResourceStoreMock = Record<string, jest.Mock>;

describe('ResourcesService', () => {
  let service: ResourcesService;

  let resourceRepository: ResourceStoreMock;

  const audit = { record: jest.fn().mockResolvedValue(undefined) };

  // ResourceImageService is injected but not directly used in these tests

  const mockResourceRepository = (): ResourceStoreMock => ({
    findDetailed: jest.fn(),
    list: jest.fn(),
    count: jest.fn(),
    create: jest.fn(),
    save: jest.fn(),
    setImageFilename: jest.fn(),
    hardDelete: jest.fn(),
    softDelete: jest.fn(),
    countFlowParts: jest.fn().mockResolvedValue({ nodes: 3, edges: 2 }),
  });

  const mockResourceImageService = {
    saveImage: jest.fn(),
    deleteImage: jest.fn(),
    getPublicPath: jest.fn(),
  };

  const scope = {
    get resourceRepository() {
      return resourceRepository;
    },
    set resourceRepository(value: typeof resourceRepository) {
      resourceRepository = value;
    },
    get mockResourceImageService() {
      return mockResourceImageService;
    },
    get service() {
      return service;
    },
    set service(value: typeof service) {
      service = value;
    },
    get audit() {
      return audit;
    },
    get mockResourceRepository() {
      return mockResourceRepository;
    },
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ResourcesService,
        {
          provide: RESOURCE_STORE,
          useFactory: mockResourceRepository,
        },
        {
          provide: ResourceImageService,
          useValue: mockResourceImageService,
        },
        {
          provide: LicenseService,
          useValue: {
            verifyLicense: jest.fn().mockResolvedValue({ valid: true, payload: { cfg: {} } }),
          },
        },
        {
          provide: EventEmitter2,
          useValue: { emit: jest.fn() },
        },
        {
          provide: MetricsService,
          useValue: mockMetricsService,
        },
        { provide: AUDIT_RECORDER, useValue: audit },
      ],
    }).compile();

    service = module.get<ResourcesService>(ResourcesService);
    resourceRepository = module.get(RESOURCE_STORE);
    audit.record.mockClear();
    // ResourceImageService is available but not directly used in tests
  });

  describe('updateResource', () => {
    const updateResourceScope = inheritTestScope(
      {
        get service() {
          return scope.service;
        },
        set service(value: typeof scope.service) {
          scope.service = value;
        },
        get resourceRepository() {
          return scope.resourceRepository;
        },
        set resourceRepository(value: ResourceStoreMock) {
          scope.resourceRepository = value;
        },
        get audit() {
          return scope.audit;
        },
        get mockResourceImageService() {
          return scope.mockResourceImageService;
        },
      },
      scope,
    );

    it('should update an existing resource', async () => {
      const resourceId = 1;
      const updateDto: UpdateResourceDto = {
        name: 'Updated Resource',
        type: ResourceType.Machine,
        description: 'Updated Description',
        documentationType: DocumentationType.URL,
        documentationUrl: 'https://example.com/updated',
        metadata: { template: 'default', area: 'A2' },
      };

      const existingResource = createMockResource({
        id: resourceId,
        name: 'Old Resource',
        description: 'Old Description',
        documentationType: DocumentationType.MARKDOWN,
        documentationMarkdown: '# Old Documentation',
        documentationUrl: null,
        imageFilename: null,
      });

      const updatedResource = createMockResource({
        id: resourceId,
        name: updateDto.name,
        description: updateDto.description,
        documentationType: updateDto.documentationType,
        documentationMarkdown: null,
        documentationUrl: updateDto.documentationUrl,
        imageFilename: null,
        maintenances: [],
        metadata: updateDto.metadata ?? null,
      });

      jest.spyOn(updateResourceScope.service, 'getResourceById').mockResolvedValue(existingResource);
      updateResourceScope.resourceRepository.save.mockResolvedValue(updatedResource);

      const result = await updateResourceScope.service.updateResource(resourceId, updateDto);

      expect(result).toEqual(updatedResource);
      expect(updateResourceScope.service.getResourceById).toHaveBeenCalledWith(resourceId);
      expect(updateResourceScope.resourceRepository.save).toHaveBeenCalled();
    });

    it('audits changed safe fields without metadata or documentation', async () => {
      const existingResource = createMockResource({ id: 1, name: 'Old', type: ResourceType.Lock });
      const updatedResource = createMockResource({ id: 1, name: 'New', type: ResourceType.Machine });
      updatedResource.metadata = { password: 'secret' };
      jest.spyOn(updateResourceScope.service, 'getResourceById').mockResolvedValue(existingResource);
      updateResourceScope.resourceRepository.save.mockResolvedValue(updatedResource);

      await updateResourceScope.service.updateResource(
        1,
        { name: 'New', type: ResourceType.Machine, metadata: { password: 'secret' } },
        undefined,
        { id: 9 },
      );

      expect(updateResourceScope.audit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          domain: 'resource',
          action: 'resource.updated',
          details: {
            'before.name': 'Old',
            'after.name': 'New',
            'before.type': ResourceType.Lock,
            'after.type': ResourceType.Machine,
            changedFields: '["name","type","metadata"]',
          },
        }),
      );
    });

    describe('session limit event', () => {
      const emitted = () =>
        ((updateResourceScope.service as any).eventEmitter.emit as jest.Mock).mock.calls.filter(
          ([name]: [string]) => name === ResourceSessionLimitChangedEvent.EVENT_NAME,
        );
      const update = async (before: Partial<Resource>, after: Partial<Resource>, actor?: { id: number }) => {
        ((updateResourceScope.service as any).eventEmitter.emit as jest.Mock).mockClear();
        jest
          .spyOn(updateResourceScope.service, 'getResourceById')
          .mockResolvedValue(createMockResource({ id: 1, ...before }));
        updateResourceScope.resourceRepository.save.mockResolvedValue(createMockResource({ id: 1, ...after }));
        await updateResourceScope.service.updateResource(1, {}, undefined, actor);
      };

      it('announces a lowered limit with the actor', async () => {
        await update(
          { type: ResourceType.Machine, maxParallelSessions: 3 },
          { type: ResourceType.Machine, maxParallelSessions: 2 },
          { id: 9 },
        );
        expect(emitted()).toEqual([
          [ResourceSessionLimitChangedEvent.EVENT_NAME, new ResourceSessionLimitChangedEvent(1, 3, 2, 9)],
        ]);
      });

      it('announces a type change that changes the effective limit, without an actor', async () => {
        await update(
          { type: ResourceType.Machine, maxParallelSessions: 3 },
          { type: ResourceType.Lock, maxParallelSessions: 3 },
        );
        expect(emitted()[0][1]).toMatchObject({ previousLimit: 3, newLimit: 1, actorUserId: null });
      });

      it('stays quiet when the effective limit is unchanged', async () => {
        await update(
          { type: ResourceType.Lock, maxParallelSessions: 3 },
          { type: ResourceType.Lock, maxParallelSessions: 5 },
        );
        expect(emitted()).toEqual([]);
      });
    });

    it('does not audit metadata that only normalized from absent to empty', async () => {
      const existingResource = createMockResource({ id: 1, name: 'Old', metadata: null });
      const updatedResource = createMockResource({ id: 1, name: 'New', metadata: {} });
      jest.spyOn(updateResourceScope.service, 'getResourceById').mockResolvedValue(existingResource);
      updateResourceScope.resourceRepository.save.mockResolvedValue(updatedResource);

      await updateResourceScope.service.updateResource(1, { name: 'New', metadata: {} }, undefined, { id: 9 });

      expect(updateResourceScope.audit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          domain: 'resource',
          action: 'resource.updated',
          details: { 'before.name': 'Old', 'after.name': 'New', changedFields: '["name"]' },
        }),
      );
    });

    it('bounds both names in a rename audit projection', async () => {
      const existingResource = createMockResource({ id: 1, name: '"'.repeat(5000) });
      const updatedResource = createMockResource({ id: 1, name: '\\'.repeat(5000) + '🚪'.repeat(5000) });
      jest.spyOn(updateResourceScope.service, 'getResourceById').mockResolvedValue(existingResource);
      updateResourceScope.resourceRepository.save.mockResolvedValue(updatedResource);

      await updateResourceScope.service.updateResource(1, { name: updatedResource.name }, undefined, { id: 9 });

      const details = updateResourceScope.audit.record.mock.calls[0][0].details;
      expect(Buffer.byteLength(JSON.stringify(details), 'utf8')).toBeLessThanOrEqual(4096);
      expect(projectAuditRow(updateResourceScope.audit.record.mock.calls[0][0])).not.toBeNull();
    });

    it('audits a non-name update without recording its value', async () => {
      const existingResource = createMockResource({ id: 1, allowTakeOver: false });
      const updatedResource = createMockResource({ id: 1, allowTakeOver: true });
      jest.spyOn(updateResourceScope.service, 'getResourceById').mockResolvedValue(existingResource);
      updateResourceScope.resourceRepository.save.mockResolvedValue(updatedResource);

      await updateResourceScope.service.updateResource(1, { allowTakeOver: true }, undefined, { id: 9 });

      expect(updateResourceScope.audit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          domain: 'resource',
          action: 'resource.updated',
          details: { changedFields: '["allowTakeOver"]' },
        }),
      );
    });

    it('saves and audits a changed maintenance check setting', async () => {
      const existingResource = createMockResource({ id: 1, askMaintenanceCheckOnSessionEnd: true });
      jest.spyOn(updateResourceScope.service, 'getResourceById').mockResolvedValue(existingResource);
      updateResourceScope.resourceRepository.save.mockImplementation(async (resource) => resource);

      const saved = await updateResourceScope.service.updateResource(
        1,
        { askMaintenanceCheckOnSessionEnd: false },
        undefined,
        { id: 9 },
      );

      expect(saved.askMaintenanceCheckOnSessionEnd).toBe(false);
      expect(updateResourceScope.audit.record).toHaveBeenCalledWith(
        expect.objectContaining({ details: { changedFields: '["askMaintenanceCheckOnSessionEnd"]' } }),
      );
    });

    it('saves and audits a changed health notification grace period', async () => {
      const existingResource = createMockResource({ id: 1, healthNotificationGracePeriodSeconds: 60 });
      jest.spyOn(updateResourceScope.service, 'getResourceById').mockResolvedValue(existingResource);
      updateResourceScope.resourceRepository.save.mockImplementation(async (resource) => resource);

      const saved = await updateResourceScope.service.updateResource(
        1,
        { healthNotificationGracePeriodSeconds: 0 },
        undefined,
        {
          id: 9,
        },
      );

      expect(saved.healthNotificationGracePeriodSeconds).toBe(0);
      expect(updateResourceScope.audit.record).toHaveBeenCalledWith(
        expect.objectContaining({ details: { changedFields: '["healthNotificationGracePeriodSeconds"]' } }),
      );
    });

    it('audits the failed-end setting, and the documentation fields under one name', async () => {
      const existingResource = createMockResource({
        id: 1,
        documentationMarkdown: null,
        documentationUrl: null,
        failedSessionEndAction: FailedSessionEndAction.REQUEST_MAINTENANCE,
      });
      jest.spyOn(updateResourceScope.service, 'getResourceById').mockResolvedValue(existingResource);
      updateResourceScope.resourceRepository.save.mockImplementation(async (resource) => resource);

      const saved = await updateResourceScope.service.updateResource(
        1,
        {
          failedSessionEndAction: FailedSessionEndAction.KEEP_RUNNING,
          documentationMarkdown: '# Saw',
          documentationUrl: 'https://example.com/saw',
        },
        undefined,
        { id: 9 },
      );

      expect(saved).toMatchObject({
        failedSessionEndAction: FailedSessionEndAction.KEEP_RUNNING,
        documentationMarkdown: '# Saw',
        documentationUrl: 'https://example.com/saw',
      });
      expect(updateResourceScope.audit.record).toHaveBeenCalledWith(
        expect.objectContaining({ details: { changedFields: '["documentation","failedSessionEndAction"]' } }),
      );
    });

    it('keeps the health notification grace period when an update leaves it out', async () => {
      const existingResource = createMockResource({ id: 1, healthNotificationGracePeriodSeconds: 300 });
      jest.spyOn(updateResourceScope.service, 'getResourceById').mockResolvedValue(existingResource);
      updateResourceScope.resourceRepository.save.mockImplementation(async (resource) => resource);

      const saved = await updateResourceScope.service.updateResource(1, { allowTakeOver: true }, undefined, { id: 9 });

      expect(saved.healthNotificationGracePeriodSeconds).toBe(300);
      expect(updateResourceScope.audit.record).toHaveBeenCalledWith(
        expect.objectContaining({ details: { changedFields: '["allowTakeOver"]' } }),
      );
    });

    it('does not audit an unchanged resubmission', async () => {
      const resource = createMockResource({ id: 1, allowTakeOver: false });
      jest.spyOn(updateResourceScope.service, 'getResourceById').mockResolvedValue(resource);
      updateResourceScope.resourceRepository.save.mockResolvedValue(resource);

      await updateResourceScope.service.updateResource(1, { allowTakeOver: false }, undefined, { id: 9 });

      expect(updateResourceScope.audit.record).not.toHaveBeenCalled();
    });

    it('audits an image-only update without persisting the filename', async () => {
      const resource = createMockResource({ id: 1, imageFilename: null });
      const updatedResource = createMockResource({ id: 1, imageFilename: 'resource-1.png' });
      jest.spyOn(updateResourceScope.service, 'getResourceById').mockResolvedValue(resource);
      updateResourceScope.mockResourceImageService.saveImage.mockResolvedValue('resource-1.png');
      updateResourceScope.resourceRepository.save.mockResolvedValue(updatedResource);

      await updateResourceScope.service.updateResource(1, {}, {} as never, { id: 9 });

      expect(updateResourceScope.audit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          domain: 'resource',
          action: 'resource.updated',
          details: { changedFields: '["image"]' },
        }),
      );
    });

    it('keeps the current picture when the new one is refused', async () => {
      const resource = createMockResource({ id: 1, imageFilename: 'old.png' });
      jest.spyOn(updateResourceScope.service, 'getResourceById').mockResolvedValue(resource);
      updateResourceScope.mockResourceImageService.saveImage.mockRejectedValueOnce(new Error('refused'));
      updateResourceScope.mockResourceImageService.deleteImage.mockClear();

      await expect(updateResourceScope.service.updateResource(1, {}, {} as never)).rejects.toThrow('refused');

      expect(updateResourceScope.mockResourceImageService.deleteImage).not.toHaveBeenCalled();
    });

    it.each([
      ['uploaded', { imageFilename: null }, 'resource-1.png', false],
      ['replaced', { imageFilename: 'old.png' }, 'new.png', false],
      ['removed', { imageFilename: 'old.png' }, null, true],
    ])(
      'announces a picture that is %s, so connected readers get a new resource list',
      async (_, before, after, remove) => {
        const resource = createMockResource({ id: 1, ...before });
        jest.spyOn(updateResourceScope.service, 'getResourceById').mockResolvedValue(resource);
        updateResourceScope.mockResourceImageService.saveImage.mockResolvedValue(after);
        updateResourceScope.resourceRepository.save.mockImplementation(async (value) => value as never);
        const emit = (updateResourceScope.service as any).eventEmitter.emit as jest.Mock;
        emit.mockClear();
        updateResourceScope.mockResourceImageService.deleteImage.mockClear();

        await updateResourceScope.service.updateResource(
          1,
          remove ? { deleteImage: true } : {},
          remove ? undefined : ({} as never),
        );

        expect(emit).toHaveBeenCalledWith(ResourceChangedEvent.EVENT_NAME, new ResourceChangedEvent(1));
        expect(updateResourceScope.mockResourceImageService.deleteImage).toHaveBeenCalledTimes(
          before.imageFilename ? 1 : 0,
        );
        // The old picture (and its focus file) goes, never the new one.
        if (before.imageFilename) {
          expect(updateResourceScope.mockResourceImageService.deleteImage).toHaveBeenCalledWith(
            1,
            before.imageFilename,
          );
        }
      },
    );

    it('should throw ResourceNotFoundException if resource not found', async () => {
      const resourceId = 999;
      const updateDto: UpdateResourceDto = {
        name: 'Updated Resource',
        type: ResourceType.Machine,
      };

      jest
        .spyOn(updateResourceScope.service, 'getResourceById')
        .mockRejectedValue(new ResourceNotFoundException(resourceId));

      await expect(updateResourceScope.service.updateResource(resourceId, updateDto)).rejects.toThrow(
        ResourceNotFoundException,
      );
    });
  });

  describe('access-only doors', () => {
    const door = () => createMockResource({ id: 3, type: ResourceType.Door });

    beforeEach(() => {
      scope.resourceRepository.create.mockImplementation((value) => value as Resource);
      scope.resourceRepository.save.mockImplementation(async (value) => value as Resource);
    });

    it('creates an access-only door', async () => {
      const created = await scope.service.createResource({ name: 'Side', type: ResourceType.Door, accessOnly: true });

      expect(created.accessOnly).toBe(true);
    });

    it.each([
      [{ type: ResourceType.Machine, accessOnly: true }, ACCESS_ONLY_DOORS_ONLY_MESSAGE],
      [
        { type: ResourceType.Door, accessOnly: true, separateUnlockAndUnlatch: true },
        ACCESS_ONLY_WITH_SEPARATE_UNLATCH_MESSAGE,
      ],
    ])('refuses to create %o', async (options, message) => {
      await expect(scope.service.createResource({ name: 'X', ...options })).rejects.toThrow(message);
      expect(scope.resourceRepository.save).not.toHaveBeenCalled();
    });

    it.each([
      ['access only on a door with separate unlatching', { separateUnlockAndUnlatch: true }, { accessOnly: true }],
      ['separate unlatching on an access-only door', { accessOnly: true }, { separateUnlockAndUnlatch: true }],
    ])('refuses to turn on %s', async (_name, stored, dto) => {
      jest.spyOn(scope.service, 'getResourceById').mockResolvedValue({ ...door(), ...stored });

      await expect(scope.service.updateResource(3, dto)).rejects.toThrow(ACCESS_ONLY_WITH_SEPARATE_UNLATCH_MESSAGE);
      expect(scope.resourceRepository.save).not.toHaveBeenCalled();
    });

    it('refuses to turn an access-only door into a machine', async () => {
      jest.spyOn(scope.service, 'getResourceById').mockResolvedValue({ ...door(), accessOnly: true });

      await expect(scope.service.updateResource(3, { type: ResourceType.Machine })).rejects.toThrow(
        ACCESS_ONLY_DOORS_ONLY_MESSAGE,
      );
    });

    it('switches a door from separate unlatching to access only in one update', async () => {
      jest.spyOn(scope.service, 'getResourceById').mockResolvedValue({ ...door(), separateUnlockAndUnlatch: true });

      const updated = await scope.service.updateResource(3, { accessOnly: true, separateUnlockAndUnlatch: false });

      expect(updated).toMatchObject({ accessOnly: true, separateUnlockAndUnlatch: false });
    });
  });

  describe('deleteResource', () => {
    const deleteResourceScope = inheritTestScope(
      {
        get resourceRepository() {
          return scope.resourceRepository;
        },
        set resourceRepository(value: ResourceStoreMock) {
          scope.resourceRepository = value;
        },
        get service() {
          return scope.service;
        },
        set service(value: typeof scope.service) {
          scope.service = value;
        },
        get audit() {
          return scope.audit;
        },
      },
      scope,
    );

    it('should delete a resource', async () => {
      deleteResourceScope.resourceRepository.softDelete.mockResolvedValue(1);

      await deleteResourceScope.service.deleteResource(1);

      expect(deleteResourceScope.resourceRepository.softDelete).toHaveBeenCalledWith(1);
    });

    it('audits deletion with the pre-delete safe projection and the flow it had', async () => {
      const resource = createMockResource({ id: 1, name: 'Lathe', type: ResourceType.Machine });
      jest.spyOn(deleteResourceScope.service, 'getResourceById').mockResolvedValue(resource);
      deleteResourceScope.resourceRepository.softDelete.mockResolvedValue(1);

      await deleteResourceScope.service.deleteResource(1, { id: 9 });

      expect(deleteResourceScope.audit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          domain: 'resource',
          action: 'resource.deleted',
          actor: expect.objectContaining({ id: 9 }),
          details: { 'before.name': 'Lathe', 'before.type': ResourceType.Machine, flowNodeCount: 3, flowEdgeCount: 2 },
        }),
      );
      expect(deleteResourceScope.resourceRepository.countFlowParts).toHaveBeenCalledWith(1);
    });

    it('bounds an oversized resource name in a deletion audit projection', async () => {
      const resource = createMockResource({
        id: 1,
        name: '\0'.repeat(5000) + '🙂'.repeat(5000),
        type: ResourceType.Machine,
      });
      jest.spyOn(deleteResourceScope.service, 'getResourceById').mockResolvedValue(resource);
      deleteResourceScope.resourceRepository.softDelete.mockResolvedValue(1);

      await deleteResourceScope.service.deleteResource(1, { id: 9 });

      const details = deleteResourceScope.audit.record.mock.calls[0][0].details;
      expect(details['before.name']).toMatch(/\.\.\.$/);
      expect(Buffer.byteLength(JSON.stringify(details), 'utf8')).toBeLessThanOrEqual(4096);
      expect(projectAuditRow(deleteResourceScope.audit.record.mock.calls[0][0])).not.toBeNull();
    });

    it('should throw ResourceNotFoundException if resource not found', async () => {
      deleteResourceScope.resourceRepository.softDelete.mockResolvedValue(0);

      await expect(deleteResourceScope.service.deleteResource(999)).rejects.toThrow(ResourceNotFoundException);
    });
  });
});

// 3D Printers — backend half. Bambu Lab, Prusa (PrusaLink), OctoPrint and Klipper (Moonraker) behind one driver
// contract (./drivers/contract). The printers are offered to flows, the Devices page and the machine page through
// `context.devices`; members use them on the machine page and at Attractap readers.
//
// Several API instances: every instance connects to every printer and records what it sees; unique keys and
// compare-and-set updates keep history, material, messages and the automatic pause single. Uploaded files are on the
// storage folder, which the instances have to share.
import type { PluginBackendModule, PluginContext } from '@attraccess/plugins-backend-sdk';
import { DynamicModule } from '@nestjs/common';
import { PrinterErrorsInterceptor } from './api/errors.interceptor';
import { PrinterLive } from './api/live.service';
import { PrinterMachineController } from './api/machine.controller';
import { PrintersController } from './api/printers.controller';
import { SlicerAdminController } from './api/slicer-admin.controller';
import { SlicerController } from './api/slicer.controller';
import { PrinterQueries } from './api/queries.service';
import { PRINTERS_AUDIT_DOMAIN, PrinterAudit } from './audit';
import { PrinterCamera } from './camera.service';
import { PLUGIN_CONTEXT, PRINTERS_CLOCK } from './constants';
import { PrinterAccess } from './control/access.service';
import { PrinterControl } from './control/control.service';
import { PrinterFiles } from './files/file.service';
import { EMAIL_TEMPLATES, NOTIFICATION_CATEGORIES } from './notifications/templates';
import { PrinterNotifier } from './notifications/notifier';
import { PRINTERS_PERMISSIONS } from './permissions';
import { PrinterAdmin } from './printers/admin.service';
import { PrinterConnections } from './printers/connections.service';
import { PrinterErrorTexts } from './printers/error-texts.service';
import { PrinterHealth } from './printers/health.service';
import { PrinterStore } from './printers/store';
import { PrinterCounters } from './prints/counters';
import { PrinterHousekeeping } from './prints/housekeeping.service';
import { PrintRecorder } from './prints/recorder.service';
import { PrinterDeviceProvider } from './provider/provider.service';
import { readerUiProvider } from './reader/runtime';
import { PrinterReader } from './reader/reader.service';
import { SlicerAccess } from './slicer/access.service';
import { SlicerClient } from './slicer/client';
import { SlicingData } from './slicer/data.service';
import { SlicerLibrary } from './slicer/library.service';
import { SlicePlates } from './slicer/plate.service';
import { FileReadiness } from './slicer/readiness.service';
import { SlicerProfiles } from './slicer/profiles.service';
import { SliceProjects } from './slicer/projects.service';
import { SliceQueue } from './slicer/queue.service';
import { readDeployment, SLICER_DEPLOYMENT, SlicerSettings } from './slicer/settings.service';
import { Slicing } from './slicer/slice.service';
import { printersStorage } from './storage';

class PrintersPluginModule {}

const plugin: PluginBackendModule = {
  storage: printersStorage,
  permissions: PRINTERS_PERMISSIONS,
  auditDomains: [PRINTERS_AUDIT_DOMAIN],
  notificationCategories: [...NOTIFICATION_CATEGORIES],
  emailTemplates: EMAIL_TEMPLATES,
  readerUi: readerUiProvider,
  register(context: PluginContext): DynamicModule {
    return {
      module: PrintersPluginModule,
      // The slicer's controllers first: `printers/:id/settings` would otherwise take `printers/slicer/settings`.
      controllers: [SlicerAdminController, SlicerController, PrintersController, PrinterMachineController],
      providers: [
        { provide: PLUGIN_CONTEXT, useValue: context },
        { provide: PRINTERS_CLOCK, useValue: () => new Date() },
        PrinterErrorsInterceptor,
        PrinterStore,
        PrinterErrorTexts,
        PrinterConnections,
        PrinterAudit,
        PrinterNotifier,
        PrintRecorder,
        PrinterCounters,
        PrinterHealth,
        FileReadiness,
        PrinterFiles,
        PrinterHousekeeping,
        PrinterAccess,
        PrinterControl,
        PrinterCamera,
        PrinterAdmin,
        PrinterQueries,
        PrinterLive,
        PrinterDeviceProvider,
        PrinterReader,
        { provide: SLICER_DEPLOYMENT, useValue: readDeployment() },
        SlicerSettings,
        SlicerClient,
        SlicerProfiles,
        SliceProjects,
        SlicePlates,
        SlicerLibrary,
        Slicing,
        SliceQueue,
        SlicingData,
        SlicerAccess,
      ],
    };
  },
};

export default plugin;

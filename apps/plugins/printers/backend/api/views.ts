// What the API says about a printer. Each view holds only what its reader may know; no address or secret except in the
// administrator's connection view.
import type { PrinterRights } from '../control/access.service';
import { driverById } from '../drivers/registry';
import type { PrinterSnapshot } from '../drivers/contract';
import type { PrinterRow, PrintRow } from '../storage';

export function machineView(
  printer: PrinterRow,
  snapshot: PrinterSnapshot,
  rights: PrinterRights,
  open: PrintRow | null,
) {
  const seen = rights.manager || rights.hasSession;
  return {
    printerId: printer.id,
    name: printer.name,
    online: snapshot.online,
    state: snapshot.state,
    progress: snapshot.progress,
    remainingSeconds: snapshot.remainingSeconds,
    rights,
    controllable: snapshot.controllable,
    capabilities: [...snapshot.capabilities],
    /** File name endings the printer takes. */
    fileExtensions: driverById(printer.driver)?.fileExtensions ?? [],
    // Everything below is for people who work with the printer now.
    fileName: rights.details ? (snapshot.job?.fileName ?? null) : null,
    layer: seen ? snapshot.layer : null,
    totalLayers: seen ? snapshot.totalLayers : null,
    temperatures: seen ? snapshot.temperatures : null,
    light: rights.control ? snapshot.light : null,
    materials: seen ? snapshot.materials : [],
    usedGrams: seen && open && open.usedMg !== null ? open.usedMg / 1000 : null,
    estimated: open ? !open.measured : false,
    faults: seen ? snapshot.faults.map(({ severity, text, url }) => ({ severity, text, url })) : [],
  };
}

export type MachineView = ReturnType<typeof machineView>;

export function adminView(printer: PrinterRow, snapshot: PrinterSnapshot, secretKeys: string[]) {
  return {
    id: printer.id,
    name: printer.name,
    driver: printer.driver,
    host: printer.host,
    port: printer.port,
    serial: (printer.options as Record<string, string>)['serial'] ?? null,
    username: (printer.options as Record<string, string>)['username'] ?? null,
    model: printer.model,
    /** Which secrets are stored; never their value. */
    storedSecrets: secretKeys,
    certificate: printer.pinnedCertificate,
    certificateChanged: snapshot.faults.some((fault) => fault.code === 'certificate_changed'),
    online: snapshot.online,
    controllable: snapshot.controllable,
    capabilities: [...snapshot.capabilities],
    state: snapshot.state,
    resourceId: printer.resourceId,
    membersControl: printer.membersControl,
    membersUpload: printer.membersUpload,
    membersCamera: printer.membersCamera,
    noSessionAction: printer.noSessionAction,
    blockOnError: printer.blockOnError,
    blockOnOffline: printer.blockOnOffline,
    diagnostics: snapshot.diagnostics,
  };
}

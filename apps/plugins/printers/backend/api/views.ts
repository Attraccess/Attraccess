// What the API says about a printer. Each view holds only what its reader may know; no address or secret except in the
// administrator's connection view.
import type { PrinterRights } from '../control/access.service';
import { driverById } from '../drivers/registry';
import { CERTIFICATE_CHANGED_FAULT, currentFaults, NO_FILAMENT_STATE, type PrinterSnapshot } from '../drivers/contract';
import { startState } from '../control/starting';
import type { PrinterRow, PrintRow } from '../storage';

export function machineView(
  printer: PrinterRow,
  snapshot: PrinterSnapshot,
  rights: PrinterRights,
  open: PrintRow | null,
  now: Date,
) {
  const seen = rights.manager || rights.hasSession;
  // What an offline printer said last is not shown as what it does now; `online` labels its state and file.
  const live = snapshot.online;
  return {
    printerId: printer.id,
    name: printer.name,
    online: snapshot.online,
    state: snapshot.state,
    /** A start is under way: the file is being sent, or the printer never answered. */
    starting: startState(printer, now),
    progress: live ? snapshot.progress : null,
    remainingSeconds: live ? snapshot.remainingSeconds : null,
    rights,
    controllable: snapshot.controllable,
    capabilities: [...snapshot.capabilities],
    /** File name endings the printer takes. */
    fileExtensions: driverById(printer.driver)?.fileExtensions ?? [],
    // Everything below is for people who work with the printer now.
    fileName: rights.details ? (snapshot.job?.fileName ?? null) : null,
    layer: seen && live ? snapshot.layer : null,
    totalLayers: seen && live ? snapshot.totalLayers : null,
    temperatures: seen && live ? snapshot.temperatures : null,
    light: rights.control && live ? snapshot.light : null,
    materials: seen ? snapshot.materials : [],
    filament: seen && live ? snapshot.filament : NO_FILAMENT_STATE,
    homed: seen && live ? snapshot.homed : null,
    bedAxis: snapshot.bedAxis,
    maxTemperatures: snapshot.maxTemperatures,
    /** Diameter of the nozzle the printer says it has. */
    nozzleDiameter: snapshot.nozzleDiameter ?? null,
    usedGrams: seen && live && open && open.usedMg !== null ? open.usedMg / 1000 : null,
    estimated: open ? !open.measured : false,
    faults: seen ? currentFaults(snapshot).map(({ severity, text, url }) => ({ severity, text, url })) : [],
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
    certificateChanged: snapshot.faults.some((fault) => fault.code === CERTIFICATE_CHANGED_FAULT),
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

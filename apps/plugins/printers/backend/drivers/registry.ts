// The brands the plugin knows. A further brand is one more entry here.
import type { PrinterDriver } from './contract';
import { bambuDriver } from './bambu/driver';
import { moonrakerDriver } from './moonraker/driver';
import { octoprintDriver } from './octoprint/driver';
import { prusalinkDriver } from './prusalink/driver';

export const DRIVERS: PrinterDriver[] = [bambuDriver, prusalinkDriver, octoprintDriver, moonrakerDriver];

export const driverById = (id: string): PrinterDriver | null => DRIVERS.find((driver) => driver.id === id) ?? null;

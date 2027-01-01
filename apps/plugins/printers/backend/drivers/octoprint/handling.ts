// The requests for movement, extruding and temperatures. OctoPrint makes the G-code and refuses what cannot be done now.
import type { PrinterCommand } from '../contract';

/** Null: OctoPrint has nothing for it. */
export function handlingRequest(command: PrinterCommand, tools: number): { path: string; body: object } | null {
  switch (command.type) {
    case 'home':
      return { path: '/api/printer/printhead', body: { command: 'home', axes: ['x', 'y', 'z'] } };
    case 'move':
      return { path: '/api/printer/printhead', body: { command: 'jog', [command.axis]: command.millimetres } };
    case 'extrude':
      return { path: '/api/printer/tool', body: { command: 'extrude', amount: command.millimetres } };
    case 'temperature':
      if (command.heater === 'bed')
        return { path: '/api/printer/bed', body: { command: 'target', target: command.celsius } };
      // OctoPrint does not tell which of several tools is active; the printer knows.
      return tools > 1
        ? { path: '/api/printer/command', body: { command: `M104 S${command.celsius}` } }
        : { path: '/api/printer/tool', body: { command: 'target', targets: { tool0: command.celsius } } };
    default:
      return null;
  }
}

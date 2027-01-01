// A sidecar that answers like the real one, without OrcaSlicer: it records what it is asked and returns G-code.
import { decodeSliceRequest, SLICER_PATHS, type SliceHeader } from '@attraccess/slicer-contract';
import { createServer, type Server } from 'node:http';

export const TOKEN = 'a-test-token-of-more-than-32-characters';

export const GCODE = [
  '; printer_model = Test One',
  'M83',
  'G1 X10 Y10 E2',
  ';LAYER_CHANGE',
  ';Z:0.2',
  ';TYPE:Outer wall',
  'G1 X60 Y60 F3000',
  'G1 X80 Y60 E3',
  'G3 X80 Y80 I0 J10 E1',
  '; filament used [g] = 4.20',
  '; estimated printing time (normal mode) = 1h 2m 3s',
].join('\n');

const PROFILES = {
  machine: {
    printable_area: ['0x0', '200x0', '200x200', '0x200'],
    printable_height: '180',
    nozzle_diameter: ['0.4'],
    min_layer_height: ['0.08'],
    max_layer_height: ['0.28'],
    machine_max_speed_x: ['500', '200'],
  },
  process: { layer_height: '0.2', wall_loops: '2', sparse_infill_density: '15%' },
  filament: { filament_type: ['PLA'], nozzle_temperature: ['220'], nozzle_temperature_range_high: ['240'] },
};

export class FakeSlicer {
  url = '';
  readonly slices: { header: SliceHeader; plate: Buffer }[] = [];
  /** What a slice answers: G-code, or a sliced 3MF. */
  gcode: string | Buffer = GCODE;
  warnings = ['Thin wall'];
  /** Values by profile name that replace those of its kind. */
  readonly named: Record<string, Record<string, unknown>> = {};
  /** Names of the built-in profiles; those that name other printers in `named` are left out. */
  readonly machines = ['machine'];
  readonly processes = ['fine', 'standard', 'fast'];
  readonly filaments = ['pla'];
  readonly filamentIds: Record<string, string> = {};
  /** What the options were asked for. */
  readonly asked: string[] = [];
  /** When set, slices are refused with this; `hang` never answers. */
  fail: { code: string; returnCode?: number; message?: string } | 'hang' | null = null;
  contract = '1.1';
  /** False: options name the profiles only, as before contract 1.1. */
  bulk = true;
  private server: Server | null = null;

  async start(): Promise<this> {
    this.server = createServer((request, response) => {
      const chunks: Buffer[] = [];
      request.on('data', (chunk) => chunks.push(chunk));
      request.on('end', () => {
        const answer = (status: number, body: unknown) => {
          response.writeHead(status, { 'Content-Type': 'application/json' });
          response.end(JSON.stringify(body));
        };
        if (request.headers.authorization !== `Bearer ${TOKEN}`) return answer(401, { code: 'unauthorized' });
        const path = (request.url ?? '').split('?')[0];
        if (path === SLICER_PATHS.version)
          return answer(200, { sidecar: '1', contract: this.contract, orcaslicer: '2.5.4' });
        if (path === SLICER_PATHS.profiles)
          return answer(
            200,
            this.machines.map((name) => ({
              vendor: 'Test',
              name,
              model: name,
              nozzle: 0.4,
              defaultProcess: null,
              defaultFilaments: [],
            })),
          );
        if (path === SLICER_PATHS.options) {
          const machine = new URL(request.url ?? '', 'http://fake').searchParams.get('machine') ?? '';
          this.asked.push(machine);
          const options = this.optionsOf(machine);
          const bare = ({ values: _values, ...item }: Record<string, unknown>) => item;
          if (this.bulk) return answer(200, options);
          return answer(200, {
            processes: options.processes.map(bare),
            filaments: options.filaments.map((item) => ({ ...bare(item), filamentId: undefined })),
          });
        }
        if (path === SLICER_PATHS.resolve) {
          const asked = JSON.parse(Buffer.concat(chunks).toString()) as Record<
            string,
            { name?: string; content?: { name?: string; inherits?: string } }
          >;
          if (Object.values(asked).some((selection) => selection.content?.inherits === 'missing'))
            return answer(422, { code: 'unknown_profile' });
          return answer(
            200,
            Object.fromEntries(
              Object.entries(asked).map(([kind, { name: builtIn, content }]) => {
                // An own profile comes back under the name of the built-in one it inherits from.
                const name = builtIn ?? content?.inherits;
                const own: Record<string, unknown> = { ...content };
                delete own.name;
                return [
                  kind,
                  { ...PROFILES[kind as 'machine'], ...(name ? { name, ...this.named[name] } : {}), ...own },
                ];
              }),
            ),
          );
        }
        const slice = decodeSliceRequest(Buffer.concat(chunks));
        if (!slice) return answer(400, { code: 'bad_request' });
        this.slices.push(slice);
        if (this.fail === 'hang') return;
        if (this.fail) return answer(422, this.fail);
        response.writeHead(200, { 'x-slicer-warnings': encodeURIComponent(JSON.stringify(this.warnings)) });
        response.end(this.gcode);
      });
    });
    await new Promise<void>((resolve) => this.server?.listen(0, '127.0.0.1', resolve));
    const address = this.server.address();
    this.url = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`;
    return this;
  }

  private optionsOf(machine: string) {
    const profiles = (kind: 'process' | 'filament', names: string[]) =>
      names.flatMap((name) => {
        const values: Record<string, unknown> = { ...PROFILES[kind], ...this.named[name] };
        const printers = values.compatible_printers as string[] | undefined;
        return printers && !printers.includes(machine) ? [] : [{ name, values }];
      });
    return {
      processes: profiles('process', this.processes).map((item) => ({
        ...item,
        layerHeight: Number(item.values.layer_height),
      })),
      filaments: profiles('filament', this.filaments).map((item) => ({
        ...item,
        type: (item.values.filament_type as string[])[0],
        filamentId: this.filamentIds[item.name] ?? null,
      })),
    };
  }

  async stop(): Promise<void> {
    this.server?.closeAllConnections();
    await new Promise((resolve) => this.server?.close(resolve));
  }
}

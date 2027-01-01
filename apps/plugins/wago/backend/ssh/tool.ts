import { run } from './run';
import { WagoSshError } from './ssh-errors';

/** The output of an OpenSSH client tool (`ssh-keyscan`, `ssh-keygen`); a missing client is its own failure. */
export async function runSshTool(command: string, args: string[], timeoutMs: number, maxOutputBytes: number) {
  const result = await run(command, args, { timeoutMs, maxOutputBytes });
  if (result.stopped === 'missing') throw new WagoSshError('tools-missing');
  if (result.code !== 0) throw new Error('The OpenSSH tool failed.');
  return result.stdout;
}

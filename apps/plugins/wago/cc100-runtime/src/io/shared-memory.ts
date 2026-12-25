import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { constants } from 'node:fs';
import { access } from 'node:fs/promises';
import { monotonicNow } from '../monotonic-clock';
import { type WriteAdmission, WriteAdmissionError } from '../runtime/types';

/**
 * Onboard I/O of the 751-9402, whose X5 and X12 terminals belong to a Cortex-M4 coprocessor. Linux reaches it through
 * a shared-memory block that FW31 and FW32 export as the UIO device `UIO_SHM` (`/dev/ONBOARD_IO`); the installer passes
 * it into the container. The protocol (version 3) is the one WAGO's `libioaccess` 0.0.5 (FW31) and 0.0.6 (FW32)
 * speak, re-implemented for digital channels only, with nothing loaded from the host (see HARDWARE.md):
 *
 * - Header words: +0x00 magic 0x1012, +0x10 protocol version 3, +0x14 block size, +0x18 write-permission owner,
 *   +0x1c descriptor count, +0x24 host state (4 = ready), +0x28 lock grant (4), +0x2c lock request (2) / release (1).
 * - Descriptors from +0xb4, 56 bytes each: u16 kind A/B at +0/+4, u16 channel A/B at +8/+10, flags +0x0c (bit 0 new
 *   value, bit 1 configuration request, bit 7 output mode), status +0x14 (bit 0 valid, bit 1 acknowledged, bit 2
 *   fault), value +0x18. Kind 0x64 is a digital input, 0x65 a digital output.
 *
 * The write-permission owner word is WAGO's own exclusivity contract: while it holds Attraccess' id, the WBM I/O
 * check cannot switch to control mode. The helper refuses to start when another owner holds it.
 */
export const SHARED_MEMORY_IO_PATH = '/run/attraccess-wago/io/onboard';

/** `ATTRACCESS_OWNER` of the helper: "A\xac" plus instance 1. Any other non-zero owner is a foreign writer. */
export const SHARED_MEMORY_IO_OWNER = 0x41ac0001;

/** Kinds and channel ids of the 751-9402 terminals the configuration-v1 channels map to. */
export const SHARED_MEMORY_DIGITAL_INPUT = 0x64;
export const SHARED_MEMORY_DIGITAL_OUTPUT = 0x65;

export type SharedMemoryErrorCode = 'busy' | 'protocol' | 'lock' | 'fault' | 'channel' | 'helper';

export class SharedMemoryIoError extends Error {
  constructor(
    readonly code: SharedMemoryErrorCode,
    message: string,
  ) {
    super(message);
  }
}

/** Longer than the helper's worst case: start-up lock (2 s) plus a first write (lock 2 s, acknowledgement 1 s, lock 2 s). */
const REQUEST_TIMEOUT_MS = 8000;
/** After the helper stops, requests fail with its last error for this long instead of starting a new helper each. */
const RESTART_DELAY_MS = 5000;

const MESSAGES: Record<SharedMemoryErrorCode, string> = {
  busy: 'Another program holds the 751-9402 onboard I/O (for example the WBM I/O check in control mode)',
  protocol: 'The 751-9402 onboard I/O block has an unknown layout; firmware 04.09.01(31) or 04.10.06(32) is required',
  lock: 'The 751-9402 I/O coprocessor did not grant access in time',
  fault: 'The 751-9402 I/O coprocessor reports a fault on this channel',
  channel: 'The 751-9402 I/O coprocessor does not provide this channel',
  helper: 'The 751-9402 onboard I/O helper stopped (Python3 required)',
};

/**
 * One long-lived Python process maps the block and serves one request per line: `R <kind> <id>` reads,
 * `W <id> <0|1> [<expiry>]` writes a digital output (switching the terminal to output mode first), `X` hands the
 * terminals back (inputs) and releases the write permission. Replies are `V <value>`, `E <code>`, or `F <code>` when the
 * helper cannot serve at all and exits. Lock waits are bounded (2 s). The expiry (epoch milliseconds) is checked after
 * each lock wait: an expired write leaves the value untouched and is answered `E expired`.
 */
export const SHARED_MEMORY_PROGRAM = `
import os,sys,mmap,time
OWNER=${SHARED_MEMORY_IO_OWNER}
def fail(code):
 sys.stdout.write('F '+code+'\\n'); sys.stdout.flush(); sys.exit(3)
fd=os.open(sys.argv[1],os.O_RDWR|os.O_SYNC)
m=mmap.mmap(fd,4096,mmap.MAP_SHARED,mmap.PROT_READ|mmap.PROT_WRITE)
w=memoryview(m).cast('I'); h=memoryview(m).cast('H')
if w[0]!=0x1012 or w[4]!=3 or not 0xb4<=w[5]<=4096 or not 0<w[7]<=(w[5]-0xb4)//56: fail('protocol')
if w[6] not in (0,OWNER): fail('busy')
if w[9]!=4:
 w[9]=2; w[2]=w[0]; w[11]=1
 end=time.monotonic()+2
 while w[8]==1:
  if time.monotonic()>end: fail('lock')
  time.sleep(0.0001)
 w[9]=4
if w[6] not in (0,OWNER): fail('busy')
claimed=w[6]==0
w[6]=OWNER
def find(kind,ch):
 for i in range(w[7]):
  b=(0xb4+i*56)//2
  if (h[b]==kind and h[b+4]==ch) or (h[b+2]==kind and h[b+5]==ch): return (0xb4+i*56)//4
 return None
def lock():
 w[11]=2; end=time.monotonic()+2
 while w[10]!=4:
  if time.monotonic()>end: return False
  time.sleep(0.0001)
 return True
def mode(d,ch):
 f=w[d+3]
 if h[d*2+5]==ch:
  f|=0x80
  if w[d+5]&1: f&=~1
 else: f&=~0x80
 w[d+3]=f|2
outputs=set()
def reply(text):
 sys.stdout.write(text+'\\n'); sys.stdout.flush()
def expired(a):
 return len(a)==4 and time.time()*1000>=int(a[3])
for line in sys.stdin:
 a=line.split()
 if a==['X']:
  # Every output-mode terminal goes back to input, also those an earlier helper switched. Without the lock the write
  # permission stays held, so no other writer meets terminals still in output mode.
  if w[6]!=OWNER: reply('V 0'); break
  if not lock():
   w[11]=1
   # A block this helper found unowned and switched nothing on holds no Attraccess output: give the permission back.
   if claimed and not outputs: w[6]=0; reply('V 0')
   else: reply('E lock')
   break
  for i in range(w[7]):
   d=(0xb4+i*56)//4
   if (h[d*2]==0x65 or h[d*2+2]==0x65) and w[d+3]&0x80: mode(d,-1)
  w[11]=1; w[6]=0
  reply('V 0'); break
 if len(a) not in ((3,4) if a[:1]==['W'] else (3,)) or a[0] not in ('R','W') or not all(x.isdigit() for x in a[1:]): reply('E protocol'); continue
 kind,ch,value=(int(a[1]),int(a[2]),0) if a[0]=='R' else (0x65,int(a[1]),int(a[2]))
 d=find(kind,ch)
 if d is None: reply('E channel'); continue
 if w[6]!=OWNER: reply('E busy'); continue
 if a[0]=='W' and ch not in outputs:
  # Output mode is its own configuration request; the coprocessor acknowledges it (status bit 1) before the value.
  if not lock(): w[11]=1; reply('E lock'); continue
  if expired(a): w[11]=1; reply('E expired'); continue
  mode(d,ch); w[11]=1; end=time.monotonic()+1
  while not w[d+5]&2:
   if time.monotonic()>end: break
   time.sleep(0.001)
  if not w[d+5]&2: reply('E lock'); continue
  outputs.add(ch)
 if not lock(): w[11]=1; reply('E lock'); continue
 if expired(a): w[11]=1; reply('E expired'); continue
 s=w[d+5]
 if s&4:
  w[d+3]=w[d+3]&~(3 if a[0]=='W' else 2); w[11]=1; reply('E fault'); continue
 if a[0]=='W':
  w[d+6]=1 if value else 0
  if not s&1: w[d+3]=w[d+3]|1
  if s&2: w[d+3]=w[d+3]&~2
  w[11]=1; reply('V '+str(w[d+6]))
 else:
  v=w[d+6]
  if s&2: w[d+3]=w[d+3]&~2
  w[11]=1; reply('V '+str(v))
`;

type Pending = { resolve: (value: number) => void; reject: (error: Error) => void };

/**
 * Serialises requests to one helper process. A stopped helper is replaced by a request after `restartDelayMs`; until
 * then requests fail with its last error, so a busy or broken block does not start a helper per request.
 */
export class SharedMemoryOnboardIo {
  private child: ChildProcessWithoutNullStreams | undefined;
  private pending: Pending[] = [];
  private buffer = '';
  private queue: Promise<unknown> = Promise.resolve();
  private released = false;
  private lastError: SharedMemoryIoError | undefined;
  private restartAt = 0;

  constructor(
    readonly path = SHARED_MEMORY_IO_PATH,
    private readonly timeoutMs = REQUEST_TIMEOUT_MS,
    private readonly restartDelayMs = RESTART_DELAY_MS,
    private readonly start: (path: string) => ChildProcessWithoutNullStreams = (device) =>
      spawn('python3', ['-c', SHARED_MEMORY_PROGRAM, device], { stdio: ['pipe', 'pipe', 'pipe'] }),
  ) {}

  async checkAvailability(): Promise<void> {
    await access(this.path, constants.R_OK | constants.W_OK);
    // Opening the block proves the protocol and claims the write permission before any output is written.
    await this.read(SHARED_MEMORY_DIGITAL_INPUT, 21);
  }

  async read(kind: number, id: number): Promise<number> {
    return this.request(`R ${kind} ${id}`);
  }

  /** `admit` runs when the request leaves the queue; its expiry also travels to the helper, which can still wait. */
  async write(id: number, value: boolean, admit?: WriteAdmission): Promise<void> {
    const expiry = admit?.expiresAt === undefined ? '' : ` ${Math.floor(admit.expiresAt)}`;
    const echoed = await this.request(`W ${id} ${value ? 1 : 0}${expiry}`, admit);
    if (echoed !== (value ? 1 : 0)) throw new SharedMemoryIoError('fault', MESSAGES.fault);
  }

  /**
   * Hands every output-mode terminal back to input and releases the write permission (controller removal), also when
   * no helper runs. Later requests are refused. Fails when the coprocessor did not grant access to a block that may
   * hold Attraccess outputs: the permission then stays held.
   */
  async release(): Promise<void> {
    const released = this.queue.then(() => {
      this.released = true;
      this.restartAt = 0;
      return this.send('X', true);
    });
    this.queue = released.catch(() => undefined);
    try {
      await released;
    } catch (error) {
      // Another owner holds the block: there is nothing of Attraccess' to release.
      if (!(error instanceof SharedMemoryIoError && error.code === 'busy')) throw error;
    } finally {
      this.stop();
    }
  }

  private request(line: string, admit?: WriteAdmission): Promise<number> {
    const next = this.queue.then(() => {
      admit?.();
      return this.send(line);
    });
    this.queue = next.catch(() => undefined);
    return next;
  }

  private send(line: string, release = false): Promise<number> {
    if (this.released && !release) return Promise.reject(new SharedMemoryIoError('helper', MESSAGES.helper));
    if (!this.child && monotonicNow() < this.restartAt)
      return Promise.reject(this.lastError ?? new SharedMemoryIoError('helper', MESSAGES.helper));
    const child = this.ensure();
    return new Promise<number>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.stop();
        reject(new SharedMemoryIoError('helper', MESSAGES.helper));
      }, this.timeoutMs);
      this.pending.push({
        resolve: (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        reject: (error) => {
          clearTimeout(timer);
          reject(error);
        },
      });
      child.stdin.write(`${line}\n`);
    });
  }

  private ensure(): ChildProcessWithoutNullStreams {
    if (this.child) return this.child;
    const child = this.start(this.path);
    this.child = child;
    this.buffer = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      if (this.child !== child) return;
      this.buffer += chunk;
      if (this.buffer.length > 4096) return this.fail(child, new SharedMemoryIoError('helper', MESSAGES.helper));
      let newline: number;
      while ((newline = this.buffer.indexOf('\n')) >= 0) {
        const reply = this.buffer.slice(0, newline);
        this.buffer = this.buffer.slice(newline + 1);
        const waiting = this.pending.shift();
        if (!waiting) continue;
        const value = /^V (\d{1,10})$/.exec(reply);
        if (reply === 'E expired') {
          waiting.reject(new WriteAdmissionError('expired'));
          continue;
        }
        const error = /^([EF]) (busy|protocol|lock|fault|channel)$/.exec(reply);
        if (value) waiting.resolve(Number(value[1]));
        else if (error) {
          const code = error[2] as SharedMemoryErrorCode;
          const failure = new SharedMemoryIoError(code, MESSAGES[code]);
          waiting.reject(failure);
          // The helper exits after a fatal reply: requests already sent to it, and those until the restart, fail with
          // the same reason. A request error (fault, channel) leaves the helper serving.
          if (error[1] === 'F') return this.fail(child, failure);
        } else waiting.reject(new SharedMemoryIoError('helper', MESSAGES.helper));
      }
    });
    child.stderr.resume();
    child.stdin.on('error', () => this.fail(child, new SharedMemoryIoError('helper', MESSAGES.helper)));
    child.once('error', () => this.fail(child, new SharedMemoryIoError('helper', MESSAGES.helper)));
    child.once('close', () => this.fail(child, new SharedMemoryIoError('helper', MESSAGES.helper)));
    return child;
  }

  private fail(child: ChildProcessWithoutNullStreams, error: Error): void {
    if (this.child !== child) return;
    this.child = undefined;
    this.lastError = error instanceof SharedMemoryIoError ? error : undefined;
    this.restartAt = monotonicNow() + this.restartDelayMs;
    child.kill('SIGKILL');
    for (const waiting of this.pending.splice(0)) waiting.reject(error);
  }

  private stop(): void {
    if (this.child) this.fail(this.child, new SharedMemoryIoError('helper', MESSAGES.helper));
  }
}

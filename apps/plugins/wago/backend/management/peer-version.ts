/** OpenSSH kex_exchange_identification's DEBUG1 record. Only consume this after
 * the SAME SSH process has completed host-key verification and authentication.
 * https://github.com/openssh/openssh-portable/blob/V_10_0_P2/kex.c
 * Never retain/log diagnostic output. Duplicate, conflicting or absent evidence
 * is unknown, including a remote command attempting to inject another record.
 */
import { isManagedDropbearVersion, type ManagedDropbearVersion } from './model';

export class ManagementPeerVersion {
  private line = '';
  private overflow = false;
  private records = 0;
  private recognized: ManagedDropbearVersion | null = null;

  write(chunk: Buffer): void {
    for (const byte of chunk) {
      if (byte === 10) {
        if (this.line.startsWith('debug1: Remote protocol version ')) {
          this.records++;
          const version =
            /^debug1: Remote protocol version 2\.0, remote software version dropbear_(\d{4}\.\d{2})$/.exec(
              this.line.replace(/\r$/, ''),
            )?.[1];
          this.recognized = !this.overflow && isManagedDropbearVersion(version) ? version : null;
        }
        this.line = '';
        this.overflow = false;
      } else if (this.line.length < 256) this.line += String.fromCharCode(byte);
      else this.overflow = true;
    }
  }

  result(): ManagedDropbearVersion | 'unknown' {
    return this.records === 1 && this.recognized && !this.line.startsWith('debug1: Remote protocol version ')
      ? this.recognized
      : 'unknown';
  }
}

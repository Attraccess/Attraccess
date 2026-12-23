# CC100 FW31 software support boundaries

> [!NOTE]
> Only available when the **WAGO** plugin is installed. See [Installing Plugins](plugins/installing-plugins.md).

## Firmware policy for all variants

Every CC100 variant Attraccess commissions (`751-9301`, `751-9401`, `751-9402`, `751-9403`; see
[supported controller variants](plugins/wago/cc100-commissioning.md#supported-controller-variants))
must run firmware **04.09.01(31)** or **04.10.06(32)**. The same rule applies to all
variants, not one per variant. Both firmwares ship the same `/etc/os-release`; only
`/etc/REVISIONS` tells them apart. Delivery refuses any other firmware and names the
version it found and the ones it accepts; update the controller, restart it and
start a new commissioning session. The server setting `WAGO_CC100_FIRMWARE_BASELINE`
stays `31`: it names the oldest accepted firmware generation, and firmware 32 is
accepted under it.

The `751-9402` runs its onboard I/O on a coprocessor; the runtime drives it through the
shared-memory device `/dev/ONBOARD_IO` (see
[supported controller variants](plugins/wago/cc100-commissioning.md#supported-controller-variants)).

## 2026-09-06 supersession: destructive commissioning

The product decision on **2026-09-06** supersedes the prior-workload preservation
and restoration requirements recorded below. Commissioning takes over the CC100:
existing applications and workloads may stop working or be erased. Attraccess
does not preserve, back up, or restore preexisting CODESYS programs, retained PLC
data, other workloads, or their host settings. There is one destructive-install
consequence confirmation; no separate PLC backup approval or mandatory WBM gate.

The current delivery contract always stops and permanently disables CODESYS and
verifies both process and boot state **before granting digital I/O**. Failure to
verify prevents enrollment/runtime launch. This applies even when CODESYS was
already stopped. Supported vendor Docker activation/install and persistent narrow
I/O preparation are part of delivery; unsupported components, missing registers,
and independent output writers still fail closed. See the current
[platform contract](plugins/wago/commissioning-platform.md) and
[operator walkthrough](plugins/wago/cc100-commissioning.md).

Cleanup reconciles the failed installation and its credentials; it does not undo the destructive takeover
or re-enable CODESYS. Integrity journals, pinned SSH, checksum-checked offline artifacts, TLS enrollment,
fresh credentials/consent on retry, and management-access recovery remain required. Full management
hardening is separate; a successful installation does not provide it.

The sections below remain as decision history. Their old preservation gates and blanket statements that
Docker/I/O preparation is unimplemented are superseded, not instructions for the current operator
workflow. Source compatibility checks remain necessary; the product decision does not mean that arbitrary
firmware or unknown component versions are supported.

### Security follow-up on 2026-09-06

The later security revision supersedes the intermediate `on-failure:5` Docker
restart design. Current deployment uses Docker restart policy `no` and a root-owned
host supervisor. Each of at most five crash restarts per supervisor run repeats
the full CODESYS, ownership and narrow-permission gate; running writers are also
checked periodically. Observation failures, conflicts and retry exhaustion disable
enablement and attempt bounded containment. An unavailable daemon or unverified
container stop remains a failure with recovery ownership retained.

The later spec correction also supersedes the intermediate instruction to invoke the boot hook after any
supervisor failure. Ordinary daemon-only restart permits checked startup only while enablement remains
present. Containment removes that enablement; hook `start` currently exits `0` without restarting, and
reboot does not clear the latch. Current guided sessions retain the tokened [wizard
cleanup/recommissioning route](plugins/wago/cc100-commissioning.md#recover-after-latched-containment):
cleanup, then retry an unclaimed installation or remove the claimed registration and commission anew.
Only installation recreates enablement; there is no manual marker creation and no UI/API re-enable
operation. Missing recovery ownership or unverified cleanup remains a blocker.

The host guard rejects UID/GID 10001 account/group collisions, unrelated processes
using that identity, unverified namespace mappings and unowned writable DOUT
descriptors, including inode aliases. Owned runtime exemptions require full Docker
ID, namespace and cgroup checks. Configuration/lock paths and staged boot publication
must satisfy root-ownership, permission and file-type checks. This is software
enforcement with observation/race limits, not a safety function.

## Decision history before the 2026-09-06 scope change

The operator interface is guided commissioning; the notes below are not manual operator setup instructions.

### Implemented subset (historical)

Host and shell checks require unambiguous CC100 FW31 identity. A BSP label alone
is insufficient. Runtime delivery retains interrupted-delivery recovery, minimum
container privileges, exact digital-register mounts and competing-container checks.
Both a running CODESYS process and its saved `S98_runtime` boot link block
installation without changing PLC data.

The management UI supports additive keys for an existing non-root OpenSSH account
or a **Dropbear 2025.88** (firmware 31) or **2025.89** (firmware 32) peer identified on the same successfully authenticated,
pinned SSH connection. OpenSSH's identification record is parsed in memory and
discarded; absent, duplicate or conflicting records remain unknown. Root process
executable access is not needed. Unknown versions, mixed daemons and root accounts
are rejected. Other Dropbear processes are not assigned the connected peer's version.
The record format comes from [OpenSSH's identification exchange](https://github.com/openssh/openssh-portable/blob/V_10_0_P2/kex.c).
It is used only after that same SSH client exits successfully with strict host-key
checking and authentication. Connection sharing is disabled.
Each new key disables agent, port and X11 forwarding and PTY allocation. The
journal provides atomic addition, expiry, interruption recovery and concurrent-edit
refusal. A fresh pinned connection must authenticate with only the new key. A
custom authorized-key directory or PAM rejection fails verification and invokes
recovery. This proves account command access, not a least-privilege executor;
shell commands retain that account's privileges. Full baseline support is
explicitly `UNSUPPORTED`; enrollment does not claim root/password or WBM restrictions.

The old installed-Docker start action is disabled. Its assumed LSB `status=3`
contract is contradicted by vendor source, and its daemon-only journal cannot
reverse networking hooks. Inspection never invokes an init status action and
accepts the existence of the normal vendor `daemon.json`. A stopped installed
runtime reports `unsupported-lifecycle-dependencies`. Saved reports cannot enable
the obsolete activation action; the coordinator rejects it before saving a token
or contacting the controller. Existing tokens are preserved.

Journals containing `start-intent` or `started` remain unresolved even when Docker
is stopped or an old receipt says `restored`: the vendor start can leave
`WAGO_DOCKER_IPT` after a failed daemon launch. Recovery and finish retain these
journals with `unresolved-lifecycle-effects`; no vendor stop is inferred. A missing
journal also cannot prove restoration. Only a prepared journal with neither start
marker can be passively reconciled. Modern firmware/service snapshots must match;
base journals never contained those snapshots, so current context is recorded
separately in `reconciliation/`, without inventing historical evidence. Partial
modern snapshots are not treated as legacy. The `accepted` finish helper has no
production caller and provides no guided lifecycle closure.

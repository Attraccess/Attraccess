# WAGO credential rotation

> [!NOTE]
> Only available when the **WAGO** plugin is installed. See [Installing Plugins](plugins/installing-plugins.md).

The authenticated resource-manager operation changes the controller's broker password,
persists an encrypted recovery copy, hands it to the running controller, and waits
up to 30 seconds for the controller to reconnect with the persisted credentials.
Only that reconnect acknowledgement completes `wago.credential_rotation`. The API
returns a rotation revision and state, never the password or recovery token.

Rotation over MQTT requires runtime capability `credential-rotation-v1`. If a claimed controller with a current heartbeat and managed SSH access does not advertise it, for any reason, the rotation goes over SSH instead (see below). Its broker topic
policy must allow the controller to subscribe to
`<namespace>/v1/controllers/<hardwareId>/credentials/rotate` and publish under its
own controller namespace. Initial credential provisioning must include this
subscription. If that optional subscription is denied during an existing runtime
upgrade, ordinary telemetry and command startup continue; the runtime withholds
its rotation capability and retries subscription on reconnect. Upgrade the broker ACL and reconnect before you call the rotation. The rotation request is never retained; the completion acknowledgement
is retained and contains only its registration epoch, revision, correlation token, and `reconnected`
status. Without that SSH path, older runtimes fail admission before the broker password changes.

The runtime persists the new credentials and rotation revision before reconnecting
its existing MQTT client. This keeps output management on the same runtime instance.
It acknowledges only after MQTT authentication succeeds with credentials matching
the saved state. Restart republishes that acknowledgement; lower revisions and
different tokens for an already accepted revision are rejected. Every handoff expires
within 30 seconds and expiry is checked again at queued credential persistence.
Retries get a fresh handoff deadline while preserving the password and token.

Each claimed registration has a UUID `credentialEpoch`, persisted before claim
handoff and echoed in rotation requests and acknowledgements. A fresh enrollment
epoch resets the runtime rotation revision; mismatched epochs cannot rotate it.
The claim sends the epoch to the runtime, which stores it with its credentials.
Controllers claimed before the claim carried the epoch do not advertise
`credential-rotation-v1`. With managed SSH access, their first rotation writes the
epoch and new credentials over SSH, the same way as an MQTT server change: the runtime
restarts once, and its outputs follow their disconnect policies meanwhile. Later
rotations use MQTT. The controller must be online for this first rotation; while it is offline, rotation asks you to try again once it is online. Without managed access, rotation fails with a message that asks you to remove the controller and commission it again; if removal stops because managed access is missing, use **Force delete** (the CC100 may then need a factory reset).
The reconnect during an MQTT rotation also applies the disconnect policies. A runtime older than 0.3.14 ignores them: it switches every output off, `hold` outputs included, whenever it restarts or reconnects.
A same-epoch claim cannot replace already rotated credentials with an old password.
Manual claim owners can additionally use `claim-expiry-v1`: `expiresAt` must be a
canonical future ISO timestamp no more than 60 seconds away.

## Recovery

A timeout, lost response, or interrupted handoff leaves encrypted pending state.
An explicit retry uses that saved password and token; it does not call the broker's
rotation operation again. Broker implementations that disconnect existing clients
immediately on password change may prevent the handoff. They require explicit
controller recovery rather than a claim of successful rotation.

An interruption between the broker mutation and saving its returned credential
leaves a `provisioning` recovery record. The broker outcome is uncertain and automatic
re-rotation is refused. Explicit controller removal can recover this state: validate the original broker, revoke its
credential with the existing removal workflow, and then delete its registration.
The recovery row is deleted by the controller foreign-key cascade. Manual broker
instructions alone never count as completed revocation or rotation. The one exception is
removing a controller: there, the operator's explicit confirmation that they revoked the
credentials on the broker by hand is accepted, and the audit log records it as
`manual_revocation_confirmed` (see [Remove a controller](plugins/wago/cc100-runtime.md#remove-a-controller)).
Rotation, expiry timers and commissioning restarts never accept it.

Operations use the in-process controller queue. Pass its cancellation signal and deadline into the rotation service.
Call `assertRemovalBroker` before removal revokes credentials. Register `WagoCredentialRotationEntity`,
`WagoCredentialRotationService`, and `WagoCredentialRotation1780010610000` in the
plugin. The HTTP owner must authenticate with `resources.update` (Update Resources), derive the
principal from the authenticated request, and require explicit rotation/retry intent.

Completed rows retain the monotonically increasing revision. Downgrade refuses to
erase any rotation history while its controller registration remains. Recovery
credentials use the host's existing encrypted-secret seam; audit events never contain
credentials, broker payloads, or manual instructions.

Software fixture acceptance does not qualify a physical controller, broker deployment,
or supported hardware release.

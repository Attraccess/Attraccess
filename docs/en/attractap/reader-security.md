# Reader Security

<!-- llms-description: Who should secure an Attractap reader with Secure Boot and who should not, what it costs, and how to create the keys and secure a reader step by step. -->

A reader hangs in the open, next to a machine or even outside at a door. Somebody who is alone with it for long enough can open it and install software of their own. **Securing** prevents exactly that: a secured reader only runs software from your own Attraccess server.

**Most workshops don't need this.** It is meant for doors and machines where a break-in would do serious harm, and it has a price: it is permanent, and you have to look after its keys for years.

## Do I need this?

With a **normal** reader they have tampered with, somebody could:

- read your Wi-Fi password and the key the reader signs in with
- start a machine or open a door of this reader in the name of the person who holds up a card
- copy cards that are registered or deleted at this reader

A **secured** reader prevents all of this.

Even a tampered reader can't copy a secure card that is only used to sign in, and it never reaches machines that don't belong to it.

```mermaid
flowchart TD
  accTitle: Should I secure this reader
  harm{Would a break-in at this door or machine do serious harm?} -- No --> normal[Normal reader is enough]
  harm -- Yes --> seen{Can somebody work on the reader unnoticed?}
  seen -- No --> normal
  seen -- Yes --> keys{Will somebody look after the keys for years?}
  keys -- Yes --> secure[Secure the reader]
  keys -- No --> move[Better move the reader to where people see it]
```

| Your situation                                                                               | Our advice                                                                                                                                                            |
| -------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Makerspace, school or club where people know each other and the readers hang in the workshop | **Don't secure.** The effort and the risk are bigger than the gain.                                                                                                   |
| Reader outside or in an empty corridor, at the door to expensive equipment                   | **Consider it.** First see whether the reader can hang somewhere else.                                                                                                |
| Hazardous substances, a server room, or rules that demand protection against tampering       | **Secure.** Also protect the door, the lock and its cables: securing the reader does nothing for them.                                                                |
| You only worry about cards being copied during registration                                  | **Don't secure.** Only allow [registration at a reader you can see](attractap/rfid-cards.md#which-readers-may-enroll-and-reset-cards), for example at the front desk. |

**What it costs you:**

- **There is no way back.** A secured reader stays secured, and it stays with your installation. You can't sell it on or lend it out.
- **You must not lose the keys.** Without them the reader never gets an update again.
- **Repairs get harder.** Installing the firmware over USB no longer works.
- **It can go wrong.** If the power fails at the wrong moment while you secure it, the reader may be broken for good.

**Not every reader can be secured.** Open its settings and the **Pairing** tab: if there is no button **Secure this Attractap**, this version of Attraccess can't secure it.

More about the right amount of protection: [How much security do you need?](best-practices/security.md)

## How it works

```mermaid
flowchart LR
  accTitle: What Secure Boot means
  own[Update from your server, with your seal] --> check{Reader checks the seal}
  foreign[Other software, without your seal] --> check
  check -- Right seal --> run[Reader starts]
  check -- No or wrong seal --> stop[Reader does not start it]
```

The "seal" is a digital signature. Your server makes it with the **signing key**; the reader has the matching lock burned in **forever**. Everything stored on a secured reader is encrypted as well.

> [!WARNING]
> **Securing a reader cannot be undone.** If you later lose all your keys, the reader never gets an update again. Read this page to the end before you begin.

Every [paired](attractap/pairing.md) reader already talks to the server encrypted, secured or not.

## The two keys

| Key              | What it is for                                                       | Where it is                                                  |
| ---------------- | -------------------------------------------------------------------- | ------------------------------------------------------------ |
| **Signing key**  | Seals the updates for your readers                                   | On your server, and in the backup you download               |
| **Recovery key** | The spare. Every secured reader trusts it, too, in case of emergency | **Only with you.** The server deletes its copy after a check |

## Set up

Open **Settings** > **Attractap security**. You need the permission **Manage System Settings**.

![The keys with their status and the buttons for the recovery key](../../_media/app/en/attractap-security-keys.webp)

1. Click **Create keys**.
2. Click **Download recovery key** and choose a passphrase of at least 12 characters.
3. Store the file and the passphrase safely, **not on the server**: for example on a USB stick in a safe.
4. Click **Check recovery key**, choose the file and enter the passphrase. The status becomes **Ready**.
5. Click **Download signing key backup** and store it just as safely.

No reader can be secured before step 4 has worked.

## Back up

Keep all of these. Store the two key files apart from each other. Each file is useless without its passphrase.

- the **recovery key** and its passphrase
- the **signing key backup** and its passphrase
- the **database** and the **storage folder** with the [main secret](settings/security.md#main-secret), always together

> [!WARNING]
> If the database or the main secret is lost, the signing key on the server is lost, too. If you then have neither the signing key backup nor the recovery key, **your secured readers can never be updated again**.

Backups of the database from **before** the recovery check still contain the recovery key, encrypted. Protect them just as well.

## Restore

**Restore** brings back the signing key, from the signing key backup or from the recovery key. It is only available if the server has no usable signing key, or if no reader is secured with the current one.

- **From the signing key backup:** everything is as before.
- **From the recovery key:** it becomes the new signing key, and you get a **new** recovery key. Download and check it as in the setup; only then can you secure more readers.

**Regenerate keys** replaces both keys. Old backups are then worthless. This is only possible as long as no reader is secured with them.

## Secure a reader

The reader keeps its name, pairing and settings.

### Before you start

- The keys are **Ready**, and you have [backed up everything](#back-up).
- The reader is paired and online.
- Its power supply is reliable, and **nobody unplugs it** until it is done.
- No other reader is being secured at the moment.

If something is missing, the button is grey and says what.

### Steps

1. Open the settings of the reader and there the **Pairing** tab.
2. Click **Secure this Attractap** and read the warning.
3. Type the name of the reader and click **Run preflight**. This only checks; nothing changes yet.
4. If all checks are fine, click **Start**.
5. Wait for **Secured**. The page shows every step.

```mermaid
flowchart TD
  accTitle: When you may interrupt the process
  a[Preflight and Transferring] --> b[Keys burned]
  b -- No way back from here --> c[Bootloader written, Encrypting, Migrating]
  c --> d[Secured]
  a -. Cancel is possible .-> stop[Reader stays as it was]
```

### Don't unplug: the two critical windows

> [!WARNING]
> If the reader loses power in one of these moments, it can be **broken for good**. The page and the reader say **Don't unplug**.
>
> 1. **While the bootloader is being written** (the step still says **Keys burned**)
> 2. **While the memory is being encrypted** (**Encrypting** and **Migrating**). The screen may stay dark meanwhile, for a few minutes.

At all other times an interruption does no harm. The process waits and continues when the reader is back.

### If something goes wrong

| You see                    | What to do                                                                                                                                                               |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| You have changed your mind | **Cancel** works until the keys are burned. The reader keeps running as before.                                                                                          |
| **Failed**                 | Read the reason. If **Retry** is there, you can safely try again.                                                                                                        |
| **Interrupted**            | The reader has been away for more than 15 minutes in the second half. Switch it on again; if it connects, the process continues. If not, it probably has to be replaced. |

### After securing

What changes **forever**:

- The reader only accepts updates from **your** installation. They still arrive by themselves.
- It can no longer be flashed or set up over USB.
- It cannot be moved to another Attraccess installation. Removing the pairing does not change that.

If a reader shows **No signing key for this Attractap**, it gets no more updates. [Restore](#restore) the signing key.

You can now allow only secured readers to write cards: [Which readers may enroll and reset cards](attractap/rfid-cards.md#which-readers-may-enroll-and-reset-cards).

## Reader identity and the Secured status

Each time it connects, a secured reader reports its security settings. The server compares them and shows the result in the list of readers and in the **Pairing** tab:

| Shown                     | Meaning                                                                                                    |
| ------------------------- | ---------------------------------------------------------------------------------------------------------- |
| **Secured**               | Everything matches, and the reader has your keys.                                                          |
| **Not secured**           | Something does not match. The **Pairing** tab lists what.                                                  |
| **Lab key (not secured)** | The reader runs software for developers. Anybody can make updates for it. Don't use it in daily operation. |
| Nothing                   | A normal reader without this extra protection.                                                             |

## Setup over Bluetooth

A new reader can be [set up over Bluetooth](attractap/setup.md#set-up-over-bluetooth). This is how it is protected:

- Only a reader that is **not paired** opens this setup by itself, for 10 minutes.
- The connection is encrypted.
- Once a PIN is set, nobody can change anything without it. After **5 wrong PINs** the reader refuses even the right one, until you unplug it briefly or tap **Bluetooth setup** on it again.

A **paired** Touch or BLE Bridge can open Bluetooth too, for [help with the connection](attractap/connection-help.md#help-over-bluetooth), with stricter rules:

- Only somebody at the device can open it, with its button, and only while it is **not connected** to Attraccess. It closes 10 seconds after the connection is back. A paired Lite never opens it.
- Nothing can be read or changed without the PIN. Without a PIN set, it does not open at all. After 5 wrong PINs the button does not help: unplug the device, or wait until it has connected again.
- It can show the cause and change the Wi-Fi and the server address, nothing else. The PIN and the pairing cannot be changed.
- A new address does not make the device trust a new server. It still talks only to the Attraccess it is paired with.

Two limits remain, because Bluetooth does not prove which device answers. Somebody nearby could imitate a reader and see the PIN you type, so check the name in the browser's list, and [set a new PIN](attractap/setup.md) if something looks wrong. And somebody nearby can use up the 5 PIN attempts while the window is open. Then unplug the device briefly and open the window again.

> [!WARNING]
> As long as **no PIN** is set, everybody nearby can set up the reader during these 10 minutes. So set the PIN first. Such a reader can still do nothing until you approve it: only approve a reader whose code or colours you have compared yourself.

## Attacker model and limits

Securing protects against somebody who takes a reader home, opens it and works on it with common tools, for about a week and with about 1,000 euros. They should not be able to run their own software on it, read its keys, or pass it off as secured.

It does **not** protect against:

- attacks on the chip itself with special equipment, for example deliberate faults in its power supply. This includes the manufacturer's advisory AR2026-005.
- a reader that lies. The status comes from the reader itself. If its software was replaced by such an attack, it can report anything.
- stolen keys. The keys in a secured reader cannot be changed or revoked.

Technical details: [Attractap internals](developer/attractap-internals.md).

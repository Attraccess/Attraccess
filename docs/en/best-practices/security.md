# How Much Security Do You Need?

<!-- llms-description: Which protection in Attraccess is worth it for whom, and what each one costs: secured readers, cards, starting from outside, passwords and who sees what. -->

Every protection costs something: money, time or comfort. If it gets in the way too much, people prop the door open, and you have less security than before. So start with one question: **what happens if the wrong person starts this machine or opens this door?**

```mermaid
flowchart TD
  accTitle: Choosing the right amount of protection
  q{What happens if the wrong person gets in?} -- It is annoying --> basic[Basic protection]
  q -- It gets expensive or dangerous --> seen{Do people see the reader and the door?}
  seen -- Yes --> more[Basic protection and copy-proof cards only]
  seen -- No --> full[Also secure the reader, the lock and the cables]
```

You can decide this for every door and machine separately. A 3D printer doesn't need the protection of a chemical store.

## Basic protection for everyone

- The points under [What every workshop should do](best-practices/overview.md#what-every-workshop-should-do)
- Hang readers where people pass by. That stops more tampering than any setting.
- Somebody leaves? [Disable the account](user-management/overview.md#disabling-users) the same day. This also stops their card.
- A reader is missing? [Remove its pairing](attractap/pairing.md#remove-pairing-pair-again), and change your Wi-Fi password if it used Wi-Fi.
- Put readers and smart plugs into a Wi-Fi of their own if your router can do that. Then a stolen reader doesn't reveal the password of your office.

## Secured readers

Securing protects a reader against somebody who opens it and changes its software. For small makerspaces that is **too much**: whoever has the time to do that can also unscrew the lock. It is worth it for critical areas whose readers nobody watches.

The price is high: it can never be undone, and lost keys mean no more updates. Compare both sides first: [Do I need this?](attractap/reader-security.md#do-i-need-this)

## Which cards

| Cards                                                                 | Good                              | Bad                                                         | Our advice                                                         |
| --------------------------------------------------------------------- | --------------------------------- | ----------------------------------------------------------- | ------------------------------------------------------------------ |
| **Copy-proof cards** ([list](attractap/rfid-cards.md#card-types))     | Nobody can copy them in passing   | Cost a little more than simple cards                        | The right choice for everyone                                      |
| **[UID-only cards](attractap/rfid-cards.md#uid-only-cards-insecure)** | Cheap, and people often have some | Anybody can copy them with cheap tools and be somebody else | Only where a copy does no harm. Never for doors to valuable things |

The setting for UID-only cards counts for the whole installation. If one door needs protection, don't allow them at all.

**Where cards are registered:** choose one or two readers that somebody always sees, for example at the front desk, and [allow registration only there](attractap/rfid-cards.md#which-readers-may-enroll-and-reset-cards). The downside: people have to go there once with a new card.

## Starting from outside

Without a limit, people can start a machine from home with their phone. For a 3D printer that is practical, for a saw it is dangerous. The [network restriction](settings/security.md#network-restriction) only allows starting and opening from your own network.

- **Worth it** if a machine must only start while somebody stands next to it.
- **The downside:** phones on mobile data count as outside, even right next to the machine. People need your Wi-Fi or a reader.

## Passwords

- Leave the [password rules](settings/security.md#password-policy) as they are. They demand long passwords and refuse leaked ones.
- Don't force people to change passwords regularly. They then choose weaker ones or write them down.
- [Two-factor sign-in](user-management/two-factor-auth.md) helps more. Require it for admins. For all members it is often too much: somebody always has a new phone and needs help.

## Who sees what

| Setting                                                                           | Open                                          | Restricted                                   |
| --------------------------------------------------------------------------------- | --------------------------------------------- | -------------------------------------------- |
| [Machine list](settings/overview.md#machine-list-visibility)                      | New members see what there is to learn        | Strangers don't learn what is worth stealing |
| [Who uses a machine right now](settings/overview.md#resource-activity-visibility) | People can talk to each other and swap places | Nobody can follow when a colleague works     |

If anyone may register, keep the machine list restricted. In a company, ask the works council or data protection officer about the second setting.

## What no setting can protect

- **A door is only as strong as its lock.** A good reader on a weak door helps little.
- **People hold doors open for each other.** Talk about it; technology won't solve it.
- **Everybody must always be able to get out**, also without power, network or Attraccess. Your electrician or locksmith knows the rules for escape routes.

## See also

- [Security settings](settings/security.md)
- [Running Attraccess Reliably](best-practices/operation.md)

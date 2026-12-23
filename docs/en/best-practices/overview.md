# Best Practices

<!-- llms-description: Our advice for setting up Attraccess well: how to start small, what every workshop should do, and which features are only worth it for some. -->

Attraccess can do a lot, and you don't need all of it. These pages say what we recommend, who it is worth it for, and what it costs you in return.

## Start small

```mermaid
flowchart LR
  accTitle: From one machine to the whole workshop
  one[One machine, a few people] --> weeks[Use it for two weeks]
  weeks --> fix[Change what annoys]
  fix --> all[Add the other machines]
```

1. Choose **one** machine that many people use and that does no great harm, for example a 3D printer.
2. [Create it](resources/creating-resources.md), [introduce](resources/introductions.md) a few people and let them work with it.
3. Ask what bothers them, and change it.
4. Then add the other machines, in [groups](resources/resource-groups.md).
5. Billing, reservations, forms and automation come last, and only where somebody misses them.

Everything you switch on has to be explained to people and looked after. Leave out what nobody asks for.

## What every workshop should do

| Do this                                                                                         | Because                                                                            |
| ----------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Name a [second administrator](user-management/permissions.md#the-administrator-role)            | If the only one is ill or has lost their phone, nobody else can help               |
| [Require two-factor sign-in for admins](settings/security.md#two-factor-requirement)            | An administrator can open every door. A stolen password alone should not be enough |
| [Set up HTTPS](installation/ssl-setup.md)                                                       | Without it, others in the network can read passwords                               |
| [Back up](installation/backup-restore.md) every night, to another place                         | A broken disk otherwise takes all introductions, cards and bills with it           |
| Decide [who may register](settings/security.md#who-may-register)                                | At the start, anyone with an email address can                                     |
| Keep emergency stops and safety circuits [independent](best-practices/machines.md#safety-first) | Attraccess decides who may use a machine. It doesn't make the machine safe         |

## What depends on your workshop

A **critical area** is a room or machine where the wrong person could do serious harm, for example with hazardous substances.

| Feature                                                                 | Small makerspace or club         | University or company              | Critical area   |
| ----------------------------------------------------------------------- | -------------------------------- | ---------------------------------- | --------------- |
| [Card readers](attractap/overview.md)                                   | Handy, the phone works too       | Yes                                | Yes             |
| [Secured readers](attractap/reader-security.md#do-i-need-this)          | No                               | Only where nobody sees them        | Yes             |
| [Cards that can be copied](best-practices/security.md#which-cards)      | Only if you can live with copies | No                                 | No              |
| [Network restriction](best-practices/security.md#starting-from-outside) | Rarely                           | For dangerous machines             | Yes             |
| [Single sign-on](user-management/sso-overview.md)                       | No                               | Yes, if you have a sign-in service | If you have one |
| [Retraining](resources/introductions.md#retraining)                     | Rarely                           | For dangerous machines             | Yes             |
| [Monitoring with Grafana](monitoring/overview.md)                       | No                               | If you have an IT team             | Yes             |

## Read on

- [How Much Security Do You Need?](best-practices/security.md)
- [Setting Up Machines Well](best-practices/machines.md)
- [Running Attraccess Reliably](best-practices/operation.md)

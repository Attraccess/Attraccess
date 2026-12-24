# Overview

<!-- llms-description: What Attraccess can do for a workshop, lab or production site, which parts it consists of, and how licensing and activation work. -->

Attraccess is a source-available platform for machine access control. It makes sure that only people who have been shown how to use a machine can switch it on, and it records every use. You run it on your own server and use it in the browser, on a computer, tablet or phone.

![Resource list with machines and doors and their status](../../_media/app/en/resources-overview.webp)

## What can it do?

| Task                                                                        | What Attraccess does                                                                                                   |
| --------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| [Machines and doors](resources/overview.md)                                 | One page per machine, with picture, instructions, status and price                                                     |
| [Introductions](resources/introductions.md)                                 | Records who was shown how to use a machine. Only those people can start it, others under supervision                   |
| [Card readers](attractap/overview.md)                                       | Start a machine or open a door by holding up a card                                                                    |
| [Maintenance](resources/maintenance.md)                                     | Reminds you of maintenance and blocks the machine meanwhile                                                            |
| [Automation](flows/overview.md)                                             | Switches plugs, locks and controllers when a session starts or ends                                                    |
| [Projects](projects/overview.md)                                            | People work together and book machine time to a project                                                                |
| [Usage records](resources/usage-tracking.md)                                | Who used which machine, when and for how long, also as a [CSV file](resources/csv-export.md)                           |
| [Billing](billing/overview.md)                                              | Prices per minute, per session or by consumption, paid from a balance                                                  |
| [Company sign-in](user-management/sso-overview.md)                          | People sign in with their existing company or university account                                                       |
| [Audit log](settings/audit-log.md) and [monitoring](monitoring/overview.md) | Shows who changed what, and whether everything is running                                                              |
| [Plugins](plugins/overview.md)                                              | Add more, for example [WAGO controllers](plugins/wago/overview.md) or [reservations](plugins/reservations/overview.md) |

## Which parts are there?

```mermaid
flowchart TD
  accTitle: The parts of an Attraccess installation
  browser[Browser on computer or phone] --> server[Attraccess server]
  reader[Card reader, optional] --> server
  server --> db[(Database)]
  server --> devices[Plugs, locks and controllers]
```

The Attraccess server and its PostgreSQL database run as Docker containers on a computer of yours. Card readers are optional: everything also works in the browser. Developers find the details in the [architecture](developer/architecture.md).

## Licensing

Attraccess is **source-available** under the [modified Prosperity Public License 3.0](https://github.com/Attraccess/Attraccess/blob/main/LICENSE.md).

- **Free use** is only for:
  - private individuals, for their own private, non-commercial hobby use
  - small non-profit organizations that can legally prove their non-profit status, use Attraccess non-commercially and keep to the [size limit](#size-limit-for-non-profits)
- **Everyone else** needs a commercial license after a free evaluation of up to **30 days**. That includes internal use in a company, larger non-profits, and also education and research by an organization without that proof.
- **Forks and redistributed modifications** remain subject to the same license terms. Components with separate licenses retain those licenses.
- **Continuity** – if the licensor stops business, stops offering commercial licenses or publishes no release and no security fix for 12 months, holders of a valid commercial license may keep using it and modify and maintain it for their own internal use without a new license. Source-code escrow with a neutral escrow agent can be agreed in the commercial contract.
- **Plugins** fall under this license unless they ship their own. The **WAGO** and **Reservations** plugins have their own commercial license: they always need a paid license module (`wago`, `reservations`), the non-profit key does not unlock them, and there is no free trial period. The continuity right also covers them. See [License missing](plugins/installing-plugins.md#license-missing).

The linked `LICENSE.md` contains the full terms in German and takes precedence over this English summary. For licensing questions and integration support, contact [contact@attraccess.com](mailto:contact@attraccess.com).

### Size limit for non-profits

A non-profit organization may use Attraccess for free with **at most 5 employees and at most €500,000 yearly income**.

- **Two years count:** it needs a paid license only when it was above at least one of the two limits in **each** of its last two completed financial years. A single year above, for example because of a one-off grant, does not matter. A new organization is within the limit until it, or an organization counted together with it, has two completed years. If only the other organization has them, its years count.
- **Employees** are counted as full-time equivalents, on average over the year. Volunteers and members who are not employed do not count.
- **Income** is all income of the financial year, including grants, donations and membership fees. Other currencies are converted to euros at the rate on the last day of the financial year.
- **The whole legal entity counts**, together with organizations it controls, that control it, or that are under common control. For a university lab, the whole university counts. A legally independent support association that is not controlled in this way counts on its own.
- **Growing past the limit:** an organization that already uses Attraccess for free may continue until the end of the financial year after the second of its two consecutive years above. An organization that did not use it for free before it passed the limit only has the 30-day evaluation.

All examples have legal proof of their non-profit status and use Attraccess non-commercially:

| Free? | Example                                                                        |
| ----- | ------------------------------------------------------------------------------ |
| Yes   | Volunteer club without employees, €40,000 income                               |
| Yes   | Association with 2 employees, €150,000 income                                  |
| No    | Association with 8 employees, €600,000 income, for two years                   |
| Yes   | 3 employees, €900,000 in one year because of a grant, otherwise below €500,000 |
| No    | Lab with 2 employees at a university with 3,000 employees                      |
| Yes   | Independent support association of a school, no employees                      |

### Activation

Attraccess needs a license, including for free installations. In the **License** step of the [Setup Wizard](setup/first-time-setup.md#step-3-license) you activate the free community license, enter a license key, or request a license that then [arrives by itself](installation/license-server.md#how-licenses-arrive). Later you add a key or the community license under **Settings → General → License keys**, and request a license from the notice administrators see while there is none.

Several license keys can be combined: the installation gets every module of each valid key and the most generous usage limits (see [License keys](settings/overview.md#license-keys)). For example, a non-profit organization keeps the special key below and adds a commercial key for the Reservations plugin next to it.

If you may use Attraccess for free, copy the following special key exactly after reviewing the license terms:

```text
I AM USING THIS SOFTWARE ONLY FOR NON-PROFIT AND COMPLY TO ALL TERMS OF THE LICENSE.md at https://github.com/Attraccess/Attraccess/blob/main/LICENSE.md
```

For an evaluation or any other use, request a license from [contact@attraccess.com](mailto:contact@attraccess.com).

## Next Steps

- [Best Practices](best-practices/overview.md) – What we recommend, and what you can leave out
- Check [System Requirements](getting-started/requirements.md)
- [Quick Start](getting-started/quick-start.md) – Install and run Attraccess

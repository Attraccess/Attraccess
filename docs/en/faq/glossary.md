# Glossary

<!-- llms-description: Every term you meet in Attraccess and its documentation, explained in one or two plain sentences. -->

All terms in one or two sentences.

## Machines and people

| Term                        | Meaning                                                                                                  |
| --------------------------- | -------------------------------------------------------------------------------------------------------- |
| **Resource**                | A machine, a tool, a workstation or a door in Attraccess                                                 |
| **Resource group**          | Several resources that belong together. An introduction can count for the whole group                    |
| **Session** (usage session) | The time from starting to ending a machine. Attraccess records it                                        |
| **Introduction**            | Somebody has shown you how to use a machine safely. After that you may start it                          |
| **Introducer**              | Gives introductions for a machine, supervises others and may put it into maintenance                     |
| **Maintainer**              | Looks after a machine: may use it, stop it and put it into maintenance, but gives no introductions       |
| **Resource manager**        | An administrator for machines: creates them and changes their settings                                   |
| **Supervision**             | You use a machine while an introducer is with you                                                        |
| **Retraining**              | An introduction that has to be repeated, because it is too old or you have not used the machine for long |
| **Takeover**                | You end the running session of somebody else and start your own. Only some machines allow it             |
| **Maintenance**             | The machine is being serviced or repaired. Nobody can start it meanwhile                                 |
| **Reservation**             | You book a machine for a certain time. Needs the [Reservations plugin](plugins/reservations/overview.md) |
| **Form**                    | Questions a machine asks when a session starts or ends                                                   |
| **Project**                 | Work that belongs together, alone or in a team. You can book sessions to it                              |
| **Balance**                 | Your credit in Attraccess. Paid sessions are deducted from it                                            |
| **Role**                    | A bundle of permissions, for example for administrators                                                  |

## Cards and devices

| Term                      | Meaning                                                                                                         |
| ------------------------- | --------------------------------------------------------------------------------------------------------------- |
| **RFID card**             | A card that a reader recognizes without contact when you hold it close                                          |
| **Reader**, **Attractap** | The device next to a machine or door that reads your card. Attractap is the name of the Attraccess readers      |
| **Device**                | Anything Attraccess can read or switch: a plug, a lock, a meter, a computer. See [Devices](devices/overview.md) |
| **Flow**                  | An automatic sequence, for example "when a session starts, switch the plug on". See [Flows](flows/overview.md)  |
| **Controller (PLC)**      | An industrial computer that controls machines, for example from [WAGO](plugins/wago/overview.md)                |
| **MQTT**                  | A common way for devices to exchange short messages                                                             |

## Signing in

| Term                                | Meaning                                                                                              |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------- |
| **Two-factor authentication (2FA)** | Besides your password you need a code from your phone to sign in                                     |
| **Authenticator app**               | An app on your phone that shows this code, a new one every 30 seconds. The method is called **TOTP** |
| **Recovery code**                   | A code for emergencies that replaces the app once                                                    |
| **Passkey**                         | Signing in with fingerprint, face or password manager instead of a password                          |
| **SSO** (single sign-on)            | You sign in with the account of your company or university                                           |
| **Identity provider**               | The service that manages these accounts, for example Microsoft Entra ID or Keycloak                  |
| **OIDC**, **SAML**                  | The two languages in which Attraccess talks to an identity provider                                  |

## The app and its operation

| Term            | Meaning                                                                                                                       |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| **Dashboard**   | Your personal start page made of tiles                                                                                        |
| **Widget**      | A tile on the dashboard that shows something live, for example your messages                                                  |
| **Push**        | A message that appears on your phone or computer even when Attraccess is closed                                               |
| **PWA**         | A website that you put on your home screen and use like an app. Attraccess is one. See [Mobile Usage](end-user/mobile-pwa.md) |
| **Plugin**      | An extension that adds functions to Attraccess                                                                                |
| **License key** | A text that unlocks functions of Attraccess. See [Licensing](getting-started/overview.md#licensing)                           |
| **Audit log**   | A list of who changed which important setting and when                                                                        |
| **Docker**      | Software that runs ready-made programs in "containers". Attraccess is installed with it                                       |
| **API**         | The way for other programs to talk to Attraccess. **OpenAPI** is the format it is described in                                |
| **MCP**         | A standard with which AI assistants can use Attraccess for you. See [AI clients](developer/mcp.md)                            |

## See also

- [Common Issues](faq/common-issues.md)
- [Overview](getting-started/overview.md)

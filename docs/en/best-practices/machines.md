# Setting Up Machines Well

<!-- llms-description: Our advice for machines and doors: what to switch off and what not, introductions, time limits, forms, maintenance and prices, each with its downside. -->

A machine is created in a minute. Whether people like using it depends on a few decisions. These are the ones that matter most.

## Safety first

> [!WARNING]
> Attraccess, its flows and smart plugs are **not a safety function**. Emergency stops, guards and safety circuits have to work on their own, even if Attraccess or the network fails.

- Fixed machines and three-phase power are a job for an electrician.
- Check how much power your smart plug can take. Many workshop machines need more when they start.
- Make sure that no machine starts by itself when power comes back. If it has no protection against this, have one fitted. During a running session, Attraccess switches the power on again after a power cut. For a machine that must not start then, choose [**Only switch off**](devices/overview.md#after-an-interruption) for its plug or relay.

## What to switch off

Cutting the power is the simplest way to block a machine, but not every machine likes it.

| Machine                                 | Our advice                                                                                                                                                 | Because                                                                   |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| Drill, grinder, table saw               | Switch the power with the session                                                                                                                          | Without a session nobody can use it                                       |
| 3D printer                              | Leave the power on, at least at the end of the session, or [switch it off only after the print](plugins/printers/overview.md#a-printer-on-a-switched-plug) | It has to cool down, and a long print must not break off                  |
| Laser cutter, milling machine with a PC | Lock the [PC](devices/companion.md) and leave the machine on, or have an electrician connect its release input                                             | A sudden loss of power can damage the workpiece, the machine or its files |
| Dust extraction                         | Switch it with the machine and [let it run on for a while](flows/recipes.md#run-the-extraction-two-minutes-longer)                                         | Dust and fumes are still in the air after the last cut                    |
| Hand tools, workbenches                 | Switch nothing, only record the use                                                                                                                        | The effort isn't worth it                                                 |

How to switch: [Simple Mode](flows/simple-mode.md).

## Introductions

- Introduce people to a [group](resources/resource-groups.md) if the machines are alike, for example five 3D printers. That saves you a lot of clicking.
- Keep dangerous machines out of such groups. Whoever may use the drill should not be able to start the lathe by accident.
- Name at least **two** introducers per machine. Otherwise nobody learns anything during a holiday.
- [Retraining](resources/introductions.md#retraining) is worth it for machines people forget how to use safely. First only remind people; block them only if rules demand it.

## Forgotten sessions

People forget to end their session. The machine then looks taken, and somebody pays for it.

| Way                                                                                        | Good for                                      | Downside                                                    |
| ------------------------------------------------------------------------------------------ | --------------------------------------------- | ----------------------------------------------------------- |
| [Allow takeover](resources/creating-resources.md#allow-takeover)                           | Machines where the next person is standing by | Ends the session of somebody who has only gone for a coffee |
| [Max session time](resources/creating-resources.md#max-session-time-and-duration-estimate) | Machines that must not run overnight          | Also ends a job that simply takes longer. Set it generously |
| [End it after a time without activity](flows/recipes.md#end-a-forgotten-session)           | Machines on a plug that measures power        | You have to build a flow and find the right values          |

Start with takeover. It needs no numbers and helps the most.

## Forms

Ask only what somebody will really read. After the third question people tick everything without looking.

- **At the start:** one or two safety points that differ from day to day, such as "Extraction connected?"
- **At the end:** only what you need for the bill, such as the amount of material
- The question whether [the machine is OK](resources/maintenance.md#is-the-machine-ok-when-a-session-ends) is already built in. You don't need a form for it.

## Maintenance

- Begin with one [schedule](resources/maintenance.md#maintenance-schedules) per important machine, taken from its manual.
- A schedule **blocks the machine** when its limit is reached, even on a Saturday evening. So choose the limit a bit lower than the manual says, and look at the progress now and then.
- Make sure somebody can click **Mark as done** when it happens.

## Prices

- Start with **one** price, for example per minute. Everybody understands that.
- Charge [operating minutes](billing/configuration.md#what-makes-up-the-price) or electricity only if the difference is worth the effort: it needs a device that measures and a flow.
- Run a test session and look at the bill before you tell people the price.

## Names and pictures

Name the machine exactly as the sign on it says, and add a photo. People then find it at once, and nobody starts the wrong one.

## See also

- [Creating resources](resources/creating-resources.md)
- [Flow recipes](flows/recipes.md)

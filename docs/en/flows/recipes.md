# Flow Recipes

<!-- llms-description: Ready-made flows to copy, such as switching a machine, running the extraction longer, a message when a door opens, and ending forgotten sessions. -->

Flows that many workshops need. Create a flow in the settings of the machine or door under **Flows**, turn on **Advanced** if you see the simple form, click **Edit**, add the nodes and join them as shown. Then [test it](flows/flow-editor.md#testing-a-flow) at a quiet time.

> [!WARNING]
> These flows are for comfort and order. They are not a safety function.

## Switch a Machine On and Off

For one plug, use [simple mode](flows/simple-mode.md). It builds exactly this:

```mermaid
flowchart LR
  accTitle: The plug goes on at the start of a session and off at the end
  A["Usage started"] --> B["Control device<br/>plug: on"]
  C["Usage stopped"] --> D["Control device<br/>plug: off"]
```

On the first node keep **On failure** on **Fail flow**: if the plug does not answer, the session does not start and nobody pays for a dead machine. On the second one, **Log and continue** lets people end their session even when the plug does not answer.

### For a Machine Several People Use at Once

Otherwise the first one to leave switches off everybody. Check the number of sessions:

```mermaid
flowchart LR
  accTitle: On a shared machine the plug goes on with the first session and off with the last
  A["Usage started"] --> B{"If<br/>sessions before = 0"} -- True --> C["Control device<br/>plug: on"]
  D["Usage stopped"] --> E{"If<br/>sessions after = 0"} -- True --> F["Control device<br/>plug: off"]
```

| Node           | **Value from the data** | Operator        | **Comparison value** |
| -------------- | ----------------------- | --------------- | -------------------- |
| **If** (start) | `activeSessions.before` | **is equal to** | `0`                  |
| **If** (stop)  | `activeSessions.after`  | **is equal to** | `0`                  |

## Run the Extraction Two Minutes Longer

A **Wait** directly after **Usage stopped** would work, but the person would wait two minutes for the session to end. So the stop only leaves a note in a [variable](flows/payloads-variables-templates.md#persistent-flow-variables), and the change of this variable starts the waiting.

```mermaid
flowchart TD
  accTitle: The stop writes a variable, and its change starts a wait of two minutes before the extraction goes off
  A["Usage started"] --> B["Control device<br/>extraction: on"] --> C["Set variables<br/>in_use = true"]
  D["Usage stopped"] --> E["Set variables<br/>in_use = false"]
  F["Variable changed<br/>in_use"] --> G{"If<br/>new value = false"} -- True --> H["Wait<br/>2 minutes"] --> I{"Still not<br/>in use?"} -- True --> J["Control device<br/>extraction: off"]
```

![The finished flow in the editor](../../_media/app/en/flows-recipe-extraction.webp)

| Node                      | Settings                                                                                                    |
| ------------------------- | ----------------------------------------------------------------------------------------------------------- |
| **Set variables**         | Key `in_use`, scope **Resource**, value `true` after the start and `false` after the stop                   |
| **Variable changed**      | Key `in_use`, scope **Resource**                                                                            |
| **If**                    | `change.newValue` **is equal to** `false`                                                                   |
| **Wait**                  | 2 **Minutes**                                                                                               |
| **Get variables**         | Key `in_use`, scope **Resource**, **Name in the data** `in_use_now`. This looks again after the two minutes |
| **If** (still not in use) | `in_use_now` **is equal to** `false`. So the extraction stays on when somebody has started again            |

> [!NOTE]
> If Attraccess restarts during the two minutes, the wait is lost and the extraction stays on until the next session ends.

## Send a Message When a Door Opens

Your chat needs a web address that takes messages (a webhook). Create an [HTTP device](devices/http-devices.md) for it with an action "Send message" that has a text input.

```mermaid
flowchart LR
  accTitle: Unlocking the door sends a message to the chat
  A["Door unlocked"] --> B["Control device<br/>chat: send message"]
```

In **Control device**:

1. Choose the device and the action.
2. For the text choose **Use a value from the flow** and enter `{{user.displayName}} opened {{resource.name}}`.
3. Set **On failure** to **Log and continue**. Otherwise the door reports an error when the chat is down.

As a [global flow](flows/global-flows.md) the same two nodes work for all doors. Replace the trigger to hear about other things: **Maintenance request created**, **Health changed** or [**Device health changed**](flows/device-nodes.md#device-health-changed) for a device that is offline.

## End a Forgotten Session

Somebody went home and the session is still running. The power the machine draws shows whether anybody works.

```mermaid
flowchart LR
  accTitle: Changes in power count as activity, and half an hour without activity ends the session
  A["Device state changed<br/>power of the plug"] --> B["Record activity"]
  C["Inactivity timeout reached<br/>30 minutes"] --> D["End active session"]
```

| Node                           | Settings                                                                                                                                                          |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Device state changed**       | The plug, state "Power", **Any change**, **Minimum change** larger than the noise of the idle machine, such as 20 W                                               |
| **Inactivity timeout reached** | **Minimum inactivity (minutes)**: 30                                                                                                                              |
| **End active session**         | **Which session**: **The triggering session** on a machine for one person, **All sessions** on a shared one. **Notes**: `Ended after 30 minutes without activity` |

> [!NOTE]
> A machine that runs evenly for hours shows no change in power and would count as inactive. Choose a time longer than your longest even job. A session ended this way skips the form people fill in at the end.

To limit how long a session may last at all, you need no flow: that is in the [settings of the resource](resources/creating-resources.md).

## Record When the Machine Really Runs

```mermaid
flowchart LR
  accTitle: Power above a limit records the start of operation, power below a limit records its end
  A["Device state changed<br/>rises above 100 W"] --> B["Record operation started"]
  C["Device state changed<br/>falls below 20 W"] --> D["Record operation stopped"]
```

Choose the limits well apart from the values you read while the machine works and while it idles. Set a **Hysteresis** larger than the fluctuations; see [Limits and hysteresis](flows/device-nodes.md#limits-and-hysteresis).

## See Also

- [Bill the electricity of a session](flows/energy-metering.md#bill-a-session-from-the-counter-of-a-device)
- [Compare a reading with a limit](flows/payloads-variables-templates.md#example-compare-a-reading-with-a-stored-limit)
- [Device Nodes](flows/device-nodes.md): all settings of the device nodes

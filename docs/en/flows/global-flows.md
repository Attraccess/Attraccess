# Global Flows

<!-- llms-description: Global flows react to every machine, door or device at once: how to create one, which events it sees, and why a failing one blocks everybody. -->

A global flow works for **all** resources at once. Use one for a rule that applies everywhere, such as "write to our chat when any machine is out of order", instead of building the same flow on every machine.

![The list of global flows](../../_media/app/en/flows-global-list.webp)

> [!WARNING]
> A global flow runs during starts, stops, takeovers, project changes and door actions of **every** resource. If it fails or is slow, it can block or delay all of them. Set **On failure** to **Log and continue** for messages, and avoid **Wait** after these triggers.

## Create a Global Flow

This example writes to your chat whenever somebody starts a machine. Your chat needs to be an [HTTP device](devices/http-devices.md) with an action that has a text input.

1. Open **Devices** → **Flows** in the menu. You need the permission `resources.update`.
2. Click **New flow**, enter a name and confirm. The [flow editor](flows/flow-editor.md) opens.
3. Click **Edit**.
4. Add **Usage started** and **Control device**, and join them.
5. In **Control device** choose the chat and its action. For the text choose **Use a value from the flow** and enter `{{user.displayName}} uses {{resource.name}}`.
6. Set **On failure** to **Log and continue**.
7. Click **Save**.

The list has the same switch and **⋮** menu as the [flows of a resource](flows/overview.md#flows-of-a-resource).

## Which Resource Is Meant?

The resource that caused the event. It is in the data as `resource.id`, `resource.name` and `resource.type`, and nodes such as **End active session** act on it.

```mermaid
flowchart LR
  accTitle: The resource of the event is passed on, and an If node can limit the flow to one machine
  A["Usage started<br/>on any machine"] --> B{"If<br/>resource.id = 7"} -- True --> C["Only for<br/>this machine"]
```

| Trigger                                                               | Reacts to                       | Resource known?              |
| --------------------------------------------------------------------- | ------------------------------- | ---------------------------- |
| **Usage started**, **stopped**, **taken over**, both project changes  | Every machine                   | Yes                          |
| **Inactivity timeout reached**                                        | Every machine in use            | Yes                          |
| **Door unlocked**, **locked**, **unlatched**                          | Every door                      | Yes                          |
| **Health changed**, all maintenance triggers                          | Every resource                  | Yes                          |
| **Variable changed**, scope **Resource**                              | This variable of every resource | Yes                          |
| **Variable changed**, scope **Flow**                                  | A variable of this flow         | The one whose run changed it |
| **Variable changed**, scope **Global**                                | A global variable               | **No**                       |
| **Device state changed**, **Device event**, **Device health changed** | The device you chose            | **No**                       |
| Triggers of plugins                                                   | What the plugin reports         | **No**                       |

Without a resource, `resource` is missing in the data, and nodes that act on a resource fail. So if a device should end the session of a certain machine, build the flow on that machine.

> [!WARNING]
> **Maintenance request created**: everybody who can sign in can create such a request, and with it start this flow. Only connect what everybody may cause.

## What Is Different from the Flow of a Resource

- **Buttons and meters** are not available: **Button**, **Metering start**, **Metering collection**, **Metering ready** and **Report meter** only work in the flow of a resource. A file with such a node is refused.
- **Variables:** the dialog shows the scopes **Flow** and **Global**. Nodes can still use the **Resource** scope, for the resource of the event.
- **Send to flow** can also look for receivers **By name**: a global flow then continues in the flows of the machine that caused the event. See [Send to flow](flows/node-types.md#send-to-flow).
- **Send health heartbeat** only watches resources that have sent a heartbeat since the last start of Attraccess. While somebody edits the flow it reports nothing; afterwards every resource has its full timeout again, and one that stays silent then becomes unhealthy. If you switch the flow off or change **Name of this check**, the node starts from scratch: it watches a resource again from its next heartbeat.
- **Flow logs** can show all global flows together.

## See Also

- [Recipes](flows/recipes.md): flows to copy
- [Node Types](flows/node-types.md): all nodes
- [Shared machines](flows/payloads-variables-templates.md#active-sessions-on-shared-machines): what to check before you switch something off

# Simple Mode

<!-- llms-description: How simple mode sets up the flow of a machine with a short form (switch devices at start and end, watch their health) and how to change to the canvas. -->

Simple mode sets up the flow of a machine with a short form: which devices go on when somebody starts, and off when they stop. New flows of machines open in it. Doors and [global flows](flows/global-flows.md) always use the [flow editor](flows/flow-editor.md).

![Simple mode: a plug that is switched on at the start of a usage and off at its end](../../_media/app/en/flows-simple-mode.webp)

## Fill In the Form

1. Open the **Settings** of the machine, then **Flows**, and click the flow (or **Create flow**).
2. Click **Edit**. The flow is paused for everybody until you are done.
3. Click **Add device** and choose the device. If it has several parts, choose the part too.
4. Choose an action for **At usage start** and for **At usage end**, or **Do nothing**. At least one of them needs an action. For a plug, on and off are already chosen.
5. Add more devices if you like. The same part of a device can only be in the list once.
6. Click **Save**. From now on the flow runs.

Some actions need more information, such as a brightness. Their fields appear below the action. A problem with a saved device, for example that it was deleted, is shown above the form.

> [!WARNING]
> On a machine that several people can use at once, simple mode switches at **every** start and stop. So the device goes off when the first person leaves, while the others are still working. Use [this recipe](flows/recipes.md#for-a-machine-several-people-use-at-once) instead.

## Watch the Health of the Devices

Tick **Mark the resource unhealthy while a device is unreachable or faulted** to block the machine while one of its devices is offline or broken:

- Nobody can start a new session while the resource is [unhealthy](resources/creating-resources.md#health-notifications).
- The people who look after the machine get a message after the grace period.
- When the device is back, the machine is healthy again by itself.

The reason on the machine names the device, for example _Laser plug is unreachable_.

## Change to the Canvas and Back

The **Advanced** switch at the top opens the same flow on the canvas, where you can add anything else. Click **Edit** first: the switch only works while you edit.

| Change                 | What happens                                                                                                                                    |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| **Simple to advanced** | Nothing is lost. With unsaved changes you choose **Save and switch** or **Discard and switch**                                                  |
| **Advanced to simple** | If the form cannot show everything, a list tells you what would be removed or reset. **Remove and switch** confirms, **Cancel** changes nothing |

Import, export, tests, variables and the [flow logs](flows/flow-editor.md#execution-logs) are only on the canvas.

## What It Builds

```mermaid
flowchart LR
  accTitle: The nodes simple mode builds for one device
  A["Usage started"] --> B["Control device<br/>on"]
  C["Usage stopped"] --> D["Control device<br/>off"]
  E["Device health changed<br/>unreachable or faulted"] --> F["Set health state<br/>unhealthy"]
  G["Device health changed<br/>reachable"] --> H["Set health state<br/>healthy"]
```

The last two rows only exist when you watch the health. A flow that contains anything else opens on the canvas, also after it was changed through an import or the API.

> [!NOTE]
> If the machine stays unhealthy although all devices work after you changed back to simple mode, remove the old entry on the machine with **Mark as healthy**.

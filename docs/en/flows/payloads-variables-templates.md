# Payloads, Variables & Templates

<!-- llms-description: How data moves through a flow: values from the trigger, putting them into texts with templates, calculating, storing variables, and finding mistakes. -->

A flow carries data with it, like a parcel handed from node to node. The trigger packs it: who, which machine, what happened. Every node can look inside, and some add something. This parcel is called the **payload**.

```mermaid
flowchart LR
  accTitle: The trigger passes on the user and the machine, reading a device adds a value, and the last node writes a message from both
  A["<b>Usage stopped</b><br/>user: Ben<br/>resource: Laser"] --> B["<b>Read device state</b><br/>adds device: 1.8 kWh"] --> C["<b>Control device</b><br/>Ben used 1.8 kWh"]
```

The message in the last node is written like this:

```handlebars
{{user.displayName}} used {{device.value}} {{device.unit}}
```

Each `{{ }}` is a gap that the flow fills with a value. A text with such gaps is called a **template**.

## Put a Value into a Text

You do not have to type the gaps:

1. Open the node and click **{ } Insert value** at the field.
2. Choose a value of the arriving data, the resource or a variable. Or drag it from the **Input** column into the field.

The list knows the real data after a [test](flows/flow-editor.md#testing-a-flow) or after **Load input data**.

![A node dialog: the data that arrived on the left, a text with values from it in the middle, the result on the right](../../_media/app/en/flows-node-data.webp)

Settings that are not a text, such as a number, have a switch between a fixed value and **Use a value from the flow**.

## Examples to Copy

| You want                      | Write                                                             |
| ----------------------------- | ----------------------------------------------------------------- |
| Who and where                 | `{{user.displayName}} uses {{resource.name}}`                     |
| A value with its unit         | `{{device.deviceName}}: {{device.value}} {{device.unit}}`         |
| Wh as kWh                     | `{{divide device.value 1000}}`                                    |
| °C as °F                      | `{{add (divide (multiply device.value 9) 5) 32}}`                 |
| Different text for on and off | `{{#if device.value}}running{{else}}stopped{{/if}}`               |
| A stored limit                | `{{variables.resource.power_limit}}`                              |
| An answer from a form         | `{{formSubmissions.[12].answers.[34].value}}`                     |
| Who takes over                | `{{newUser.displayName}} takes over from {{oldUser.displayName}}` |

## What Is in the Data

Nearly every trigger adds the resource: `resource.id`, `resource.name`, `resource.type` and `resource.metadata` (your own details). In a [global flow](flows/global-flows.md#which-resource-is-meant) it can be missing.

| Trigger                                                | Values you can use                                                                                          |
| ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| **Usage started**, **Usage stopped**                   | `user`, `id`, `startTime`, `endTime`, `startNotes`, `endNotes`, `formSubmissions`, `activeSessions`         |
| **Usage taken over**                                   | The same without `endTime`, plus `newUser`, `oldUser`, `takeOverTime`                                       |
| **Door unlocked**, **Door locked**, **Door unlatched** | `user`, `event.timestamp`, `usage.start`, `usage.end`                                                       |
| **Device state changed** and the other device nodes    | `device.deviceName`, `device.value`, `device.unit` and [more](flows/device-nodes.md#what-the-nodes-pass-on) |
| **Variable changed**                                   | `change.key`, `change.newValue`, `change.previousValue`                                                     |
| **Health changed**                                     | `health.status`, `health.previousStatus`, `health.reason`                                                   |

[Node Types](flows/node-types.md) lists the data of every trigger.

- **A person** (`user`, `newUser`, `oldUser` …) has `id`, `username`, `firstName`, `lastName` and `displayName`. Use `displayName` in messages.
- **No e-mail addresses and no billing data** are in a flow, because flows can pass their data on to other services.
- **Answers of forms** are found by the numbers of the form and the field. Look them up in a test.
- **After a [project split](resources/usage-tracking.md#changing-the-project-of-a-running-session)** **Usage stopped** only describes the last part. `sessionStartTime` is the start of the whole session; it is empty if there was no split.

### What Nodes Do with It

| Node                                  | Passes on                                                                           |
| ------------------------------------- | ----------------------------------------------------------------------------------- |
| Most nodes                            | What came in                                                                        |
| [Device nodes](flows/device-nodes.md) | What came in, plus their result under the **Name of the result**, normally `device` |
| **Set payload**, **Get variables**    | What came in, plus the values you entered                                           |

If one output has several lines, the branches run at the same time. They do not come together again: a node that two branches lead to runs twice.

## Paths and Templates

Two settings look similar but want different things:

| The setting wants                  | Write                               | For example in                                                                    |
| ---------------------------------- | ----------------------------------- | --------------------------------------------------------------------------------- |
| a **path**: where a value is       | `device.value`, **without** `{{ }}` | **If**, the key in **Set payload**, the **Name in the data** in **Get variables** |
| a **template**: a text with values | `Temperature: {{device.value}} °C`  | Texts and values of **Control device**, **Set variables**, notes                  |

- Dots lead into the data: `resource.name` is the name of the resource.
- Names with a dot or a space need brackets: `{{device.data.payload.[outdoor temp]}}`.
- A value that does not exist gives an empty text.
- `{{device.value > 40}}` does not work. Use an **If** node to compare.

Templates use [Handlebars](https://handlebarsjs.com/guide/expressions.html), whose [built-in helpers](https://handlebarsjs.com/guide/builtin-helpers.html), such as `if`, work too.

## Active Sessions on Shared Machines

On a machine that several people can use at once ([Max parallel sessions](resources/creating-resources.md#max-parallel-sessions) above 1), every start and stop runs the flow. The data says how many sessions there are:

| Path                    | Meaning                            |
| ----------------------- | ---------------------------------- |
| `activeSessions.before` | Sessions before this start or stop |
| `activeSessions.after`  | Sessions after it                  |
| `activeSessions.limit`  | How many are allowed               |

```mermaid
flowchart LR
  accTitle: Two people use the machine, power goes on with the first and off with the last
  A["Anna starts<br/>before = 0<br/><b>power on</b>"] --> B["Ben starts<br/>before = 1"] --> C["Anna stops<br/>after = 1"] --> D["Ben stops<br/>after = 0<br/><b>power off</b>"]
```

So check with **If** whether `activeSessions.before` is `0` before you switch on, and whether `activeSessions.after` is `0` before you switch off: [ready-made flow](flows/recipes.md#for-a-machine-several-people-use-at-once). The settings of the machine list flows that do not check this.

A machine handles one start or stop at a time, and waits for its flows. Whoever has to wait longer than 30 seconds gets the message **Machine is busy** and can try again. So keep these flows short, without **Wait**.

If the server restarts in the middle of a start or stop, it is cancelled and the browser shows **Start or stop interrupted**. The flow may already have switched something, so look at the machine before you try again.

## Persistent Flow Variables

The data of a run is gone when the flow has ended. A **variable** stays: use it to remember a limit, a reading or a state.

![The dialog with the variables of a flow](../../_media/app/en/flows-variables.webp)

Click **Variables** in the toolbar to see, add, change or delete them. In a flow use **Set variables** and **Get variables**, or read them directly in a template.

| **Scope**    | Who can use it                        | In a template                        |
| ------------ | ------------------------------------- | ------------------------------------ |
| **Flow**     | Only this flow. Deleted with the flow | `{{variables.flow.message}}`         |
| **Resource** | All flows of this resource            | `{{variables.resource.power_limit}}` |
| **Global**   | All flows                             | `{{variables.global.workshop_open}}` |

The same name in two scopes is two different variables.

- **Set variables** recognises the kind of a value: `42` becomes a number, `true` a yes/no value, `{"limit":40}` an object, everything else a text. Write `"42"` to store a text, and `{{json device.value}}` to keep the kind of a value.
- **If** cannot read variables. Copy one into the data first with **Get variables**.
- To react when a variable changes, use the trigger [**Variable changed**](flows/node-types.md#variable-changed).
- Two runs at the same time can overwrite each other. Do not count with variables; use a [meter](flows/energy-metering.md).

## Example: Compare a Reading with a Stored Limit

A machine must not draw more than 1500 W. The limit is a variable, so you can change it without touching the flow.

```mermaid
flowchart LR
  accTitle: A power change starts the flow, the stored limit is fetched, compared, and a message is sent when it is exceeded
  A["Device state changed<br/>power"] --> B["Get variables<br/>power_limit → limit"] --> C{"If<br/>power > limit"} -- True --> D["Control device<br/>send message"]
```

1. Click **Variables** and add `power_limit`: scope **Resource**, type **Number**, value `1500`.
2. **Device state changed**: the plug, its power, **Any change** with a **Minimum change** of 20 W.
3. **Get variables**: key `power_limit`, scope **Resource**, **Name in the data** `limit`.
4. **If**: `device.value` is greater than `limit`. Turn on **Read the comparison value from the data**.
5. Connect **True** to **Control device** with your chat and the text `{{resource.name}} draws {{device.value}} W, allowed are {{limit}} W`.

If the limit never changes, one node is enough: **Device state changed** with **Rises above limit**.

## Finding Mistakes

1. [Test the flow](flows/flow-editor.md#testing-a-flow) and look which node is the last one with ✓.
2. Open the next node and compare the **Input** column with your settings.

| What you see                     | Usual cause                                                                             |
| -------------------------------- | --------------------------------------------------------------------------------------- |
| Nothing runs                     | The flow is switched off or somebody is editing it. Or the trigger is missing a setting |
| A gap in the text stays empty    | The path is wrong. Insert it with **{ } Insert value**                                  |
| **If** always goes to **False**  | `{{ }}` around the path, or a text where a number is expected                           |
| `&amp;` or `&quot;` in a message | Write three brackets: `{{{resource.name}}}`                                             |
| Error with `add`, `divide` …     | One of the values is empty or not a number                                              |

[Flow logs](flows/flow-editor.md#execution-logs) shows every step with its data.

## Reference: Calculating

| Write              | Result |
| ------------------ | ------ |
| `{{add 2 3}}`      | `5`    |
| `{{subtract 2 3}}` | `-1`   |
| `{{multiply 2 3}}` | `6`    |
| `{{divide 3 2}}`   | `1.5`  |

Each takes two values: numbers or paths, with a decimal point. Put a calculation in brackets inside another: `{{add (multiply device.value 2) 5}}`. An empty value, a text or a division by zero is an error, and the flow stops there. Results can have tiny rounding errors.

Three more helpers:

- **Exact scaling:** `{{scaleDecimal device.value "1/1000" precision=2}}` multiplies without rounding errors and rounds to 2 places (0 to 18, normally 9). `min=0` refuses negative numbers.
- **Look up in a list:** `{{mapValue device.value '{"box":"12","bag":"3"}'}}` turns `box` into `12`. With `foldCase=true` it also finds the lowercase form. A value that is not in the list is an error.
- **Template in a template:** `{{render "…"}}` fills a template so that another helper can use the result.

## Reference: JSON and Special Characters

Web services often expect JSON. The helper `json` writes a value with the right quotes and characters, so **do not add quotes** around it:

```handlebars
{ "machine": {{json resource.name}}, "value": {{json device.value}} }
```

- A value that does not exist becomes `null`, so the JSON stays valid.
- Leave a space between `}}` and a closing `}`, as above.
- `{{value}}` replaces characters such as `&` and `"` for web pages. `{{{value}}}` writes them unchanged.
- **Set payload** always writes texts: `{{device.value}}` becomes `"42"`. Use **Set variables** and **Get variables** if you need a real number.
- The content of an MQTT message is in `device.data.payload`. JSON is taken apart, so `{{device.data.payload.temperature}}` works; anything else is a text.

/**
 * Contract for backend plugins to register custom flow node types.
 *
 * Usage:
 *   export default {
 *     register(context) { ... },
 *     flowNodes: [demoOnNode, demoOffNode],
 *   } satisfies PluginBackendModule;
 */

/**
 * Minimal execution context passed to a plugin node's execute() function.
 * Mirrors the subset of NodeExecutionContext that is useful to plugins;
 * the host satisfies this interface structurally.
 */
export interface PluginNodeExecutionContext {
  /**
   * Compile a Handlebars template string against the current payload data.
   * Supports the same template variables as built-in node types
   * ({{resource.id}}, {{payload.*}}, etc.).
   */
  compileTemplate(template: string, data: object): string;

  /**
   * The resource the run acts on: the node's own resource in a resource flow, the triggering resource in a global
   * flow. `null` (or undefined) when the run was not started by a resource event.
   */
  readonly resourceId?: number | null;

  /**
   * The id of the current flow run. It stays the same for every node of one run and differs between runs, so a node
   * that triggers an external effect can derive an idempotency key from it plus its node id
   * (e.g. `${ctx.flowRunId}:${node.id}`) and avoid repeating the effect when a run is retried. Undefined on hosts
   * that predate it.
   */
  readonly flowRunId?: string;
}

/**
 * The kinds of flow a node can be used in: a flow bound to one resource, or a global flow that reacts to
 * events of every resource.
 */
export type PluginFlowScope = 'resource' | 'global';

/** Context passed to `resolveConfigSchema` while the editor or the canvas asks for a node's schema. */
export interface PluginFlowNodeSchemaContext {
  /** The kind of flow that contains the node. */
  flowScope: PluginFlowScope;
  /** The resource of a resource flow; `null` in a global flow. */
  resourceId: number | null;
  /**
   * The flow that contains the node, for resource flows and global flows alike; use `flowScope` to tell them apart.
   * Hosts before ATT-1204 pass `null` for resource flows.
   */
  flowId: number | null;
  purpose?: 'editor' | 'preview';
}

export type PluginFlowFailureKind =
  'transport-dispatch' | 'acknowledgement-timeout' | 'controller-rejection' | 'node-failure';

export type PluginFlowFailureBehavior = 'fail-flow' | 'failure-output' | 'log-and-continue';

export interface PluginFlowNodeValidationError {
  field: string;
  message: string;
  /** @deprecated Ignored: the host sends only `field` and `message` to the editor, never node values. */
  value?: unknown;
}

/** Plain-text canvas summary with optional BCP 47 locale overrides. */
export interface PluginFlowNodePreviewRow {
  label: string;
  value: string;
  /** Exact locale, then base language, then the default label/value are used. */
  translations?: Record<string, { label: string; value: string }>;
}

/** Title and help text of a configuration field in one UI language. */
export interface PluginFlowNodeConfigPropertyTranslation {
  title?: string;
  description?: string;
}

/**
 * The editor keys of one configuration field (one entry of `configSchema.properties`). Every other JSON Schema
 * keyword (`type`, `enum`, `oneOf`, `default`, `minimum`, ...) and the hints listed on
 * {@link PluginFlowNodeDefinitionBase.configSchema} may be added as well.
 *
 * The node settings form shows each field as its label (`title`), then its help text (`description`), then the
 * input.
 *
 * @example
 * properties: {
 *   message: {
 *     type: 'string',
 *     title: 'Message',
 *     description: 'Shown on the display while the machine is in use.',
 *     allowsTemplate: true,
 *     translations: { de: { title: 'Nachricht', description: 'Wird angezeigt, solange die Maschine läuft.' } },
 *   },
 *   retries: { type: 'integer', title: 'Retries', default: 3, advanced: true },
 *   level: { type: 'number', title: 'Level', overrideWithInput: 'level' },
 * }
 */
export interface PluginFlowNodeConfigProperty {
  /** The field's label. */
  title?: string;

  /**
   * Help text shown under the label: one or two plain sentences saying what the field does, for someone who does
   * not know JSON or templates. `translations.de.description` gives the German text.
   */
  description?: string;

  /**
   * Puts the field into the collapsed "Advanced" section of the settings form. Use it for rarely needed or technical
   * settings that have a sensible `default`. The section opens by itself when one of its fields differs from its
   * default, so a changed value is never hidden.
   */
  advanced?: boolean;

  /**
   * The value may contain template expressions such as `{{resource.name}}`. The editor then offers an
   * "Insert value" picker (data reaching the node, `resource.*`, flow, resource and global variables) and accepts
   * values dragged from the node's input; a non-text field gets a switch between a fixed value and a template.
   * The host does not render the value for plugin nodes: set the flag only when `execute` fills it in with
   * {@link PluginNodeExecutionContext.compileTemplate}.
   */
  allowsTemplate?: boolean;

  /**
   * Dot path into the data reaching the node (e.g. `'health.status'`). When that value is present when the node
   * runs, it is used instead of this setting; the settings form lists such fields in a "Values from incoming data"
   * box. `execute` must implement the override itself: the host only shows it.
   */
  overrideWithInput?: string;

  /** Title and help text per UI language (exact locale, then base language); `title`/`description` are the fallback. */
  translations?: Record<string, PluginFlowNodeConfigPropertyTranslation>;

  /** Any other JSON Schema keyword or editor hint. */
  [keyword: string]: unknown;
}

/**
 * A node's configuration schema: a JSON Schema object whose `properties` the editor renders as the settings form,
 * plus the host extensions `preview` and `dynamic`. A `Record<string, unknown>` still fits, so existing plugins
 * compile unchanged.
 */
export interface PluginFlowNodeConfigSchema {
  type?: 'object';
  properties?: Record<string, PluginFlowNodeConfigProperty>;
  required?: string[];
  /** Canvas summary, at most four plain-text rows. */
  preview?: PluginFlowNodePreviewRow[];
  /** The schema is built by `resolveConfigSchema` from the values selected so far. */
  dynamic?: boolean;
  [keyword: string]: unknown;
}

/** Request-scoped storage shared while validating all nodes in a flow. */
export type PluginFlowNodeValidationContext = Map<string, unknown>;

/**
 * Describes a single custom flow node contributed by a plugin.
 *
 * Node type naming convention: use "plugin.<pluginName>.<nodeName>" to
 * guarantee no collision with core node types, e.g. "plugin.demo.send-on".
 */
interface PluginFlowNodeDefinitionBase {
  /**
   * Unique type string. Must be stable across plugin versions — it is stored
   * in the database alongside saved flows. Convention: "plugin.<name>.<node>".
   */
  readonly type: string;

  /**
   * Human-readable display name. Used in the frontend node catalog and on the
   * canvas as a fallback when no i18n translation key is found for this type.
   */
  readonly label: string;

  /**
   * What the node does, in one or two plain sentences, shown in the node catalog and in the editor.
   * Write for someone who has never seen a flow: no field paths, `{{...}}` expressions, JSON or the word
   * "payload". Details of single settings belong in their `description`.
   */
  readonly description?: string;

  /**
   * JSON Schema object describing the node's configuration fields.
   * The host uses this to render the config form in the frontend editor.
   *
   * Each entry of `properties` is a {@link PluginFlowNodeConfigProperty}: `title` is the label, `description` the
   * help text under it (`translations.de.description` in German), `advanced: true` moves the field into the
   * collapsed "Advanced" section, `allowsTemplate: true` lets it take template expressions with an "Insert value"
   * picker, and `overrideWithInput: '<path>'` marks it as replaced by that value of the incoming data. The host
   * passes the schema to the editor unchanged.
   *
   * Supports the same meta extensions as built-in schemas:
   *   { selectFromEntity: 'mqttServer', entityProperty: 'id' }
   *   { stringVariant: 'multiline' }
   *
   * (`helpText` is not read from plugin schemas: core nodes take their help texts from the app's translations;
   * plugins use `description`.)
   *
   * Opt-in editor hints any plugin can add to a property. Without them a property renders as before
   * (text field, number field, dropdown for `enum`/`oneOf`, switch, ...):
   *   - `controlKind: 'slider'` (`number` | `integer`): a slider from `minimum` to `maximum` with step
   *     `multipleOf` (default 1); the value is shown with `unit`.
   *   - `controlKind: 'position'` (`number`): a 0–100 % slider (`minimum`/`maximum` default 0/100), e.g. the
   *     lift or tilt position of blinds.
   *   - `controlKind: 'colorTemperature'` (`number` | `integer`): a colour temperature slider; the value and
   *     `minimum`/`maximum` are in kelvin (default 2000–6500).
   *   - `controlKind: 'color'` (`string`): a colour picker storing a hex colour `#rrggbb`.
   *   - `controlKind: 'modeSelect'` (`string` | `integer` | `number` with `oneOf: [{ const, title }]`): a segmented
   *     choice (radio group) instead of a dropdown, for a handful of modes.
   *   - `controlKind: 'duration'` (`integer` | `number`): the value is in seconds; the editor offers a number plus a
   *     seconds/minutes/hours unit and converts to seconds. `minimum`/`maximum` are in seconds.
   *   - `controlKind: 'notice'` (`string` with `readOnly: true`): not an input but a notice box showing the
   *     property's `title` and `description`. It never contributes a value and never blocks saving.
   *     `noticeStatus: 'info' | 'warning'` picks its colour (default `'info'`).
   *   - `unit: string`: a display unit such as `'%'`, `'K'` or `'lx'`, shown next to the value or description.
   *   - `translations: { de: { title?: string; description?: string } }` on any property, and
   *     `translations: { de: { title?: string } }` on `oneOf` entries: used instead of `title`/`description`
   *     when the editor runs in that UI language (exact locale, then base language); `title`/`description`
   *     stay the fallback.
   *
   * Canvas summaries use a top-level `preview: PluginFlowNodePreviewRow[]`
   * (at most four plain-text rows). Include only the essential, non-secret fields.
   * Optional `translations: { de: { label: 'Gerät', value: 'Nicht ausgewählt' } }`
   * localizes each row; the host selects its current UI locale without another request.
   * Default label/value strings remain required as the fallback for unsupported locales.
   * Dynamic nodes opt in with `configSchema: { dynamic: true, properties: {}, preview: [] }`
   * and return the summary from resolveConfigSchema for the selected configuration.
   */
  readonly configSchema?: PluginFlowNodeConfigSchema;

  /**
   * Builds a configuration schema from the values selected so far. The returned
   * schema must set `dynamic: true`; fields that should trigger a refresh set
   * `refreshesSchema: true`.
   * Canvas requests set `context.purpose` to `preview`: return only the preview
   * extension and skip editor-only lookups/validation. The host refreshes visible
   * dynamic summaries every minute so asynchronously applied changes are reflected.
   */
  resolveConfigSchema?(
    currentConfig: Record<string, unknown>,
    context: PluginFlowNodeSchemaContext,
  ): Promise<PluginFlowNodeConfigSchema>;

  /** Handle IDs accepted as inputs (e.g. ['input']). Empty for trigger nodes. */
  readonly inputs: readonly string[];

  /** Handle IDs produced as outputs (e.g. ['output']). Empty for terminal nodes. */
  readonly outputs: readonly string[];

  /**
   * Whether the node is available for all resource types.
   * Defaults to true. Set false to hide it from the catalog for all resources.
   */
  readonly supportedByAllResources?: boolean;

  /**
   * The flow scopes this node can be used in. Defaults to `['resource']`, so a node only appears in global
   * flows once it opts in with `['resource', 'global']` (or `['global']`).
   *
   * In a global flow there is no fixed resource: the `resolveConfigSchema` context
   * (`{ flowScope, resourceId, flowId, purpose? }`) has `resourceId: null`, and a run has a triggering
   * resource only when a resource event started it. Opt in only when the node copes with that.
   * `supportedByAllResources` filters resource flows only.
   */
  readonly flowScopes?: readonly PluginFlowScope[];

  /**
   * Set to true for nodes that terminate a flow branch (no further chaining
   * expected). Controls the direction indicator in the catalog UI.
   */
  readonly isOutput?: boolean;

  /** Validates persisted configuration independently of the editor schema. */
  validateConfig?(
    config: Record<string, unknown>,
    context: PluginFlowNodeValidationContext,
  ): Promise<PluginFlowNodeValidationError[]>;

  /** Enables the host's shared external-effect failure policy for this node. */
  getFailureBehavior?(config: Record<string, unknown>): PluginFlowFailureBehavior | undefined;

  /** Classifies an execution failure for flow logs and failure outputs. */
  getFailureKind?(error: unknown): PluginFlowFailureKind;
}

/** A plugin node that starts a flow when the plugin calls context.flows.trigger(). */
export interface PluginFlowTriggerNodeDefinition extends PluginFlowNodeDefinitionBase {
  /** Marks this node as a flow trigger rather than an executable node. */
  readonly isInput: true;

  /** Trigger nodes do not consume a preceding node's output. */
  readonly inputs: readonly [];

  /** Trigger nodes always continue from the standard output handle. */
  readonly outputs: readonly ['output'];

  /** Trigger nodes are passthrough nodes, so the host never calls execute(). */
  readonly execute?: never;
}

/** A plugin node executed after a flow has already started. */
export interface PluginFlowExecutionNodeDefinition extends PluginFlowNodeDefinitionBase {
  readonly isInput?: false;

  /**
   * Execute the node. Called by the host flow engine when this node is reached
   * during flow execution.
   *
   * @param node  The persisted node record (id, type, data as saved config).
   * @param input The payload object forwarded from the previous node.
   * @param ctx   Host utilities available during execution.
   * @returns The output payload and, for multi-output nodes, the chosen handle.
   */
  execute(
    node: { id: string; type: string; data: Record<string, unknown> },
    input: object,
    ctx: PluginNodeExecutionContext,
  ): Promise<{ payload: object; outputHandle?: string }>;
}

export type PluginFlowNodeDefinition = PluginFlowTriggerNodeDefinition | PluginFlowExecutionNodeDefinition;

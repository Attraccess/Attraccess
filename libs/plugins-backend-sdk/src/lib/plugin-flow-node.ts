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

  /** Optional description shown in the catalog node preview. */
  readonly description?: string;

  /**
   * JSON Schema object describing the node's configuration fields.
   * The host uses this to render the config form in the frontend editor.
   *
   * Supports the same meta extensions as built-in schemas:
   *   { selectFromEntity: 'mqttServer', entityProperty: 'id' }
   *   { stringVariant: 'multiline' }
   *   { helpText: '...' }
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
  readonly configSchema?: Record<string, unknown>;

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
  ): Promise<Record<string, unknown>>;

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

import { ReactNode } from 'react';

// Generic, host-agnostic extension-point mechanism.
//
// The host renders named "slots" at well-known points in its UI and hands each
// slot a context object describing where it is being mounted. Plugins return
// contributions for the slots they care about via
// `AttraccessFrontendPlugin.getSlotContributions()`, and the host renders each
// contribution's `render(context)` inside an error boundary.
//
// The host owns both the concrete slot ids and the shape of the context it
// passes per slot — this contract stays deliberately agnostic about both, so no
// domain knowledge (broker, transport, or anything else) leaks into the SDK. A slot
// id is just a documented string the host exposes, exactly like a route `path`.

// Identifies a host extension point. The host defines the concrete ids it
// exposes and documents the context shape for each.
export type PluginSlotId = string;

// Opaque, host-supplied context passed to a contribution at render time. The
// host documents the keys it provides per slot; plugins narrow as needed.
export type PluginSlotContext = Record<string, unknown>;

// Resource detail overview body. Use this for resource-level status or controls.
export const RESOURCE_OVERVIEW_SLOT = 'resource.overview';

// Active resource usage panel, directly after the host flow controls.
export const RESOURCE_ACTIVE_SESSION_SLOT = 'resource.active-session';

// Compact resource list-row status area.
export const RESOURCE_LIST_ROW_SLOT = 'resource.list.row';

// Resource settings page, for users who may manage the resource. Context: ResourceSlotContext.
// Each contribution becomes a group of the page's settings directory: its optional `settingsItems` as entries, or
// without them one entry titled `title` that shows `render()` (see `ResourceSettingsContribution`).
export const RESOURCE_SETTINGS_SLOT = 'resource.settings';

// User account page, for the signed-in user's own account. Context: UserSlotContext.
// The host wraps each contribution in a titled section.
export const USER_ACCOUNT_SLOT = 'user.account';

// System settings index, only for users with the `system.settings.manage` permission. Context: AdminSettingsSlotContext.
// The host wraps each contribution in a titled section.
export const ADMIN_SETTINGS_SLOT = 'admin.settings';

// Context supplied to RESOURCE_OVERVIEW_SLOT, RESOURCE_LIST_ROW_SLOT and RESOURCE_SETTINGS_SLOT.
export interface ResourceSlotContext extends PluginSlotContext {
  resourceId: number;
}

// Context supplied to USER_ACCOUNT_SLOT.
export interface UserSlotContext extends PluginSlotContext {
  userId: number;
}

// Context supplied to ADMIN_SETTINGS_SLOT (no host data).
export type AdminSettingsSlotContext = PluginSlotContext;

// Context supplied to RESOURCE_ACTIVE_SESSION_SLOT.
export interface ResourceActiveSessionSlotContext extends ResourceSlotContext {
  usageId: number;
}

// Where a resource overview section sits on the resource page.
export type ResourceOverviewZone = 'action' | 'controls' | 'schedule' | 'reference' | 'manage';

// Who sees a resource overview section. `managers` means the viewer has `resources.update`. A `manage` zone section
// is always for `managers`, whatever its `audience`.
export type ResourceOverviewAudience = 'everyone' | 'managers';

// The one-glance content of a section's summary card.
export interface ResourceSectionSummary {
  value: string;
  hint?: string;
  // Number of open items, shown as a badge.
  count?: number;
  // Colours the badge, or the value when there is no count.
  tone?: 'danger' | 'warning';
}

// One entry of the manager region's "Needs attention" list.
export interface ResourceAttentionItem {
  // Unique within the contribution.
  id: string;
  severity: 'danger' | 'warning' | 'accent';
  title: string;
  detail?: string;
  // The button that fixes the problem. `href` is an in-app path.
  action?: { label: string; href: string };
}

// The section's main link, shown in the card header and the drawer footer. `href` is an in-app path.
export interface ResourceSectionLink {
  label: string;
  href: string;
}

// An entry of the facts line below the resource name.
export interface ResourceHeaderFact {
  label: string;
  value: string;
  icon?: ReactNode;
}

// What `useSection` reports about a section.
export interface ResourceSectionState {
  // Nothing to show: the host hides the section.
  isEmpty?: boolean;
  isLoading?: boolean;
  summary?: ResourceSectionSummary;
  attention?: ResourceAttentionItem[];
  link?: ResourceSectionLink;
  fact?: ResourceHeaderFact;
}

// A contribution to RESOURCE_OVERVIEW_SLOT. All members beyond the base contribution are optional: a
// contribution with neither `zone` nor `useSection` is rendered unwrapped, without card or drawer, full width in the
// reference area, and is always mounted while the page is shown (use it for watchers that open dialogs on their own).
// Otherwise `render()` is the body of the section's card or drawer, mounted only while it is shown.
export interface ResourceOverviewContribution<
  Context extends ResourceSlotContext = ResourceSlotContext,
> extends PluginSlotContribution<Context> {
  // Defaults to `reference`. Bodies of `action` sections render inside the action card, without a summary card.
  // `controls` is for operating the machine itself: a card of its own directly below the action card, open on every
  // screen size. The host draws only the frame, so the body brings its own heading.
  // `manage` implies the `managers` audience: viewers without `resources.update` never see the section, and its
  // `useSection` hook does not run for them.
  zone?: ResourceOverviewZone;
  // Defaults to `everyone`. Ignored for the `manage` zone, which is always `managers`.
  audience?: ResourceOverviewAudience;
  // Icon of the summary card and drawer. `title` (see the base contribution) names the section.
  icon?: ReactNode;
  // A React hook. The host calls it inside one component per contribution, so the rules of hooks apply.
  // It runs whenever the resource page is shown, also while the body is closed.
  useSection?(context: Context): ResourceSectionState;
}

// A single contribution into a host slot. `Context` lets a plugin type its
// `render` against the exact shape the host documents for that slot (e.g. the
// MQTT slots' `{ mqttServerId: number }`), so no runtime casting is needed. It
// defaults to the opaque `PluginSlotContext`, and a contribution typed to a
// narrower context is still assignable to `PluginSlotContribution[]` (the
// return type of `getSlotContributions`), so a plugin can mix differently-typed
// contributions in one array while keeping each `render` strongly typed.
export interface PluginSlotContribution<Context extends PluginSlotContext = PluginSlotContext> {
  // The slot this contribution targets (must match a host slot id).
  slotId: PluginSlotId;
  // Optional stable key. Useful both as a React key when a plugin contributes
  // to a slot the host mounts many times (e.g. once per list row) and as a
  // stable identifier for the contribution in host error logs.
  key?: string;
  // Section title for slots the host renders as titled sections (resource.settings, user.account,
  // admin.settings, and resource.overview sections). Falls back to a generic plugin title.
  title?: string;
  // Render the contributed UI for one mount of the slot, given its context.
  render(context: Context): ReactNode;
}

// One entry a plugin adds to the resource settings directory. The host opens it inline like its own entries, finds it
// through `title`, `description` and `searchTerms`, and renders it inside the plugin's error boundary.
export interface ResourceSettingsItem<Context extends ResourceSlotContext = ResourceSlotContext> {
  // Unique within the contribution.
  key: string;
  title: string;
  // One line under the title in the directory.
  description: string;
  icon?: ReactNode;
  // Extra words the directory search matches, for example field labels.
  searchTerms?: string[];
  // The editor, mounted when the entry is first opened.
  render(context: Context): ReactNode;
}

// A contribution to RESOURCE_SETTINGS_SLOT. A host that knows `settingsItems` shows them as a group of the settings
// directory, headed by `groupLabel` (default: `title`). `render` stays required: a host that does not know
// `settingsItems`, or a contribution without them, shows it as one entry titled `title`.
export interface ResourceSettingsContribution<
  Context extends ResourceSlotContext = ResourceSlotContext,
> extends PluginSlotContribution<Context> {
  groupLabel?: string;
  settingsItems?: ResourceSettingsItem<Context>[];
}

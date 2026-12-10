import { Component, ErrorInfo, PropsWithChildren, ReactNode } from 'react';

// Isolates a single plugin slot contribution so a throwing contribution cannot
// crash the host page it is embedded in. Unlike a full route, an embedded slot
// renders nothing on error (it is decoration inside a host screen, not the page
// itself) — the failure is logged for the plugin author.
interface PluginSlotBoundaryProps extends PropsWithChildren {
  pluginName?: string;
  slotId: string;
  // Stable identifier of the specific contribution (its `key`), so a crash maps
  // to one contribution even when a plugin mounts several into the same slot.
  contributionKey?: string;
  // Lets the host drop whatever surrounds the contribution, such as its card.
  onError?: () => void;
}

export class PluginSlotBoundary extends Component<PluginSlotBoundaryProps, { hasError: boolean }> {
  constructor(props: PluginSlotBoundaryProps) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(
      `Attraccess Plugin System: slot "${this.props.slotId}" contribution "${
        this.props.contributionKey ?? 'unknown'
      }" from plugin "${this.props.pluginName ?? 'unknown'}" crashed`,
      error,
      info,
    );
    this.props.onError?.();
  }

  render(): ReactNode {
    if (this.state.hasError) {
      return null;
    }
    return this.props.children;
  }
}

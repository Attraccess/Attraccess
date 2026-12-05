import { Component, ErrorInfo, PropsWithChildren, ReactNode } from 'react';

interface PublishedTitleBoundaryProps extends PropsWithChildren {
  /** Shown instead of a title that failed to render. */
  fallback: ReactNode;
}

interface PublishedTitleBoundaryState {
  hasError: boolean;
}

/**
 * A page's title node renders a second time in the host's top bar, outside the plugin route boundary around the page.
 * This keeps a throwing plugin title from taking the app shell down with it. Key it by page to try again after
 * navigating.
 */
export class PublishedTitleBoundary extends Component<PublishedTitleBoundaryProps, PublishedTitleBoundaryState> {
  constructor(props: PublishedTitleBoundaryProps) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): PublishedTitleBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Attraccess: the page title failed to render in the mobile top bar', error, info);
  }

  render(): ReactNode {
    return this.state.hasError ? this.props.fallback : this.props.children;
  }
}

import type { OverviewSection } from '../model/types';

/** Calls render() as a component, so the surrounding error boundary catches what it throws. */
export function RenderSection({ section, resourceId }: Readonly<{ section: OverviewSection; resourceId: number }>) {
  return <>{section.render({ resourceId })}</>;
}

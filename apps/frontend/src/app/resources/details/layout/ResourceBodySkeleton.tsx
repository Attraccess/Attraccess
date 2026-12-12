import { Skeleton } from '@heroui/react';

/**
 * What the overview will look like while the resource loads: the action card, the today strip and, from md up, the
 * side column; on a phone they stack. Sized like the real cards, so the page does not jump when they arrive.
 */
export function ResourceBodySkeleton({ 'data-cy': dataCy }: Readonly<{ 'data-cy'?: string }>) {
  return (
    <div
      className="flex flex-col gap-5 @4xl:grid @4xl:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)] @4xl:items-start md:grid md:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)] md:items-start"
      data-cy={dataCy}
    >
      <div className="flex flex-col gap-3">
        <Skeleton className="h-56 w-full rounded-xl" />
        <Skeleton className="h-20 w-full rounded-xl" />
      </div>
      <div className="hidden md:block">
        <Skeleton className="h-56 w-full rounded-xl" />
      </div>
      <div className="grid grid-cols-2 gap-3 md:hidden">
        <Skeleton className="h-20 rounded-xl" />
        <Skeleton className="h-20 rounded-xl" />
      </div>
    </div>
  );
}

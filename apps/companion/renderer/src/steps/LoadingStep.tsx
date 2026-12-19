import { Spinner } from '@heroui/react';

export function LoadingStep() {
  return (
    <div className="flex justify-center py-4">
      <Spinner />
    </div>
  );
}

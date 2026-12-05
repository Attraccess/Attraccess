import { memo } from 'react';
import { History } from 'lucide-react';

interface HistoryHeaderProps {
  title: string;
}

export const HistoryHeader = memo(({ title }: HistoryHeaderProps) => {
  return (
    <div className="flex items-center">
      <History className="w-5 h-5 mr-2" />
      <h3 className="text-lg font-semibold text-gray-900 dark:text-white">{title}</h3>
    </div>
  );
});

HistoryHeader.displayName = 'HistoryHeader';

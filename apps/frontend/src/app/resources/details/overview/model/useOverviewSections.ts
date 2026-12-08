import { useContext } from 'react';
import { OverviewSectionsContext, OverviewSectionsValue } from './sectionsContext';

export function useOverviewSections(): OverviewSectionsValue {
  const value = useContext(OverviewSectionsContext);
  if (!value) throw new Error('useOverviewSections needs an OverviewSectionsProvider');
  return value;
}

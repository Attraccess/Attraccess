// Colours and tooltip classes shared by the charts of the app

export const CHART_COLORS = {
  sessions: { base: 'var(--chart-sessions)', active: 'var(--chart-sessions-active)' },
  personHours: { base: 'var(--chart-minutes)', active: 'var(--chart-minutes-active)' },
  machineHours: { base: 'var(--chart-machine)', active: 'var(--chart-machine-active)' },
  spend: 'var(--chart-spend)',
};

export const TOOLTIP_CONTAINER_CLASS =
  'rounded-lg border border-border bg-surface/95 px-3 py-2 text-foreground shadow-xl backdrop-blur-md';

export const TOOLTIP_DOT_CLASS = 'h-2 w-2 rounded-full';

export const TOOLTIP_LABEL_CLASS = 'text-xs font-medium text-muted';

export const TOOLTIP_VALUE_CLASS = 'ml-auto font-semibold text-foreground';

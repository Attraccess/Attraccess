import {
  devicesMatchReplacement,
  devicesPreviewReplacement,
  useDevicesApplyReplacement,
  type DevicePartDto,
  type ReplaceDeviceDto,
} from '@attraccess/react-query-client';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useRefreshDevices } from '../shared/useRefreshDevices';
import { matchesOf } from './matchOptions';
import type { SupportedLanguage } from './types';

interface ReplacementInput {
  deviceId: string;
  target: { provider: string; deviceId: string } | null;
  /** The parts of both devices, once they are loaded. */
  from: readonly DevicePartDto[] | undefined;
  to: readonly DevicePartDto[] | undefined;
  language: SupportedLanguage;
}

/** The matching, the preview and the change of replacing one MQTT device, for ReplaceMqttDevicePage. */
export function useReplacement({ deviceId, target, from, to, language }: ReplacementInput) {
  const refresh = useRefreshDevices();
  const [choice, setChoice] = useState({ target: '', rows: {} as Record<string, string>, drops: false });
  // What was chosen for one Zigbee device says nothing about another one.
  const isCurrent = choice.target === target?.deviceId;
  const rows = isCurrent ? choice.rows : {};
  const drops = isCurrent && choice.drops;
  const path = { provider: 'mqtt', deviceId };
  const ready = target !== null && from !== undefined && to !== undefined;

  const matching = useQuery({
    queryKey: ['devices-replacement-matching', deviceId, target],
    queryFn: async () =>
      (await devicesMatchReplacement({ path, body: { to: target ?? undefined }, throwOnError: true })).data,
    enabled: ready,
  });
  const body: ReplaceDeviceDto = {
    to: target ?? undefined,
    matches: matchesOf(matching.data?.used ?? [], rows, from ?? [], to ?? [], language),
    dropIgnoreConnectionLoss: drops,
  };
  const preview = useQuery({
    queryKey: ['devices-replacement-preview', deviceId, body],
    queryFn: async () => (await devicesPreviewReplacement({ path, body, throwOnError: true })).data,
    enabled: ready && matching.data !== undefined,
    placeholderData: keepPreviousData,
    // Never from an earlier visit: "no flow uses the device" has to be true when the delete is offered.
    gcTime: 0,
  });
  const apply = useDevicesApplyReplacement(undefined, {
    onSuccess: () => Promise.all([refresh(), preview.refetch()]),
  });
  const change = (next: Partial<typeof choice>) => {
    apply.reset();
    setChoice({ target: target?.deviceId ?? '', rows, drops, ...next });
  };

  return {
    matching,
    preview,
    apply,
    rows,
    drops,
    choose: (row: string, option: string) => change({ rows: { ...rows, [row]: option } }),
    setDrops: (next: boolean) => change({ drops: next }),
    run: () => apply.mutate({ path, body }),
  };
}

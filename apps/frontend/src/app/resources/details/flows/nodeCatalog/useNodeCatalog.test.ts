// Tests for useNodeCatalog hook covering grouping, direction, and localStorage state
// FEATURE: Node catalog redesign — state management
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useNodeCatalog } from './useNodeCatalog';
import type { FlowOwner } from '../flowOwner';

let mockIsLoading = false;

const missingModules = vi.hoisted(() => new Set<string>());
vi.mock('../../../../../components/licenseRefusal/useLicensedModules', () => ({
  useLicensedModules: () => ({ isSettled: true, isModuleLicensed: (module: string) => !missingModules.has(module) }),
}));

vi.mock('@attraccess/react-query-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@attraccess/react-query-client')>();
  const schemasResult = () => ({
    isLoading: mockIsLoading,
    data: mockIsLoading
      ? undefined
      : [
          {
            type: 'input.button',
            inputs: [],
            outputs: ['output'],
            isOutput: false,
            supportedByResource: true,
            supportedFlowScopes: ['resource', 'global'],
            configSchema: {},
          },
          {
            type: 'input.resource.door.locked',
            inputs: [],
            outputs: ['output'],
            isOutput: false,
            supportedByResource: true,
            supportedFlowScopes: ['resource', 'global'],
            configSchema: {},
          },
          {
            type: 'output.device.control',
            inputs: ['input'],
            outputs: [],
            isOutput: true,
            supportedByResource: true,
            supportedFlowScopes: ['resource', 'global'],
            configSchema: {},
          },
          {
            type: 'processing.wait',
            inputs: ['input'],
            outputs: ['output'],
            isOutput: false,
            supportedByResource: true,
            supportedFlowScopes: ['resource', 'global'],
            configSchema: {},
          },
          ...[
            'input.resource.maintenance.started',
            'output.resource.billing.charge',
            'input.resource.metering.start',
          ].map((type) => ({
            type,
            inputs: [],
            outputs: ['output'],
            isOutput: false,
            supportedByResource: true,
            supportedFlowScopes: ['resource', 'global'],
            configSchema: {},
          })),
          {
            type: 'input.device.event',
            inputs: [],
            outputs: ['output'],
            isOutput: false,
            supportedByResource: true,
            supportedFlowScopes: ['resource', 'global'],
            configSchema: {},
          },
          {
            type: 'input.resource.usage.started',
            inputs: [],
            outputs: ['output'],
            isOutput: false,
            supportedByResource: false,
            supportedFlowScopes: ['resource', 'global'],
            configSchema: {},
          },
          {
            type: 'plugin.example.resource-only',
            inputs: [],
            outputs: ['output'],
            isOutput: false,
            isInput: true,
            supportedByResource: true,
            supportedFlowScopes: ['resource'],
            configSchema: {},
          },
          {
            type: 'plugin.example.global-only',
            inputs: [],
            outputs: ['output'],
            isOutput: false,
            isInput: true,
            supportedByResource: true,
            supportedFlowScopes: ['global'],
            configSchema: {},
          },
          {
            type: 'plugin.example.trigger',
            inputs: [],
            outputs: ['output'],
            isOutput: false,
            isInput: true,
            supportedByResource: true,
            supportedFlowScopes: ['resource', 'global'],
            configSchema: {},
          },
        ],
  });
  return {
    ...actual,
    useGetNodeSchemas: schemasResult,
    useGetGlobalFlowNodeSchemas: schemasResult,
  };
});

const RESOURCE_OWNER: FlowOwner = { kind: 'resource', resourceId: 1, flowId: 3 };
const GLOBAL_OWNER: FlowOwner = { kind: 'global', flowId: 1 };

describe('useNodeCatalog', () => {
  beforeEach(() => {
    mockIsLoading = false;
    missingModules.clear();
    window.localStorage.clear();
  });

  it('groups supported schemas by domain in DOMAIN_ORDER', () => {
    missingModules.add('maintenance').add('billing');
    const { result } = renderHook(() => useNodeCatalog({ owner: RESOURCE_OWNER }));
    const domains = result.current.groups.map((g) => g.domain);
    expect(domains).toEqual(['billing', 'access-doors', 'devices', 'flow-control', 'plugin.example']);
    expect(result.current.groups.find((g) => g.domain === 'flow-control')?.nodes).toHaveLength(2);
    expect(result.current.groups.find((g) => g.domain === 'access-doors')?.nodes).toHaveLength(1);
    expect(result.current.groups.find((g) => g.domain === 'devices')?.nodes.map((n) => n.schema.type)).toContain(
      'input.device.event',
    );
  });

  it('leaves the nodes of a missing module out of the catalogue', () => {
    const typesOf = () => {
      const { result } = renderHook(() => useNodeCatalog({ owner: RESOURCE_OWNER }));
      return result.current.groups.flatMap((g) => g.nodes.map((n) => n.schema.type));
    };
    expect(typesOf()).toEqual(
      expect.arrayContaining(['input.resource.maintenance.started', 'output.resource.billing.charge']),
    );

    missingModules.add('maintenance').add('billing');
    const types = typesOf();
    expect(types).not.toContain('input.resource.maintenance.started');
    expect(types).not.toContain('output.resource.billing.charge');
    expect(types).toContain('processing.wait');
  });

  it('names the group of the metering nodes after billing only while billing is there', () => {
    const titleKey = () => {
      const { result } = renderHook(() => useNodeCatalog({ owner: RESOURCE_OWNER }));
      return result.current.groups.find((g) => g.domain === 'billing')?.labelKey;
    };
    expect(titleKey()).toBe('domains.billing');

    missingModules.add('billing');
    expect(titleKey()).toBe('domains.metering');
  });

  it('shows only nodes supporting the current flow scope', () => {
    const typesOf = (owner: FlowOwner) => {
      const { result } = renderHook(() => useNodeCatalog({ owner }));
      return result.current.groups.flatMap((g) => g.nodes.map((n) => n.schema.type));
    };

    const resourceTypes = typesOf(RESOURCE_OWNER);
    expect(resourceTypes).toContain('plugin.example.resource-only');
    expect(resourceTypes).not.toContain('plugin.example.global-only');

    const globalTypes = typesOf(GLOBAL_OWNER);
    expect(globalTypes).toContain('plugin.example.global-only');
    expect(globalTypes).not.toContain('plugin.example.resource-only');
    // supportedByResource only applies to resource flows.
    expect(globalTypes).toContain('input.resource.usage.started');
    expect(resourceTypes).not.toContain('input.resource.usage.started');
  });

  it('annotates each row with a direction (down/up/both)', () => {
    const { result } = renderHook(() => useNodeCatalog({ owner: RESOURCE_OWNER }));
    const rows = result.current.groups.flatMap((g) => g.nodes);
    expect(rows.find((n) => n.schema.type === 'input.button')?.direction).toBe('down');
    expect(rows.find((n) => n.schema.type === 'output.device.control')?.direction).toBe('up');
    expect(rows.find((n) => n.schema.type === 'processing.wait')?.direction).toBe('both');
  });

  it('expands all domains by default and toggles via setDomainExpanded', () => {
    const { result } = renderHook(() => useNodeCatalog({ owner: RESOURCE_OWNER }));
    expect(result.current.isDomainExpanded('flow-control')).toBe(true);
    act(() => result.current.setDomainExpanded('flow-control', false));
    expect(result.current.isDomainExpanded('flow-control')).toBe(false);
    expect(window.localStorage.getItem('nodeCatalog.expanded.flow-control')).toBe('false');
  });

  it('migrates expanded state from legacy categories', () => {
    window.localStorage.setItem('nodeCatalog.expanded.door', 'false');
    const { result } = renderHook(() => useNodeCatalog({ owner: RESOURCE_OWNER }));
    expect(result.current.isDomainExpanded('access-doors')).toBe(false);
    expect(window.localStorage.getItem('nodeCatalog.expanded.door')).toBeNull();
  });

  it('migrates a collapsed legacy triggers category to its replacement groups', () => {
    window.localStorage.setItem('nodeCatalog.expanded.triggers', 'false');
    const { result } = renderHook(() => useNodeCatalog({ owner: RESOURCE_OWNER }));
    expect(result.current.isDomainExpanded('access-doors')).toBe(false);
    expect(result.current.isDomainExpanded('flow-control')).toBe(false);
    expect(result.current.isDomainExpanded('plugin.example')).toBe(false);
    expect(window.localStorage.getItem('nodeCatalog.expanded.triggers')).toBeNull();
  });

  it('waits for schemas before migrating plugin category state', () => {
    mockIsLoading = true;
    window.localStorage.setItem('nodeCatalog.expanded.triggers', 'false');
    const { result, rerender } = renderHook(() => useNodeCatalog({ owner: RESOURCE_OWNER }));

    expect(window.localStorage.getItem('nodeCatalog.expanded.triggers')).toBe('false');
    expect(window.localStorage.getItem('nodeCatalog.storageVersion')).toBeNull();

    mockIsLoading = false;
    rerender();

    expect(result.current.isDomainExpanded('plugin.example')).toBe(false);
    expect(window.localStorage.getItem('nodeCatalog.expanded.triggers')).toBeNull();
  });

  it('toggles sidebar collapsed state and persists it', () => {
    const { result } = renderHook(() => useNodeCatalog({ owner: RESOURCE_OWNER }));
    expect(result.current.collapsed).toBe(false);
    act(() => result.current.setCollapsed(true));
    expect(result.current.collapsed).toBe(true);
    expect(window.localStorage.getItem('nodeCatalog.collapsed')).toBe('true');
  });

  it('surfaces isLoading from the query', () => {
    mockIsLoading = true;
    const { result } = renderHook(() => useNodeCatalog({ owner: RESOURCE_OWNER }));
    expect(result.current.isLoading).toBe(true);
    expect(result.current.groups).toHaveLength(0);
  });

  it('isLoading is false when schemas are available', () => {
    const { result } = renderHook(() => useNodeCatalog({ owner: RESOURCE_OWNER }));
    expect(result.current.isLoading).toBe(false);
    expect(result.current.groups.length).toBeGreaterThan(0);
  });
});

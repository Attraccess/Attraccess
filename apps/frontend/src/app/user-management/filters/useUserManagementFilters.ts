import { useSearchParams } from 'react-router-dom';
import { clearUserFilterParams } from './filterParams';
import type { FilterKey, UserManagementFilters } from './types';
import { useModuleLicense } from '../../../components/licenseRefusal/useModuleLicense';

export const FILTER_KEYS: FilterKey[] = ['role', 'emailVerified', 'ssoProvider'];

/**
 * Filter state of the user management page, shared by the page (query), the filter bar (editing filters) and the
 * user table (whether a filter is active, role assignment link). Search, sort and page are the table's URL state; a filter change
 * goes back to its first page.
 */
export function useUserManagementFilters(): UserManagementFilters {
  const [searchParams, setSearchParams] = useSearchParams();
  // Without the SSO module its filter neither shows nor applies, also when the address still carries it.
  const hasSso = useModuleLicense('sso').status === 'licensed';
  const roleIds = searchParams.getAll('roleId').map(Number).filter(Number.isInteger);
  const excludeRoleIds = searchParams.getAll('excludeRoleId').map(Number).filter(Number.isInteger);
  const roleMatch = searchParams.get('roleMatch') === 'all' ? 'all' : 'any';
  const roleExcludes = searchParams.get('roleOperator') === 'none';
  const emailVerified = searchParams.get('emailVerified');
  const ssoProviderIds = hasSso ? searchParams.getAll('ssoProviderId').map(Number).filter(Number.isInteger) : [];
  const excludeSsoProviderIds = hasSso
    ? searchParams.getAll('excludeSsoProviderId').map(Number).filter(Number.isInteger)
    : [];
  const ssoProviderNone = hasSso && searchParams.get('ssoProviderNone') === 'true';
  const hasSsoProvider = hasSso && searchParams.get('hasSsoProvider') === 'true';
  const ssoProviderMatch = searchParams.get('ssoProviderMatch') === 'all' ? 'all' : 'any';
  const ssoProviderExcludes = searchParams.get('ssoProviderOperator') === 'none';
  const assignRoleId = Number(searchParams.get('assignRoleId')) || undefined;
  const filterKeys = FILTER_KEYS.filter((key) => hasSso || key !== 'ssoProvider');
  const activeFilters = filterKeys.filter(
    (filter) =>
      searchParams.getAll('filter').includes(filter) ||
      (filter === 'role' && (roleIds.length > 0 || excludeRoleIds.length > 0)) ||
      (filter === 'emailVerified' && emailVerified !== null) ||
      (filter === 'ssoProvider' &&
        (ssoProviderIds.length > 0 || excludeSsoProviderIds.length > 0 || ssoProviderNone || hasSsoProvider)),
  );

  const updateFilters = (update: (params: URLSearchParams) => void) => {
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      update(next);
      next.delete('page');
      return next;
    });
  };

  const addFilter = (filter: FilterKey) => updateFilters((params) => params.append('filter', filter));

  const removeFilter = (filter: FilterKey) =>
    updateFilters((params) => {
      params.delete('filter');
      activeFilters.filter((key) => key !== filter).forEach((key) => params.append('filter', key));
      clearUserFilterParams(params, filter);
    });

  const replaceFilter = (current: FilterKey, next: FilterKey) => {
    if (current === next || activeFilters.includes(next)) return;
    updateFilters((params) => {
      params.delete('filter');
      activeFilters.map((key) => (key === current ? next : key)).forEach((key) => params.append('filter', key));
      clearUserFilterParams(params, current);
    });
  };

  const startRoleAssignment = () => {
    setSearchParams({
      assignRoleId: String(roleIds[0]),
    });
  };

  return {
    roleIds,
    excludeRoleIds,
    roleMatch,
    roleExcludes,
    emailVerified,
    ssoProviderIds,
    excludeSsoProviderIds,
    ssoProviderNone,
    hasSsoProvider,
    ssoProviderMatch,
    ssoProviderExcludes,
    assignRoleId,
    filterKeys,
    activeFilters,
    updateFilters,
    addFilter,
    removeFilter,
    replaceFilter,
    startRoleAssignment,
  };
}

import { useModuleLicense } from '../../components/licenseRefusal/useModuleLicense';

/** The ways of helping statistics count; maintaining only exists with its module. Shared by the engagement parts. */
export function useHelperKeys() {
  const hasMaintenance = useModuleLicense('maintenance').status === 'licensed';
  return (['introductions', 'supervisedSessions', 'maintenances'] as const).filter(
    (key) => hasMaintenance || key !== 'maintenances',
  );
}

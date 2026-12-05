import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ListBillingTransactionsQueryDto } from '../billing/dto/list-transactions-query.dto';
import { FindManyProjectsQueryDto } from '../projects/dto/find-many-query.dto';
import { GetProjectUsageHistoryQueryDto } from '../projects/dto/get-project-usage-history-query.dto';
import { ListMaintenancesDto } from '../resources/maintenances/dtos/listMaintenances.dto';
import { OperatingDiagnosticsPageQueryDto } from '../resources/operating-intervals/dtos/operating-diagnostics-query.dto';
import { GetResourceHistoryQueryDto } from '../resources/usage/dtos/getResourceHistoryQuery.dto';

const dtos: [string, new () => object, string][] = [
  ['resource usage history', GetResourceHistoryQueryDto, 'startTime'],
  ['operating transitions', OperatingDiagnosticsPageQueryDto, 'timestamp'],
  ['maintenances', ListMaintenancesDto, 'completedAt'],
  ['project usage history', GetProjectUsageHistoryQueryDto, 'resource'],
  ['billing transactions', ListBillingTransactionsQueryDto, 'amount'],
  ['projects', FindManyProjectsQueryDto, 'name'],
];

async function invalidProperties(dto: new () => object, query: Record<string, unknown>) {
  return (await validate(plainToInstance(dto, query))).map((error) => error.property).sort();
}

describe.each(dtos)('the %s query', (_name, dto, field) => {
  it('accepts no sort and a whitelisted field in both directions', async () => {
    expect(await invalidProperties(dto, {})).toEqual([]);
    expect(await invalidProperties(dto, { sortBy: field, sortDirection: 'asc' })).toEqual([]);
    expect(await invalidProperties(dto, { sortBy: field, sortDirection: 'desc' })).toEqual([]);
  });

  it('rejects an unknown field or direction', async () => {
    expect(await invalidProperties(dto, { sortBy: 'userId' })).toEqual(['sortBy']);
    expect(await invalidProperties(dto, { sortBy: field, sortDirection: 'DESC' })).toEqual(['sortDirection']);
  });
});

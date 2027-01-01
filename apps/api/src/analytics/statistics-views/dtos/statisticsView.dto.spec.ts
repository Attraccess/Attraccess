import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateStatisticsViewDto, UpdateStatisticsViewDto } from './statisticsView.dto';

const filters = { period: 'last12m', userIds: [], resourceIds: [] };
const errorsOf = async (dto: typeof CreateStatisticsViewDto | typeof UpdateStatisticsViewDto, body: object) =>
  (await validate(plainToInstance(dto, body))).map((error) => error.property);

describe('saved view DTOs', () => {
  it('take filters as an object', async () => {
    expect(await errorsOf(CreateStatisticsViewDto, { name: 'x', filters })).toEqual([]);
    expect(await errorsOf(UpdateStatisticsViewDto, { filters })).toEqual([]);
  });

  // An array of filters passed as valid, and then failed in the database or emptied the stored view.
  it.each([[[]], [[[]]], [[filters]]])('refuse %j as filters', async (given) => {
    expect(await errorsOf(CreateStatisticsViewDto, { name: 'x', filters: given })).toEqual(['filters']);
    expect(await errorsOf(UpdateStatisticsViewDto, { filters: given })).toEqual(['filters']);
  });
});

import { ValidationPipe } from '@nestjs/common';
import { UpdateScadaFeedDto } from './scada-feed.dto';

// The options of the application's global pipe: its implicit conversion is what these checks guard against.
const pipe = new ValidationPipe({
  whitelist: true,
  transform: true,
  transformOptions: { enableImplicitConversion: true },
});

const body = () => ({
  enabled: false,
  groupId: 'Attraccess',
  edgeNodeId: 'workshop',
  primaryHostId: null as string | null,
  categories: {
    resourceState: true,
    usageSessions: true,
    releaseDecisions: true,
    meters: true,
    maintenance: true,
    deviceHealth: true,
  } as Record<string, unknown>,
  pluginCategories: {},
  personalData: 'off',
});

const transform = (value: unknown) => pipe.transform(value, { type: 'body', metatype: UpdateScadaFeedDto });

describe('UpdateScadaFeedDto', () => {
  it('keeps switches that are off', async () => {
    const input = body();
    input.categories.meters = false;

    await expect(transform(input)).resolves.toMatchObject({ enabled: false, categories: { meters: false } });
  });

  it.each(['false', 'true', 0, 1, null])('refuses %p as the enabled switch', async (value) => {
    await expect(transform({ ...body(), enabled: value })).rejects.toMatchObject({ status: 400 });
  });

  it.each(['false', 'yes', 0, null])('refuses %p as a category switch', async (value) => {
    const input = body();
    input.categories.meters = value;

    await expect(transform(input)).rejects.toMatchObject({ status: 400 });
  });

  it.each(['groupId', 'edgeNodeId', 'primaryHostId'])('refuses a %s of only spaces', async (field) => {
    await expect(transform({ ...body(), [field]: '   ' })).rejects.toMatchObject({ status: 400 });
  });

  it('accepts spaces and umlauts inside an id', async () => {
    await expect(transform({ ...body(), groupId: 'Halle 1 Süd' })).resolves.toMatchObject({ groupId: 'Halle 1 Süd' });
  });
});

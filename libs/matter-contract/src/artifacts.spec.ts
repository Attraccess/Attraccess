import { buildOpenApiDocument } from './artifacts';
import { PROFILE_CLUSTERS } from './profile-attributes';

describe('OpenAPI error responses', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const responses = (path: string, method = 'get') => (buildOpenApiDocument() as any).paths[path][method].responses;

  it('documents the readiness body for a not-ready 503, not an error envelope', () => {
    expect(responses('/health/ready')['503'].content['application/json'].schema).toEqual({
      $ref: '#/components/schemas/HealthReadyResponse',
    });
  });

  it('lists release refusals only on versioned routes, and origin, method and internal errors everywhere', () => {
    expect(Object.keys(responses('/health/live'))).toEqual(['200', '403', '404', '405', '500']);
    expect(Object.keys(responses('/v1/capabilities'))).toEqual([
      '200',
      '401',
      '403',
      '404',
      '405',
      '409',
      '426',
      '500',
      '503',
    ]);
    expect(Object.keys(responses('/v1/events'))).toEqual([
      '101',
      '401',
      '403',
      '404',
      '405',
      '409',
      '426',
      '500',
      '503',
    ]);
    expect(responses('/v1/fabric', 'post')).toEqual(
      expect.objectContaining({ '400': expect.anything(), '413': expect.anything(), '501': expect.anything() }),
    );
  });
});

describe('OpenAPI security', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const document = buildOpenApiDocument() as any;

  it('requires the bearer service token by default and leaves the container probes anonymous', () => {
    expect(document.components.securitySchemes.serviceToken).toMatchObject({ type: 'http', scheme: 'bearer' });
    expect(document.security).toEqual([{ serviceToken: [] }]);
    expect(document.paths['/health/live'].get.security).toEqual([]);
    expect(document.paths['/health/ready'].get.security).toEqual([]);
    expect(document.paths['/version'].get.security).toBeUndefined();
    expect(document.paths['/version'].get.responses['401']).toBeDefined();
  });
});

describe('OpenAPI profile attributes', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const extension = (buildOpenApiDocument() as any)['x-profile-attributes'];

  it('lists every profile cluster once, keyed by sorted lowercase 0x-hex IDs', () => {
    const keys = Object.keys(extension);
    expect(keys).toHaveLength(PROFILE_CLUSTERS.size);
    expect(keys.every((key) => /^0x[0-9a-f]{4}$/.test(key))).toBe(true);
    expect(keys).toEqual([...keys].sort());
    expect(keys[0]).toBe('0x0006');
    expect(keys.at(-1)).toBe('0x042e');
  });

  it('gives a cluster forwarded whole as all, and the others as their attribute IDs', () => {
    expect(extension['0x0006']).toBe('all');
    expect(extension['0x0028']).toEqual([0x0011]);
    expect(extension['0x0039']).toEqual([0x0011]);
    expect(extension['0x003e']).toEqual([0x0002, 0x0003]);
  });
});

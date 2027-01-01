import { downloadErrorList } from './error-list';

describe('the download of the error texts', () => {
  const answer = (body: string, status = 200) =>
    jest.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(body, { status }));
  afterEach(() => void jest.restoreAllMocks());

  it('names the language and nothing about the printer, and goes to no other address', async () => {
    const fetch = answer('{"data":{}}');
    await expect(downloadErrorList('de')).resolves.toEqual({ data: {} });
    expect(fetch.mock.calls).toEqual([
      [
        'https://e.bambulab.com/query.php?lang=de',
        { redirect: 'error', credentials: 'omit', signal: expect.any(AbortSignal) },
      ],
    ]);
  });

  it('takes no refusal and no endless answer', async () => {
    answer('{}', 503);
    await expect(downloadErrorList('en')).rejects.toThrow('503');
    answer(JSON.stringify('x'.repeat(4 * 1024 * 1024)));
    await expect(downloadErrorList('en')).rejects.toThrow();
  });
});

// For shots of plugins whose devices the demo does not have.
const json = (body) => (route) => route.fulfill({ json: body });

/**
 * Answers reads of the API with made-up data (a function gets t(de, en)), then opens the page.
 * Live updates would replace the made-up data, so they fail; `live: 'waiting'` leaves them unanswered instead, for
 * plugins that show a failed connection.
 */
export const withAnswers =
  (answers, url, { live = 'failed' } = {}) =>
  async (page) => {
    await page.route(
      (address) => address.pathname.startsWith('/api/live-updates'),
      (route) => (live === 'failed' ? route.abort() : undefined),
    );
    const language = await page.evaluate(() => navigator.language.slice(0, 2));
    for (const [path, answer] of Object.entries(answers)) {
      const body = typeof answer === 'function' ? answer((de, en) => (language === 'de' ? de : en)) : answer;
      await page.route(
        (address) => address.pathname === `/api${path}`,
        (route) => (route.request().method() === 'GET' ? json(body)(route) : route.fallback()),
      );
    }
    return url;
  };

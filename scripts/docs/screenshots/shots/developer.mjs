// Page for developers: the interactive API documentation.
export default [
  {
    name: 'developer-swagger',
    path: '/api',
    run: async (page) => {
      // The document has several hundred operations, which take a while to draw.
      await page.locator('.opblock').nth(6).waitFor({ timeout: 45_000 });
    },
  },
];

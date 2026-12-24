// Extra demo data for shots/plugins.mjs: a machine whose bookings need approval, with two requests that wait.
export default async function addPluginData({ call, resources, at }) {
  const cnc = resources['Shapeoko CNC'];
  await call.admin('PUT', `/reservations/resources/${cnc}/settings`, { approvalRequired: true });
  for (const [person, days, hour, durationMinutes, note] of [
    ['member', 4, 10, 120, 'Kajak · Kayak'],
    ['colleague', 5, 14, 90, ''],
  ]) {
    const booking = { resourceId: cnc, startTime: at(days, hour).toISOString(), durationMinutes, note };
    await call[person]('POST', '/reservations', booking, { optional: true });
  }
}

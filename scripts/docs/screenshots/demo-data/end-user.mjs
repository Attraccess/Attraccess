// For the member's pages: a short conversation and a filled dashboard.
export default async ({ call, ids }) => {
  const { conversationId } = await call.member('POST', `/messaging/users/${ids.introducer}/contact`);
  const { total } = await call.member('GET', `/messaging/conversations/${conversationId}/messages`);
  if (total === 0)
    for (const [person, content] of [
      ['member', 'Prusa MK4 #1: PETG?'],
      ['introducer', '240 °C / 80 °C 👍'],
      ['member', 'Super 🙏'],
    ])
      await call[person]('POST', `/messaging/conversations/${conversationId}/messages`, { content });

  const pinned = new Set(
    (await call.member('GET', '/dashboard/pins')).map(({ itemType, itemId }) => `${itemType} ${itemId}`),
  );
  for (const [itemType, itemId, size] of [
    ['widget', 'recently-used', 'large'],
    ['widget', 'messages', 'medium'],
    ['widget', 'billing-balance', 'small'],
    ['page', '/projects', 'small'],
  ])
    if (!pinned.has(`${itemType} ${itemId}`))
      await call.member('PATCH', '/dashboard/pins', { kind: 'add', item: { itemType, itemId }, size });
};

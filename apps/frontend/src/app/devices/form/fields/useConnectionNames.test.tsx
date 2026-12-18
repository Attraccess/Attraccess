import { renderHook } from '@testing-library/react';
import type { PropsWithChildren } from 'react';
import { expect, it } from 'vitest';
import type { DraftHttpConnection, DraftLogin } from '../model/httpDraft';
import { HttpConnectionsContext } from './HttpConnectionsContext';
import { useConnectionNames } from './useConnectionNames';

const NO_LOGIN: DraftLogin = {
  type: 'none',
  username: '',
  password: null,
  token: null,
  isPasswordStored: false,
  isTokenStored: false,
};

const connection = (uid: string, baseUrl: string, login: Partial<DraftLogin> = {}, headers: string[] = []) =>
  ({
    uid,
    id: uid,
    baseUrl,
    login: { ...NO_LOGIN, ...login },
    headers: headers.map((name, index) => ({
      uid: `${uid}-h${index}`,
      name,
      value: '',
      secret: false,
      isStored: false,
    })),
  }) as unknown as DraftHttpConnection;

const namesOf = (connections: DraftHttpConnection[]) => {
  const wrapper = ({ children }: PropsWithChildren) => (
    <HttpConnectionsContext value={connections}>{children}</HttpConnectionsContext>
  );
  const name = renderHook(() => useConnectionNames(), { wrapper }).result.current;
  return connections.map(name);
};

it('names an address by itself while no other shares it', () => {
  expect(namesOf([connection('a', 'http://a.local'), connection('b', 'http://b.local')])).toEqual([
    'http://a.local',
    'http://b.local',
  ]);
});

it('adds the login to addresses that two connections share', () => {
  expect(
    namesOf([
      connection('a', 'http://lamp.local', { type: 'basic', username: 'admin' }),
      connection('b', 'http://lamp.local', { type: 'bearer' }, ['X-Key']),
      connection('c', 'http://lamp.local'),
    ]),
  ).toEqual(['http://lamp.local · admin', 'http://lamp.local · Access token, X-Key', 'http://lamp.local · no login']);
});

it('names an address without a URL yet by its place', () => {
  expect(namesOf([connection('a', 'http://a.local'), connection('b', '')])).toEqual(['http://a.local', 'Address 2']);
});

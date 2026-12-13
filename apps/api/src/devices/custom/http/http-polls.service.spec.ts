import { eventually, quiet } from '../../testing/device-flow-rig.test-fixture';
import { FakeHttpDevice } from '../testing/custom-device-rig.test-fixture';
import type { HttpCall } from './http-call';
import { HttpPollsService, type PollAnswer } from './http-polls.service';

describe('HttpPollsService', () => {
  let polls: HttpPollsService;
  let web: FakeHttpDevice;
  let call: HttpCall;

  beforeEach(async () => {
    polls = new HttpPollsService();
    polls.secondMs = 1;
    web = await new FakeHttpDevice().start();
    web.answer = (_request, response) => response.end(String(web.requests.length));
    call = { method: 'GET', url: web.url, headers: {}, sensitive: [], body: '' };
  });

  afterEach(async () => {
    polls.onModuleDestroy();
    await web.stop();
  });

  it('goes on, and tells the others, when somebody cannot use an answer', async () => {
    const broken = jest.fn(() => {
      throw new Error('too deep');
    });
    const heard: PollAnswer[] = [];
    polls.watch(call, 5, broken);
    polls.watch(call, 5, (answer) => heard.push(answer));
    await eventually(() => expect(heard.length).toBeGreaterThan(2));
    expect(broken.mock.calls.length).toBeGreaterThan(2);
    // What is known already is told at once, and fails at once.
    expect(() => polls.watch(call, 5, broken)).not.toThrow();
  });

  it('tells whoever looks later when the answer came', async () => {
    const heard: PollAnswer[] = [];
    polls.watch(call, 60_000, (answer) => heard.push(answer));
    await eventually(() => expect(heard).toHaveLength(1));
    await quiet();
    polls.watch(call, 60_000, (answer) => heard.push(answer));
    expect(heard[1]).toEqual(heard[0]);
    expect(Date.parse(heard[1].observedAt)).toBeLessThan(Date.now() - 20);
  });
});

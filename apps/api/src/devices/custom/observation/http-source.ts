// The HTTP states of an observed device: each request is asked at its interval while somebody looks at one of its states.
import type { CustomDeviceDefinition, CustomDeviceStateDefinition } from '@attraccess/application-models';
import type { HttpCall } from '../http/http-call';
import type { TextAnswer } from '../http/http-exchange';
import type { HttpPollsService } from '../http/http-polls.service';
import { CustomDeviceRefusal } from '../model/refusal';
import type { DeviceSource, SourceListener, StateValue, Verdict } from './source';
import { StateValues } from './state-values';

type HttpState = CustomDeviceStateDefinition & {
  source: Extract<CustomDeviceStateDefinition['source'], { kind: 'http' }>;
};
type Poll = { states: HttpState[]; verdict: Verdict; release: () => void };

export const isHttpState = (state: CustomDeviceStateDefinition): state is HttpState => state.source.kind === 'http';

export class HttpSource implements DeviceSource {
  private readonly values: StateValues;
  private readonly polls = new Map<string, Poll>();

  constructor(
    definition: CustomDeviceDefinition,
    private readonly service: HttpPollsService,
    private readonly callOf: (state: HttpState) => HttpCall,
    private readonly listener: SourceListener,
  ) {
    this.values = new StateValues(definition.states.filter(isHttpState));
  }

  /** Asks only for what is looked at. */
  look(keys: ReadonlySet<string>): void {
    const wanted = new Map<string, HttpState[]>();
    for (const state of this.values.states as HttpState[]) {
      if (!keys.has(state.key)) continue;
      const request = JSON.stringify(state.source);
      wanted.set(request, [...(wanted.get(request) ?? []), state]);
    }
    const lost: StateValue[] = [];
    for (const [request, poll] of [...this.polls]) {
      const states = wanted.get(request) ?? [];
      const unseen = poll.states.filter((state) => !states.includes(state));
      // Nobody looks any more: what comes when somebody does again was not seen changing.
      lost.push(...this.values.lose(unseen, 'not_reported'));
      if (states.length > 0) poll.states = states;
      else {
        this.polls.delete(request);
        poll.release();
      }
    }
    for (const [request, states] of wanted) if (!this.polls.has(request)) lost.push(...this.start(request, states));
    this.listener.changed({ changes: lost, live: false });
  }

  verdicts(): Verdict[] {
    return [...this.polls.values()].map(({ verdict }) => verdict);
  }

  readings(): StateValue[] {
    return this.values.all();
  }

  release(): void {
    for (const { release } of this.polls.values()) release();
    this.polls.clear();
  }

  /** Answers the states that have no value because their request cannot even be made. */
  private start(request: string, states: HttpState[]): StateValue[] {
    const poll: Poll = { states, verdict: { works: null, health: 'unknown', reason: null }, release: () => undefined };
    this.polls.set(request, poll);
    try {
      const { pollSeconds } = states[0].source;
      poll.release = this.service.watch(this.callOf(states[0]), pollSeconds, (answer) => this.answered(poll, answer));
      // A known answer is told at once, and whoever heard it may have let go.
      if (this.polls.get(request) !== poll) poll.release();
      return [];
    } catch (error) {
      // For example because a login cannot be decrypted.
      const reason = error instanceof CustomDeviceRefusal ? error.reason : 'failed';
      poll.verdict = { works: false, health: 'unreachable', reason };
      return this.values.lose(states, reason);
    }
  }

  private answered(poll: Poll, answer: TextAnswer): void {
    if ('reason' in answer) {
      const { reason, status } = answer;
      // An error status is still an answer of something that is there.
      poll.verdict = { works: status !== null, health: status === null ? 'unreachable' : 'faulted', reason };
      const lost = this.values.lose(poll.states, reason);
      return this.listener.changed({ changes: lost, live: false });
    }
    poll.verdict = { works: true, health: 'reachable', reason: null };
    const { live, found } = this.values.take(poll.states, answer.text, { observedAt: new Date().toISOString() }, true);
    this.listener.changed({ changes: found, live: false }, { changes: live, live: true });
  }
}

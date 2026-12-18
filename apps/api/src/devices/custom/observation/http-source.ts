// The HTTP states of an observed device: each request is asked at its interval while somebody looks at one of its states.
import type { HttpDeviceDefinition, HttpDeviceState } from '@attraccess/application-models';
import type { DeviceEventOccurrence } from '@attraccess/plugins-backend-sdk';
import type { HttpCall } from '../http/http-call';
import type { HttpPollsService, PollAnswer } from '../http/http-polls.service';
import { originOf } from '../model/http-address';
import { CustomDeviceRefusal } from '../model/refusal';
import type { DeviceSource, SourceListener, StateValue, Verdict } from './source';
import { StateValues } from './state-values';

type HttpState = HttpDeviceState;
type Poll = { states: HttpState[]; last: PollAnswer | null; verdict: Verdict; release: () => void };
/** One request, and the states it is asked for now. `state`: one that names it. */
type Wanted = { state: HttpState; states: HttpState[] };

const requestOf = (state: HttpState) => JSON.stringify(state.source);
/** The connection of a state; without one, the server it names itself. */
const connectionOf = ({ source: { connectionId, path } }: HttpState) => connectionId ?? originOf(path) ?? path;

export class HttpSource implements DeviceSource {
  private readonly values: StateValues;
  private readonly polls = new Map<string, Poll>();

  constructor(
    definition: HttpDeviceDefinition,
    private readonly service: HttpPollsService,
    private readonly callOf: (state: HttpState) => HttpCall,
    private readonly listener: SourceListener,
  ) {
    this.values = new StateValues(definition.states);
  }

  open(keys: ReadonlySet<string>, health: boolean): void {
    this.look(keys, health);
  }

  /** An HTTP device keeps no events. */
  kept(): DeviceEventOccurrence[] {
    return [];
  }

  /** Asks only for what is looked at. `health`: whether every server answers is looked at, too. */
  look(keys: ReadonlySet<string>, health: boolean): void {
    const wanted = this.requests(keys, health);
    const changes: StateValue[] = [];
    for (const [request, poll] of [...this.polls]) {
      const next = wanted.get(request);
      changes.push(...this.refocus(poll, next?.states ?? []));
      if (next) continue;
      this.polls.delete(request);
      poll.release();
    }
    for (const [request, next] of wanted) if (!this.polls.has(request)) changes.push(...this.start(request, next));
    this.listener.changed({ changes, live: false });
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

  private requests(keys: ReadonlySet<string>, health: boolean): Map<string, Wanted> {
    const all = this.values.states as HttpState[];
    const wanted = new Map<string, Wanted>();
    for (const state of all.filter(({ key }) => keys.has(key))) {
      const known = wanted.get(requestOf(state));
      wanted.set(requestOf(state), { state, states: [...(known?.states ?? []), state] });
    }
    if (!health) return wanted;
    const asked = new Set([...wanted.values()].map(({ state }) => connectionOf(state)));
    // The most frequent request of a server that is not asked anything tells whether it answers.
    for (const state of [...all].sort((a, b) => a.source.pollSeconds - b.source.pollSeconds)) {
      if (asked.has(connectionOf(state))) continue;
      asked.add(connectionOf(state));
      wanted.set(requestOf(state), { state, states: [] });
    }
    return wanted;
  }

  /** Other states of a request that is asked already. What it answered last is the baseline of the new ones. */
  private refocus(poll: Poll, states: HttpState[]): StateValue[] {
    const [before, { last }] = [poll.states, poll];
    poll.states = states;
    const unseen = before.filter((state) => !states.includes(state));
    const added = states.filter((state) => !before.includes(state));
    return [
      // Nobody looks any more: what comes when somebody does again was not seen changing.
      ...this.values.lose(unseen, 'not_reported'),
      ...(last ? this.baselines(added, last) : []),
    ];
  }

  private baselines(states: HttpState[], { answer, observedAt }: PollAnswer): StateValue[] {
    if ('reason' in answer) return this.values.lose(states, answer.reason);
    return this.values.take(states, answer.text, { observedAt }, false).found;
  }

  /** Answers the states that have no value because their request cannot even be made. */
  private start(request: string, { state, states }: Wanted): StateValue[] {
    const verdict: Verdict = { works: null, health: 'unknown', reason: null };
    const poll: Poll = { states, last: null, verdict, release: () => undefined };
    this.polls.set(request, poll);
    try {
      const { pollSeconds } = state.source;
      poll.release = this.service.watch(this.callOf(state), pollSeconds, (answer) => this.answered(poll, answer));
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

  private answered(poll: Poll, last: PollAnswer): void {
    const { answer, observedAt } = last;
    poll.last = last;
    if ('reason' in answer) {
      const { reason, status } = answer;
      // An error status is still an answer of something that is there.
      poll.verdict = { works: status !== null, health: status === null ? 'unreachable' : 'faulted', reason };
      const lost = this.values.lose(poll.states, reason);
      return this.listener.changed({ changes: lost, live: false });
    }
    poll.verdict = { works: true, health: 'reachable', reason: null };
    const { live, found } = this.values.take(poll.states, answer.text, { observedAt }, true);
    this.listener.changed({ changes: found, live: false }, { changes: live, live: true });
  }
}

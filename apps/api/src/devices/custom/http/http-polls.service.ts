// Asks HTTP devices at intervals while somebody looks at what they answer. The same request at the same interval is
// one poll, whoever looks.
import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import type { HttpCall } from './http-call';
import { fetchText, type TextAnswer } from './http-exchange';

/** A device that takes longer does not answer. */
const ANSWER_WITHIN_MS = 10_000;

export type PollListener = (answer: TextAnswer) => void;

type Poll = {
  listeners: Set<PollListener>;
  last: TextAnswer | null;
  timer: NodeJS.Timeout | undefined;
  over: boolean;
};

@Injectable()
export class HttpPollsService implements OnModuleDestroy {
  private readonly polls = new Map<string, Poll>();
  /** Shorter in tests. */
  secondMs = 1_000;

  onModuleDestroy(): void {
    for (const key of [...this.polls.keys()]) this.end(key);
  }

  /** Tells every answer until the returned release is called, starting with the one known already, if any. */
  watch(call: HttpCall, everySeconds: number, listener: PollListener): () => void {
    const key = JSON.stringify([call, everySeconds]);
    let poll = this.polls.get(key);
    if (poll) {
      poll.listeners.add(listener);
      if (poll.last) listener(poll.last);
    } else {
      poll = { listeners: new Set([listener]), last: null, timer: undefined, over: false };
      this.polls.set(key, poll);
      void this.ask(call, everySeconds, poll);
    }
    const watched = poll;
    return () => {
      watched.listeners.delete(listener);
      if (watched.listeners.size === 0 && this.polls.get(key) === watched) this.end(key);
    };
  }

  get running(): number {
    return this.polls.size;
  }

  private end(key: string): void {
    const poll = this.polls.get(key);
    if (!poll) return;
    poll.over = true;
    clearTimeout(poll.timer);
    this.polls.delete(key);
  }

  private async ask(call: HttpCall, everySeconds: number, poll: Poll): Promise<void> {
    const answer = await fetchText(call, ANSWER_WITHIN_MS);
    if (poll.over) return;
    poll.last = answer;
    for (const listener of [...poll.listeners]) listener(answer);
    if (poll.over) return;
    poll.timer = setTimeout(() => void this.ask(call, everySeconds, poll), everySeconds * this.secondMs);
    poll.timer.unref?.();
  }
}

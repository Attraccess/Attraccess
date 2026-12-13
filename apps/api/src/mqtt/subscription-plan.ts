// Which of the wanted topic filters the broker has to know. All listeners share one connection per server, and a broker
// sends a message once for every subscription that matches: a filter that another one covers must not be subscribed too.
import { coversTopicFilter, hasWildcards } from './topic-filter';

export type SubscriptionQos = 0 | 1 | 2;

export interface TopicSubscription {
  /** How many want it with each QoS; undefined: with the default of the server. */
  qosCounts: Map<SubscriptionQos | undefined, number>;
  /** The QoS the broker accepted; undefined: the broker has no subscription for it. */
  effectiveQos?: SubscriptionQos;
  /** The QoS it needed on its own when the broker accepted it. */
  ownQos?: SubscriptionQos;
  /** Somebody waits for the messages the broker keeps, which it sends only for a SUBSCRIBE of the filter itself. */
  wantsKept?: boolean;
  /** Why the broker does not accept it on this connection. Not asked for again until somebody wants it anew. */
  refused?: Error;
}

export type WantedFilters = ReadonlyMap<string, TopicSubscription>;

export interface PlannedSubscription {
  filter: string;
  subscription: TopicSubscription;
  qos: SubscriptionQos;
  ownQos: SubscriptionQos;
}

export interface SubscriptionPlan {
  /** To be accepted before anything is released. */
  subscribe: PlannedSubscription[];
  /** Covered by a filter the broker accepted. */
  release: PlannedSubscription[];
}

export function requiredQos({ qosCounts }: TopicSubscription, defaultQos: SubscriptionQos = 0): SubscriptionQos {
  return Math.max(0, ...[...qosCounts.keys()].map((qos) => qos ?? defaultQos)) as SubscriptionQos;
}

/** The filters that may stand for others: the widest ones the broker did not refuse. */
function widest(wanted: WantedFilters): string[] {
  const candidates = [...wanted].flatMap(([filter, { refused }]) => (hasWildcards(filter) && !refused ? filter : []));
  return candidates.filter((filter) => !candidates.some((other) => coversTopicFilter(other, filter)));
}

/** Whether the broker sends what passes a filter: for the filter itself or for one that covers it. */
export function isServed(wanted: WantedFilters, filter: string): boolean {
  const accepted = (one: string) => wanted.get(one)?.effectiveQos !== undefined;
  return accepted(filter) || widest(wanted).some((cover) => accepted(cover) && coversTopicFilter(cover, filter));
}

function mustAsk({ subscription, qos, ownQos }: PlannedSubscription): boolean {
  const { effectiveQos, ownQos: ownBefore = effectiveQos, refused, wantsKept } = subscription;
  if (refused) return false;
  if (effectiveQos === undefined || wantsKept || qos > effectiveQos) return true;
  // A lower QoS only when the filter itself needs less: every SUBSCRIBE brings all kept messages again.
  return qos < effectiveQos && ownQos < (ownBefore as SubscriptionQos);
}

/** What to ask the broker for next. `failed`: what did not work just now. */
export function planSubscriptions(
  wanted: WantedFilters,
  defaultQos: SubscriptionQos,
  failed: ReadonlyMap<string, unknown>,
): SubscriptionPlan {
  const planned = new Map<string, PlannedSubscription>();
  for (const [filter, subscription] of wanted) {
    const ownQos = requiredQos(subscription, defaultQos);
    planned.set(filter, { filter, subscription, qos: ownQos, ownQos });
  }
  const covers = widest(wanted).map((filter) => planned.get(filter) as PlannedSubscription);
  const plan: SubscriptionPlan = { subscribe: [], release: [] };
  const uncovered: PlannedSubscription[] = [];
  for (const one of planned.values()) {
    const covering = covers.filter((cover) => coversTopicFilter(cover.filter, one.filter));
    if (covering.length === 0) uncovered.push(one);
    for (const cover of covering) cover.qos = Math.max(cover.qos, one.ownQos) as SubscriptionQos;
    const isAccepted = covering.some(({ subscription }) => subscription.effectiveQos !== undefined);
    const { effectiveQos, wantsKept } = one.subscription;
    if (isAccepted && (effectiveQos !== undefined || wantsKept)) plan.release.push(one);
  }
  plan.subscribe = uncovered.filter((one) => !failed.has(one.filter) && mustAsk(one));
  return plan;
}

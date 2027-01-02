import { Banknote, HandCoins, Pencil, Receipt, Trash2, Undo2, type LucideIcon } from 'lucide-react';

import { formatDay, toIsoDate } from '@domain';

import type { FeedEvent, FeedKind } from '../data/feed';
import { useToday } from '../data/hooks';

import { IconTile, Item, Money, Section } from './parts';

const LOOK: Record<FeedKind, readonly [LucideIcon, string]> = {
  added: [Receipt, 'var(--accent)'],
  changed: [Pencil, '#2477c9'],
  deleted: [Trash2, 'var(--danger)'],
  refunded: [Undo2, '#8a4fc4'],
  restored: [Receipt, '#8a4fc4'],
  payment: [Banknote, '#0f857c'],
  debt: [HandCoins, '#b98900'],
};

function Row({ event }: { event: FeedEvent }) {
  const [icon, hue] = LOOK[event.kind];
  return (
    <Item
      start={<IconTile icon={icon} hue={hue} />}
      title={event.title}
      detail={event.detail}
      end={<Money paise={event.amount} />}
      to={event.to}
    />
  );
}

export function FeedRows({ events }: { events: readonly FeedEvent[] }) {
  return (
    <div className="card">
      {events.map((event) => (
        <Row key={event.id} event={event} />
      ))}
    </div>
  );
}

/** The same rows, under the day on which they happened. */
export function FeedByDay({ events }: { events: readonly FeedEvent[] }) {
  const today = useToday();
  const days = new Map<string, FeedEvent[]>();
  for (const event of events) {
    const day = toIsoDate(event.at);
    days.set(day, [...(days.get(day) ?? []), event]);
  }
  return [...days].map(([day, rows]) => (
    <Section key={day} title={formatDay(day, today)}>
      <FeedRows events={rows} />
    </Section>
  ));
}

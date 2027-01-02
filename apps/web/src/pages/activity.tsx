import { History } from 'lucide-react';
import { useState } from 'react';

import { useFeed } from '../data/feed';
import { useDebts, useGroups, useMe } from '../data/groups';
import { FeedByDay } from '../ui/feed';
import { Page } from '../ui/page';
import { Button, Empty, Loading } from '../ui/parts';

const STEP = 40;

export function Activity() {
  const { uid } = useMe();
  const groups = useGroups();
  const debts = useDebts();
  const [only, setOnly] = useState<string | null>(null);
  const [max, setMax] = useState(STEP);
  const chosen = (groups ?? []).filter(({ id }) => only === null || only === id);
  const feed = useFeed(uid, chosen, only === null ? (debts ?? []) : [], max);

  return (
    <Page title="Activity">
      <div className="stack loose">
        {groups && groups.length > 1 && (
          <div className="scroll-x" role="radiogroup" aria-label="Group">
            {[
              { id: null, name: 'Everything' },
              ...groups.map(({ id, group }) => ({ id, name: group.name })),
            ].map(({ id, name }) => (
              <button
                key={name + id}
                type="button"
                role="radio"
                className="chip"
                aria-checked={only === id}
                onClick={() => setOnly(id)}
              >
                {name}
              </button>
            ))}
          </div>
        )}
        {groups === null || feed.loading ? (
          <Loading />
        ) : feed.events.length === 0 ? (
          <Empty icon={History} title="Nothing yet">
            Expenses, changes and payments show here.
          </Empty>
        ) : (
          <FeedByDay events={feed.events} />
        )}
        {feed.more && !feed.loading && (
          <Button look="neutral" wide onClick={() => setMax(max + STEP)}>
            Show older
          </Button>
        )}
      </div>
    </Page>
  );
}

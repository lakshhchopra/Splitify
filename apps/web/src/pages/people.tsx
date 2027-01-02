import { HandCoins, Send, UserRound, Users } from 'lucide-react';
import { Link, useParams } from 'react-router';

import { formatDate } from '@domain';

import { rupees } from '../data/split';
import {
  debtPosition,
  toPeople,
  useDebts,
  useGroups,
  useMe,
  type PersonView,
} from '../data/groups';
import { remind } from '../data/share';
import { Page } from '../ui/page';
import { Avatar, Button, Empty, IconTile, Item, Loading, Money, Section } from '../ui/parts';

const direction = (total: number) => (total > 0 ? 'owes you' : total < 0 ? 'you owe' : undefined);

const balance = (total: number) =>
  total === 0 ? <span className="small muted">settled</span> : <Money paise={total} tone />;

export function PeopleRows({ people }: { people: readonly PersonView[] }) {
  return (
    <div className="card">
      {people.map(({ id, name, total, groups }) => (
        <Item
          key={id}
          start={<Avatar id={id} name={name} />}
          title={name}
          detail={groups.map(({ view }) => view.group.name).join(', ') || 'Personal'}
          end={balance(total)}
          endDetail={direction(total)}
          to={`/people/${id}`}
        />
      ))}
    </div>
  );
}

function usePeople() {
  const { uid } = useMe();
  const groups = useGroups();
  const debts = useDebts();
  return groups === null || debts === null ? null : toPeople(uid, groups, debts);
}

export function People() {
  const people = usePeople();
  return (
    <Page title="People" back="/">
      {people === null ? (
        <Loading />
      ) : people.length === 0 ? (
        <Empty icon={Users} title="Nobody yet">
          People appear here when you share a group with them.
        </Empty>
      ) : (
        <PeopleRows people={people} />
      )}
    </Page>
  );
}

function Person({ person }: { person: PersonView }) {
  const { uid } = useMe();
  const { id, name, total } = person;
  const shared = person.groups.some(({ view }) => view.active.some((member) => member.id === id));

  return (
    <div className="stack loose">
      <div className="center stack" style={{ justifyItems: 'center', gap: 4 }}>
        <Avatar id={id} name={name} size={72} />
        <p className="heading">{name}</p>
        <p className="muted small">
          {total > 0 ? 'owes you' : total < 0 ? 'you owe' : 'you are settled up'}
        </p>
        {total !== 0 && (
          <p className="display">
            <Money paise={total} tone />
          </p>
        )}
        {total > 0 && (
          <Button
            look="soft"
            small
            icon={Send}
            onClick={() => void remind(name, total, 'our bills')}
          >
            Send a reminder
          </Button>
        )}
      </div>

      {person.groups.length > 0 && (
        <Section title="In groups">
          <div className="card">
            {person.groups.map(({ view, amount }) => (
              <Item
                key={view.id}
                start={<Avatar id={view.id} name={view.group.name} />}
                title={view.group.name}
                detail={amount === 0 ? 'Settled' : `${direction(amount) ?? ''} · tap to settle`}
                end={balance(amount)}
                to={
                  amount === 0
                    ? `/groups/${view.id}`
                    : `/groups/${view.id}/settle?payer=${amount > 0 ? id : uid}&payee=${amount > 0 ? uid : id}`
                }
              />
            ))}
          </div>
        </Section>
      )}

      <Section
        title="Just between you two"
        action={
          shared ? (
            <Link className="small strong owed" to={`/debts/new?person=${id}`}>
              Add
            </Link>
          ) : undefined
        }
      >
        {person.debts.length === 0 ? (
          <div className="card">
            <Item
              start={<IconTile icon={HandCoins} />}
              title="No loans or personal bills"
              detail="Money between only the two of you"
              to={shared ? `/debts/new?person=${id}` : undefined}
              chevron={shared}
            />
          </div>
        ) : (
          <div className="card">
            {person.debts.map((debt) => {
              const left = debtPosition(debt, uid);
              return (
                <Item
                  key={debt.id}
                  start={<IconTile icon={HandCoins} hue="#b98900" />}
                  title={debt.description}
                  detail={`${formatDate(debt.occurredOn)} · ${rupees(debt.principal)} · ${debt.status}`}
                  end={balance(left)}
                  endDetail={direction(left)}
                  to={`/debts/${debt.id}`}
                />
              );
            })}
          </div>
        )}
      </Section>
    </div>
  );
}

export function PersonPage() {
  const { personId = '' } = useParams();
  const people = usePeople();
  const person = people?.find(({ id }) => id === personId);
  return (
    <Page title={person?.name ?? 'Person'} back="/people" head={false}>
      {people === null ? (
        <Loading />
      ) : person ? (
        <Person person={person} />
      ) : (
        <Empty icon={UserRound} title="Nothing shared with this person" />
      )}
    </Page>
  );
}

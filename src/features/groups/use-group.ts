import { useLocalSearchParams } from 'expo-router';

import { isAllowed, type ActionId } from '@/domain/policies/matrix';
import type { Group } from '@/domain/records';
import { myState } from '@/domain/views';
import { useSnapshot } from '@/features/data/data-context';

/** The group of the current route, or null when this person cannot see it (any more). */
export function useGroup(id?: string) {
  const params = useLocalSearchParams<{ id: string }>();
  const snapshot = useSnapshot();
  const group: Group | undefined = snapshot.groups.find((g) => g.id === (id ?? params.id));
  if (group === undefined) return null;
  const state = myState(snapshot, group.id);
  return {
    group,
    snapshot,
    me: snapshot.me ?? '',
    can: (action: ActionId, conditionMet = true) =>
      isAllowed(action, state, { archived: group.status === 'archived', conditionMet }),
  };
}

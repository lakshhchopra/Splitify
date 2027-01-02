import { ACTION_IDS, actionName, ACTOR_STATES, isAllowed, ruleFor, type ActionId } from '../matrix';

const active = { archived: false, conditionMet: true };

test('covers A1 to A27 in order, each with its own name', () => {
  expect(ACTION_IDS).toEqual(Array.from({ length: 27 }, (_, index) => `A${index + 1}`));
  expect(new Set(ACTION_IDS.map(actionName)).size).toBe(27);
});

test('signed-out people can do nothing, and nobody can delete a group', () => {
  expect(ACTION_IDS.some((action) => isAllowed(action, 'signed_out', active))).toBe(false);
  expect(ACTOR_STATES.some((state) => isAllowed('A22', state, active))).toBe(false);
});

test.each<ActionId>(['A13', 'A17', 'A18', 'A19', 'A20'])('only the owner may do %s', (action) => {
  expect(ACTOR_STATES.filter((state) => isAllowed(action, state, active))).toEqual(['owner']);
});

test('people outside the group cannot read it', () => {
  for (const state of ['pending', 'former', 'non_member'] as const) {
    expect(isAllowed('A1', state, active)).toBe(false);
  }
});

test('a conditional rule follows its condition', () => {
  expect(ruleFor('A5', 'member')).toBe('C1');
  expect(isAllowed('A5', 'member', active)).toBe(true);
  expect(isAllowed('A5', 'member', { archived: false, conditionMet: false })).toBe(false);
});

test('an archived group allows only the listed actions', () => {
  const allowed = ACTION_IDS.filter((action) =>
    ACTOR_STATES.some((state) => isAllowed(action, state, { archived: true, conditionMet: true })),
  );
  expect(allowed).toEqual(['A2', 'A13', 'A21', 'A23', 'A24', 'A26', 'A27']);
});

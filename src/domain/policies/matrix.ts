/**
 * The permission matrix of specification 7.2. This table is the single source: the app reads it to
 * hide controls, and the database tests will read it to check that the server enforces it.
 * Hiding a control is never the enforcement. Every rule is checked again on the server.
 */
export const ACTOR_STATES = [
  'owner',
  'admin',
  'member',
  'pending',
  'former',
  'non_member',
  'signed_out',
] as const;
export type ActorState = (typeof ACTOR_STATES)[number];

/** `Y` allowed, `N` denied, `C…` allowed only if the footnote's condition holds. */
export type Rule = 'Y' | 'N' | 'C1' | 'C2' | 'C4' | 'C5' | 'C6' | 'C7';

type Row = readonly [string, Rule, Rule, Rule, Rule, Rule, Rule, Rule];

const ROWS = {
  //                             name                        O     A     M     P     F     N     S
  A1: ['read_group', 'Y', 'Y', 'Y', 'N', 'N', 'N', 'N'],
  A2: ['read_archived_group', 'Y', 'Y', 'Y', 'N', 'N', 'N', 'N'],
  A3: ['create_record', 'Y', 'Y', 'Y', 'N', 'N', 'N', 'N'],
  A4: ['manage_recurring_template', 'Y', 'Y', 'N', 'N', 'N', 'N', 'N'],
  A5: ['revise_own_expense', 'C1', 'C1', 'C1', 'N', 'N', 'N', 'N'],
  A6: ['reverse_own_expense', 'C1', 'C1', 'C1', 'N', 'N', 'N', 'N'],
  A7: ['moderate_others_expense', 'Y', 'C2', 'N', 'N', 'N', 'N', 'N'],
  A8: ['reverse_any_settlement', 'Y', 'Y', 'N', 'N', 'N', 'N', 'N'],
  A9: ['reverse_own_settlement', 'C6', 'C6', 'C6', 'N', 'C6', 'N', 'N'],
  A10: ['delete_own_attachment', 'Y', 'Y', 'Y', 'N', 'N', 'N', 'N'],
  A11: ['delete_others_attachment', 'Y', 'C2', 'N', 'N', 'N', 'N', 'N'],
  A12: ['edit_group_settings', 'Y', 'Y', 'N', 'N', 'N', 'N', 'N'],
  A13: ['archive_group', 'Y', 'N', 'N', 'N', 'N', 'N', 'N'],
  A14: ['manage_invitations', 'Y', 'Y', 'N', 'N', 'N', 'N', 'N'],
  A15: ['decide_join_request', 'Y', 'Y', 'N', 'N', 'N', 'N', 'N'],
  A16: ['remove_member', 'Y', 'Y', 'N', 'N', 'N', 'N', 'N'],
  A17: ['remove_admin', 'Y', 'N', 'N', 'N', 'N', 'N', 'N'],
  A18: ['promote_to_admin', 'Y', 'N', 'N', 'N', 'N', 'N', 'N'],
  A19: ['demote_admin', 'Y', 'N', 'N', 'N', 'N', 'N', 'N'],
  A20: ['transfer_ownership', 'Y', 'N', 'N', 'N', 'N', 'N', 'N'],
  A21: ['leave_group', 'C4', 'C4', 'C4', 'N', 'N', 'N', 'N'],
  A22: ['delete_group', 'N', 'N', 'N', 'N', 'N', 'N', 'N'],
  A23: ['view_audit_log', 'Y', 'Y', 'N', 'N', 'N', 'N', 'N'],
  A24: ['export_data', 'Y', 'Y', 'Y', 'N', 'N', 'N', 'N'],
  A25: ['redeem_invitation', 'N', 'N', 'N', 'N', 'C7', 'C7', 'N'],
  A26: ['read_final_statement', 'N', 'N', 'N', 'N', 'Y', 'N', 'N'],
  A27: ['delete_account', 'C5', 'C5', 'C5', 'C5', 'C5', 'C5', 'N'],
} as const satisfies Record<string, Row>;

export type ActionId = keyof typeof ROWS;
export const ACTION_IDS = Object.keys(ROWS) as ActionId[];

const ALLOWED_WHEN_ARCHIVED: ReadonlySet<ActionId> = new Set<ActionId>([
  'A2',
  'A13',
  'A21',
  'A23',
  'A24',
  'A26',
  'A27',
]);

export function actionName(action: ActionId): string {
  return ROWS[action][0];
}

export function ruleFor(action: ActionId, state: ActorState): Rule {
  const row: Row = ROWS[action];
  return row[ACTOR_STATES.indexOf(state) + 1] as Rule;
}

/** Whether to offer a control. `conditionMet` answers the footnote when the rule is conditional. */
export function isAllowed(
  action: ActionId,
  state: ActorState,
  context: { readonly archived: boolean; readonly conditionMet: boolean },
): boolean {
  if (context.archived && !ALLOWED_WHEN_ARCHIVED.has(action)) return false;
  const rule = ruleFor(action, state);
  if (rule === 'Y') return true;
  if (rule === 'N') return false;
  return context.conditionMet;
}

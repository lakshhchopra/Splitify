import type { Replica } from '@/data/local/replica';
import { RemoteError, type Payload, type RemoteApi } from '@/data/remote/remote-api';
import { hasDueBill, toIsoDate } from '@/domain/dates';
import type { Overview, Snapshot } from '@/domain/records';

export type SyncPhase = 'idle' | 'syncing' | 'offline' | 'session' | 'error';

export interface DataState {
  /** Null until the local copy has been read. */
  readonly snapshot: Snapshot | null;
  readonly phase: SyncPhase;
  readonly lastSyncedAt: number | null;
}

interface SyncDependencies {
  readonly replica: Replica;
  readonly remote: RemoteApi;
  readonly newId: () => string;
}

/** Commands that wait on the phone when there is no connection. All others need one. */
const QUEUED_COMMANDS: ReadonlySet<string> = new Set([
  'create_expense',
  'record_settlement',
  'create_debt',
  'record_repayment',
  'add_comment',
  'confirm_occurrence',
]);

/**
 * Keeps the local copy equal to the server. Every screen reads the snapshot and nothing else.
 * A sync sends waiting writes first, and then pulls what changed in each group.
 */
export class SyncEngine {
  private state: DataState = { snapshot: null, phase: 'idle', lastSyncedAt: null };
  private readonly listeners = new Set<() => void>();
  private running: Promise<void> | null = null;
  private again = false;
  private stopped = false;

  constructor(private readonly deps: SyncDependencies) {}

  readonly getState = (): DataState => this.state;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  async load(): Promise<void> {
    this.setState(await this.deps.replica.load());
  }

  /** Ends all work, so that the database can be closed. */
  async stop(): Promise<void> {
    this.stopped = true;
    await this.running;
  }

  /**
   * Runs a command. Queued commands return at once and are sent in the background, and a refusal
   * then appears in the snapshot's outbox. Other commands throw a RemoteError when they fail.
   */
  async run(type: string, payload: Payload, opId = this.deps.newId()): Promise<Payload> {
    if (QUEUED_COMMANDS.has(type)) {
      const me = this.state.snapshot?.me;
      if (!me) throw new RemoteError('rejected', 'NO_ACCOUNT');
      const groupId = typeof payload.group_id === 'string' ? payload.group_id : null;
      await this.deps.replica.enqueue({ opId, type, groupId, payload }, me);
      await this.load();
      void this.sync();
      return {};
    }
    const result = await this.deps.remote.execute(opId, type, payload);
    await this.sync();
    return result;
  }

  async discard(opId: string): Promise<void> {
    await this.deps.replica.discard(opId);
    await this.load();
  }

  /** Never throws: problems appear as the phase. A call during a sync starts one more after it. */
  sync(): Promise<void> {
    if (this.stopped) return Promise.resolve();
    if (this.running !== null) {
      this.again = true;
      return this.running;
    }
    this.running = this.syncUntilDone().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private async syncUntilDone(): Promise<void> {
    this.setState({ phase: 'syncing' });
    let phase: SyncPhase = 'idle';
    try {
      do {
        this.again = false;
        await this.syncOnce();
      } while (this.again && !this.stopped);
    } catch (error) {
      if (!(error instanceof RemoteError)) phase = 'error';
      else
        phase = { network: 'offline', session: 'session', rejected: 'error' }[
          error.kind
        ] as SyncPhase;
    }
    if (this.stopped) return;
    try {
      this.setState({ ...(await this.deps.replica.load()), phase });
    } catch {
      this.setState({ phase: 'error' });
    }
  }

  private async syncOnce(): Promise<void> {
    const { replica, remote } = this.deps;
    const startedAt = Date.now();
    await this.sendOutbox();

    const overview = await remote.pullOverview();
    await this.pullGroups(overview);
    await this.createDueBills();
    await replica.saveOverview(overview);

    const { snapshot } = await replica.load();
    const confirmed = snapshot.outbox.filter(
      (i) => i.state === 'acked' && i.createdAt <= startedAt,
    );
    await replica.finishSync(
      Date.now(),
      confirmed.map(({ opId }) => opId),
    );
  }

  private async sendOutbox(): Promise<void> {
    const { snapshot } = await this.deps.replica.load();
    for (const item of snapshot.outbox) {
      if (item.state !== 'pending') continue;
      try {
        await this.deps.remote.execute(item.opId, item.type, item.payload);
        await this.deps.replica.setOutboxState(item.opId, 'acked');
      } catch (error) {
        if (!(error instanceof RemoteError) || error.kind !== 'rejected') throw error;
        await this.deps.replica.setOutboxState(item.opId, 'rejected', error);
      }
    }
  }

  private async pullGroups(overview: Overview): Promise<void> {
    const { snapshot } = await this.deps.replica.load();
    const local = new Map(snapshot.groups.map((group) => [group.id, group.change_seq]));
    for (const { id, change_seq: latest } of overview.groups) {
      const known = local.get(id);
      local.delete(id);
      if (known !== latest)
        await this.pullGroup(id, known !== undefined && known < latest ? known : 0);
    }
    // The person has left these groups or was removed from them.
    for (const id of local.keys()) await this.deps.replica.purgeGroup(id);
  }

  private async pullGroup(id: string, after: number): Promise<void> {
    const changes = await this.deps.remote.pullGroup(id, after);
    if (changes === null) await this.deps.replica.purgeGroup(id);
    else await this.deps.replica.applyGroup(changes, after === 0);
  }

  private async createDueBills(): Promise<void> {
    const { snapshot } = await this.deps.replica.load();
    const today = toIsoDate(Date.now());
    for (const group of snapshot.groups) {
      if (group.status !== 'active') continue;
      const due = snapshot.templates.some(
        (t) => t.group_id === group.id && hasDueBill(t, snapshot.occurrences, today),
      );
      if (!due) continue;
      await this.deps.remote.execute(this.deps.newId(), 'generate_bills', { group_id: group.id });
      await this.pullGroup(group.id, group.change_seq);
    }
  }

  private setState(change: Partial<DataState>): void {
    this.state = { ...this.state, ...change };
    for (const listener of this.listeners) listener();
  }
}

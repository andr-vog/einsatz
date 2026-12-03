import { ValidationError } from "@/server/validation";
import { createFetchBudget, type FetchBudget } from "./fetch-budget";

export const KML_QUOTA_EXHAUSTED =
  "Zu viele KML-Abrufe. Bitte in einigen Minuten erneut versuchen.";

interface UserState {
  /** Zeitpunkt und Anzahl der abgerufenen Adressen je Laden im Fenster. */
  fetched: { at: number; addresses: number }[];
  /** Das zuletzt eingereihte Laden; das nächste beginnt erst danach. */
  tail: Promise<unknown>;
  pending: number;
}

/**
 * Begrenzt, wie viele fremde Adressen ein Nutzer über KML-Ebenen abrufen
 * lässt: je Zeitfenster höchstens `maxAddresses`, und seine Ladevorgänge laufen
 * nacheinander. So taugt der Server nicht als Relais für viele Anfragen. Ein
 * Laden beginnt nur, solange das Fenster noch Adressen übrig hat, und bekommt
 * dann sein übliches Budget; gezählt wird, was es tatsächlich abgerufen hat.
 * In-Process wie das Login-Limit.
 */
export class KmlFetchQuota {
  private readonly users = new Map<string, UserState>();

  constructor(
    private readonly maxAddresses = 100,
    private readonly windowMs = 10 * 60 * 1000,
    private readonly now: () => number = Date.now,
  ) {}

  /** Anzahl verfolgter Nutzer – Beobachtungspunkt für die Speichergröße. */
  get trackedUserCount(): number {
    return this.users.size;
  }

  run<T>(
    userId: string,
    load: (budget: FetchBudget) => Promise<T>,
  ): Promise<T> {
    this.sweep();
    const state = this.users.get(userId) ?? {
      fetched: [],
      tail: Promise.resolve(),
      pending: 0,
    };
    this.users.set(userId, state);
    state.pending++;
    const result = state.tail.then(() => this.loadWithin(state, load));
    state.tail = result.catch(() => {});
    return result.finally(() => {
      state.pending--;
      this.forgetIfIdle(userId, state);
    });
  }

  private async loadWithin<T>(
    state: UserState,
    load: (budget: FetchBudget) => Promise<T>,
  ): Promise<T> {
    this.dropExpired(state);
    const used = state.fetched.reduce((sum, f) => sum + f.addresses, 0);
    if (used >= this.maxAddresses) {
      throw new ValidationError(KML_QUOTA_EXHAUSTED);
    }
    const budget = createFetchBudget();
    const before = budget.addressesLeft;
    try {
      return await load(budget);
    } finally {
      const addresses = before - budget.addressesLeft;
      if (addresses > 0) state.fetched.push({ at: this.now(), addresses });
    }
  }

  private dropExpired(state: UserState): void {
    const cutoff = this.now() - this.windowMs;
    state.fetched = state.fetched.filter((f) => f.at > cutoff);
  }

  private forgetIfIdle(userId: string, state: UserState): void {
    this.dropExpired(state);
    if (state.pending === 0 && state.fetched.length === 0) {
      this.users.delete(userId);
    }
  }

  private sweep(): void {
    for (const [userId, state] of this.users) this.forgetIfIdle(userId, state);
  }
}

const globalForQuota = globalThis as unknown as {
  einsatzKmlFetchQuota?: KmlFetchQuota;
};

globalForQuota.einsatzKmlFetchQuota ??= new KmlFetchQuota();
/** Der prozessweite Zähler, stabil über HMR hinweg. */
export const kmlFetchQuota = globalForQuota.einsatzKmlFetchQuota;

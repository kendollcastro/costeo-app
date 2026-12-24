/**
 * Ritmo de consultas a Invu. La key permite 30 por minuto (y 3 por segundo).
 * Sin APIs de Deno, para poder probarlo.
 */
export interface PacerOptions {
    /** Tiempo mínimo entre una consulta y la siguiente. */
    minGapMs: number;
    /** Espera total permitida por HTTP 429; evita que la función se quede sin tiempo. */
    waitBudgetMs?: number;
    sleep: (ms: number) => Promise<void>;
    now?: () => number;
}

const DEFAULT_WAIT_MS = 20_000;

export class InvuPacer {
    private last: number;
    private budget: number;
    private readonly options: PacerOptions;
    private readonly now: () => number;

    constructor(options: PacerOptions) {
        this.options = options;
        this.now = options.now ?? Date.now;
        this.budget = options.waitBudgetMs ?? 65_000;
        // La primera consulta también espera: la llamada anterior pudo terminar recién.
        this.last = this.now();
    }

    async beforeRequest(): Promise<void> {
        const wait = this.last + this.options.minGapMs - this.now();
        if (wait > 0) await this.options.sleep(wait);
        this.last = this.now();
    }

    /** Espera tras un 429. Devuelve false si ya no queda tiempo para esperar. */
    async afterRateLimit(retryAfter: string | null): Promise<boolean> {
        const seconds = Number(retryAfter);
        const wait = retryAfter && Number.isFinite(seconds) && seconds > 0
            ? (seconds + 1) * 1000
            : DEFAULT_WAIT_MS;
        if (wait > this.budget) return false;
        this.budget -= wait;
        await this.options.sleep(wait);
        return true;
    }
}

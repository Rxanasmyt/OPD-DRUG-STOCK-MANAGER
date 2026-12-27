/** Saves under way, and when the last one ended. The recalculation that follows a HOSxP deduction rewrites some 250 drugs in one go; a count saved in that second is
 * refused by the database and has to be sent again — and counting is exactly what the result screen asks for next (real-size test: the last of ten
 * counts was still waiting after 19 seconds; now all are in after 8). It therefore waits for a pause. Closed before that? The nightly job works out the same figures. */
export class SaveWatch {
  private open = 0;
  private last = 0;
  async track<T>(save: Promise<T>): Promise<T> { this.open++; try { return await save; } finally { this.open--; this.last = Date.now(); } }
  /** Resolves once nothing has been saved for `pause` ms, after `most` ms at the latest. */
  async quiet(pause: number, most = 5 * 60000): Promise<void> {
    const end = Date.now() + most;
    while (Date.now() < end && (this.open > 0 || Date.now() - this.last < pause)) await new Promise((r) => setTimeout(r, Math.min(1000, pause)));
  }
}
/** Longer than one drug takes on a shelf walk. */
export const QUIET_MS = import.meta.env.MODE === 'test' ? 0 : 25000;

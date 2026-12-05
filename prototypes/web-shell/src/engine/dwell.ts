/**
 * Activation by dwell while dragging over the pager.
 *
 * Rules (all deliberate, all tested):
 *  - A target activates once, after `delay` ms of continuous hover.
 *  - It never repeats while the pointer stays on it: another page needs a new entry.
 *  - After any activation the gate is locked for `cooldown` ms, so a quick wander across
 *    the arrows cannot chain several pages.
 *  - Leaving the target cancels the pending activation.
 */
export const DWELL_DELAY = 650;
export const DWELL_COOLDOWN = 450;

export class DwellGate {
  private key: string | null = null;
  private since = 0;
  private fired = false;
  private lockedUntil = 0;

  readonly delay: number;
  readonly cooldown: number;

  constructor(delay = DWELL_DELAY, cooldown = DWELL_COOLDOWN) {
    this.delay = delay;
    this.cooldown = cooldown;
  }

  /** Pointer is over `key`. Entering a different target restarts the countdown. */
  enter(key: string, now: number) {
    if (this.key === key) return;
    this.key = key;
    this.since = Math.max(now, this.lockedUntil);
    this.fired = false;
  }

  leave() {
    this.key = null;
    this.fired = false;
  }

  /** Returns the target to activate if it is due, at most once per entry. */
  poll(now: number): string | null {
    if (this.key === null || this.fired || now < this.lockedUntil || now - this.since < this.delay) return null;
    this.fired = true;
    this.lockedUntil = now + this.cooldown;
    return this.key;
  }

  /** Milliseconds until the pending target is due, or null when nothing is pending. */
  remaining(now: number): number | null {
    if (this.key === null || this.fired) return null;
    return Math.max(0, this.since + this.delay - now, this.lockedUntil - now);
  }
}

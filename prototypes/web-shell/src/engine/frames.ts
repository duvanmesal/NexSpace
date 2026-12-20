/**
 * ADR-035 · Animations have their own pace, not the screen's. Presenting a frame costs the same whatever it draws, so on a
 * 243 Hz monitor a loop on requestAnimationFrame alone spent eight times what the same movement needs at 30 a second.
 */
export interface Pacer {
  /** Asks for the next frame, at most `fps` a second. A request already waiting is kept. */
  next(draw: (ms: number) => void, fps: number): void;
  cancel(): void;
  readonly waiting: boolean;
}

/** When the next frame is due: one step after the last one, or now after a pause (never a burst to catch up). */
export const dueAt = (last: number, now: number, fps: number) => Math.max(now, last + 1000 / fps);

/** Share of the way covered in `dt` seconds by something that covers `k` of it every 1/120 s: the same at any pace. */
export const along = (k: number, dt: number) => 1 - (1 - k) ** (dt * 120);

export function pacer(): Pacer {
  let due = -Infinity, timer = 0, raf = 0;
  return {
    next(draw, fps) {
      if (timer || raf) return;
      const now = performance.now();
      due = dueAt(due, now, fps);
      const ask = () => {
        timer = 0;
        raf = requestAnimationFrame((ms) => {
          raf = 0;
          draw(ms);
        });
      };
      // A little early: the frame itself waits for the screen.
      const wait = due - now - 2;
      if (wait > 1) timer = window.setTimeout(ask, wait);
      else ask();
    },
    cancel() {
      clearTimeout(timer);
      cancelAnimationFrame(raf);
      timer = raf = 0;
    },
    get waiting() {
      return !!(timer || raf);
    },
  };
}

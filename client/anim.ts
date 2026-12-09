// Spielt Schuss-Animationen (Frame-Listen aus der Physik) nacheinander ab.
import { SimEvent } from '../shared/physics';
import { Cork, SLOWMO_RATE, ShotAnimation } from '../shared/types';
import { sfx } from './sound';

/** Geräusche passend zur Animation abspielen. */
function playEvent(e: SimEvent) {
  if (e.type === 'cork') sfx.clack(e.v);
  else if (e.type === 'bottle') sfx.clink(e.v);
  else if (e.type === 'goal') sfx.goal();
  else sfx.off();
}

export class Animator {
  private queue: ShotAnimation[] = [];
  private current: { anim: ShotAnimation; start: number; heard: number; replay: boolean } | null = null;
  /** Geräusche an/aus (z. B. stumm beim Zurückspulen). */
  sounds = true;
  /** Wird aufgerufen, sobald alle Animationen fertig sind. */
  onIdle: (() => void) | null = null;
  /** Wird aufgerufen, wenn eine Zeitlupe beginnt. */
  onReplay: ((label: string) => void) | null = null;

  /** Beschriftung der laufenden Zeitlupe (sonst null). */
  get replayLabel(): string | null {
    return this.current?.replay ? this.current.anim.replay?.label ?? null : null;
  }

  push(a: ShotAnimation) {
    this.queue.push(a);
  }
  get busy() {
    return !!this.current || this.queue.length > 0;
  }
  clear() {
    this.queue = [];
    this.current = null;
  }

  /** Korkenpositionen für diesen Frame. */
  apply(now: number, corks: Cork[]): { corks: Cork[]; hidden: Set<string>; active: boolean; flips?: Map<string, number> } {
    if (!this.current && this.queue.length) {
      this.current = { anim: this.queue.shift()!, start: now, heard: -1, replay: false };
      if (this.sounds) {
        // Stärke grob aus der ersten Bewegung (der Schütze bewegt sich als Einziger)
        const [f0, f2] = [this.current.anim.frames[0], this.current.anim.frames[2]];
        let move = 0;
        if (f0 && f2) for (let k = 0; k + 1 < f0.length; k += 2) {
          const d = Math.hypot((f2[k] ?? NaN) - (f0[k] ?? NaN), (f2[k + 1] ?? NaN) - (f0[k + 1] ?? NaN));
          if (Number.isFinite(d)) move = Math.max(move, d);
        }
        sfx.flick(Math.min(1, move / 40));
      }
    }
    const hidden = new Set<string>();
    if (!this.current) return { corks, hidden, active: false };
    const { anim, start } = this.current;
    const rp = this.current.replay ? anim.replay! : null;
    // Zeitlupe: dieselben Frames, nur langsamer und ohne Geräusche
    const i = rp ? rp.from + Math.floor(((now - start) / 1000) * 60 * SLOWMO_RATE) : Math.floor(((now - start) / 1000) * 60);
    const fr = anim.frames[Math.min(i, rp ? rp.to : anim.frames.length - 1)];
    // Flip-Korken: überschlägt sich dreimal, landet dann wieder richtig herum
    let flips: Map<string, number> | undefined;
    if (anim.flip && i >= 0 && i < anim.flip.frames) flips = new Map([[anim.flip.id, (i / anim.flip.frames) * Math.PI * 6]]);
    if (this.sounds && anim.events && !rp) {
      for (const e of anim.events) if (e.f > this.current.heard && e.f <= i) playEvent(e);
    }
    if (!rp) this.current.heard = Math.max(this.current.heard, i);
    const out = corks.map((k) => {
      const j = anim.ids.indexOf(k.id);
      if (j < 0) return k;
      const x = fr[j * 2], y = fr[j * 2 + 1];
      if (x == null || y == null || Number.isNaN(x) || Number.isNaN(y)) {
        hidden.add(k.id);
        return k;
      }
      // Solange die Animation eine Position hat, wird der Korken gezeigt – auch wenn er am Ende
      // vom Tisch fliegt und der Stand schon „weg“ sagt (z. B. beim Üben oder bei vollem Schuss).
      return { ...k, x, y, onTable: true };
    });
    if (rp ? i >= rp.to + 6 : i >= anim.frames.length + 20) {
      if (!rp && anim.replay && anim.replay.to > anim.replay.from) {
        this.current = { anim, start: now, heard: anim.frames.length, replay: true };
        this.onReplay?.(anim.replay.label);
      } else {
        this.current = null;
        if (!this.queue.length) this.onIdle?.();
      }
    }
    return { corks: out, hidden, active: true, flips };
  }
}

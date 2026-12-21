/** 턴 제한 시간. 포탄 비행 중이나 백그라운드에서는 멈춰 둔다. */
export class TurnTimer {
  remaining: number;
  paused = false;

  constructor(private readonly seconds: number) {
    this.remaining = seconds;
  }

  reset(): void {
    this.remaining = this.seconds;
    this.paused = false;
  }

  pause(): void {
    this.paused = true;
  }

  resume(): void {
    this.paused = false;
  }

  /** 이번 tick에 0이 되었으면 true (한 번만) */
  tick(dtSec: number): boolean {
    if (this.paused || this.remaining <= 0) return false;
    this.remaining = Math.max(0, this.remaining - dtSec);
    return this.remaining === 0;
  }
}

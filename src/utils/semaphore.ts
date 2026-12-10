import { AppError } from '../types.js';

/** Limits concurrent execution of resource-heavy tasks such as FFmpeg muxing. */
export class ConcurrencyLimiter {
  private active = 0;
  private readonly queue: Array<() => void> = [];
  private readonly maxConcurrent: number;
  private readonly maxQueued: number;

  constructor(maxConcurrent = 2, maxQueued = 6) {
    this.maxConcurrent = maxConcurrent;
    this.maxQueued = maxQueued;
  }

  async run<T>(task: () => Promise<T>): Promise<T> {
    if (this.active >= this.maxConcurrent) {
      if (this.queue.length >= this.maxQueued) {
        throw new AppError(
          'Hệ thống đang bận ghép video Full HD cho người dùng khác. Vui lòng thử lại sau vài giây.',
          503,
          'MUX_BUSY'
        );
      }

      await new Promise<void>((resolve) => {
        this.queue.push(resolve);
      });
    }

    this.active += 1;
    try {
      return await task();
    } finally {
      this.active -= 1;
      const next = this.queue.shift();
      if (next) next();
    }
  }
}

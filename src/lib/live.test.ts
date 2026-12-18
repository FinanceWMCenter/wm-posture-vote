import { describe, expect, it, vi } from 'vitest';
import { createFrameCoalescer } from './live';

function manualFrames() {
  const queue: (() => void)[] = [];
  return {
    schedule: (cb: () => void) => void queue.push(cb),
    flush: () => queue.splice(0).forEach((cb) => cb()),
    pending: () => queue.length,
  };
}

describe('createFrameCoalescer', () => {
  it('burst 200 update dalam satu frame → 1 render dengan nilai terakhir', () => {
    const f = manualFrames();
    const apply = vi.fn();
    const c = createFrameCoalescer<number>(apply, f.schedule);
    for (let i = 1; i <= 200; i++) c.push(i);
    expect(f.pending()).toBe(1);
    expect(apply).not.toHaveBeenCalled();
    f.flush();
    expect(apply).toHaveBeenCalledTimes(1);
    expect(apply).toHaveBeenCalledWith(200);
  });

  it('update setelah frame dijadwalkan ulang', () => {
    const f = manualFrames();
    const apply = vi.fn();
    const c = createFrameCoalescer<string>(apply, f.schedule);
    c.push('a');
    f.flush();
    c.push('b');
    c.push('c');
    f.flush();
    expect(apply.mock.calls.map((x) => x[0])).toEqual(['a', 'c']);
  });

  it('frame tanpa nilai baru tidak memanggil apply', () => {
    const f = manualFrames();
    const apply = vi.fn();
    createFrameCoalescer<number>(apply, f.schedule);
    f.flush();
    expect(apply).not.toHaveBeenCalled();
  });
});

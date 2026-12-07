import { ThrottlerStorageResiliente } from './throttler-storage';

function redisFalso(impl: () => Promise<any>) {
  return {
    redis: { on: jest.fn() },
    increment: jest.fn(impl),
    onModuleDestroy: jest.fn(),
  } as any;
}

describe('ThrottlerStorageResiliente (WP-4.5)', () => {
  it('usa Redis cuando responde', async () => {
    const rec = {
      totalHits: 7,
      timeToExpire: 10,
      isBlocked: false,
      timeToBlockExpire: 0,
    };
    const r = redisFalso(async () => rec);
    const s = new ThrottlerStorageResiliente(r);
    await expect(s.increment('k', 60000, 100, 0, 'default')).resolves.toBe(rec);
    expect(s.getFallos()).toBe(0);
    s.onModuleDestroy();
  });

  it('cae a memoria si Redis falla (no responde 500)', async () => {
    const r = redisFalso(async () => {
      throw new Error('ECONNREFUSED');
    });
    const s = new ThrottlerStorageResiliente(r);
    const a = await s.increment('k', 60000, 2, 0, 'default');
    const b = await s.increment('k', 60000, 2, 0, 'default');
    expect(a.totalHits).toBe(1);
    expect(b.totalHits).toBe(2);
    expect(s.getFallos()).toBe(2);
    s.onModuleDestroy();
  });
});

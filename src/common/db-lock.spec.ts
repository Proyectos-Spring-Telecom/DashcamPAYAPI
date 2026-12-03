import { conLockDistribuido } from './db-lock';

function dsFalso(obtiene: boolean) {
  const query = jest.fn(async (sql: string) =>
    sql.startsWith('SELECT GET_LOCK') ? [{ ok: obtiene ? 1 : 0 }] : [{}],
  );
  const qr = { connect: jest.fn(), release: jest.fn(), query };
  return { ds: { createQueryRunner: () => qr } as any, qr };
}

describe('conLockDistribuido (WP-4.5)', () => {
  it('ejecuta y libera cuando obtiene el lock', async () => {
    const { ds, qr } = dsFalso(true);
    const fn = jest.fn(async () => undefined);
    await expect(conLockDistribuido(ds, 'job:x', fn)).resolves.toBe(true);
    expect(fn).toHaveBeenCalledTimes(1);
    expect(qr.query).toHaveBeenCalledWith('SELECT RELEASE_LOCK(?)', ['job:x']);
    expect(qr.release).toHaveBeenCalled();
  });

  it('no ejecuta si otra instancia tiene el lock', async () => {
    const { ds, qr } = dsFalso(false);
    const fn = jest.fn(async () => undefined);
    await expect(conLockDistribuido(ds, 'job:x', fn)).resolves.toBe(false);
    expect(fn).not.toHaveBeenCalled();
    expect(qr.release).toHaveBeenCalled();
  });

  it('libera el lock aunque fn falle', async () => {
    const { ds, qr } = dsFalso(true);
    await expect(
      conLockDistribuido(ds, 'job:x', async () => {
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect(qr.query).toHaveBeenCalledWith('SELECT RELEASE_LOCK(?)', ['job:x']);
  });

  it('rechaza nombres inválidos', async () => {
    const { ds } = dsFalso(true);
    await expect(
      conLockDistribuido(ds, "x'; DROP", async () => undefined),
    ).rejects.toThrow();
  });
});

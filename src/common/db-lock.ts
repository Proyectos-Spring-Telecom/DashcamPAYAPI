import { DataSource } from 'typeorm';

/**
 * WP-4.5 (remediación V3): lock distribuido con GET_LOCK de MySQL para que un
 * job programado corra en UNA sola instancia aunque haya varias réplicas.
 *
 * GET_LOCK es por conexión: se toma y se libera en el mismo QueryRunner
 * dedicado. Si la conexión se pierde, MySQL libera el lock solo.
 *
 * @returns true si se ejecutó `fn`; false si otra instancia tiene el lock.
 */
export async function conLockDistribuido(
  ds: DataSource,
  nombre: string,
  fn: () => Promise<void>,
): Promise<boolean> {
  if (!/^[A-Za-z0-9_.:-]{1,64}$/.test(nombre)) {
    throw new Error('Nombre de lock inválido');
  }
  const qr = ds.createQueryRunner();
  await qr.connect();
  try {
    const rows: Array<{ ok: number | string | null }> = await qr.query(
      'SELECT GET_LOCK(?, 0) AS ok',
      [nombre],
    );
    if (Number(rows?.[0]?.ok) !== 1) return false;
    try {
      await fn();
    } finally {
      await qr.query('SELECT RELEASE_LOCK(?)', [nombre]);
    }
    return true;
  } finally {
    await qr.release();
  }
}

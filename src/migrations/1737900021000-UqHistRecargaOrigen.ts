import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * WP-3.15b (remediación V3): UNIQUE en
 * HistoricoTransaccionesRecarga.IdTransaccionOrigen, igual que ya existe en
 * HistoricoTransaccionesDebito (UQ_HistoricoTransaccionesDebito_IdTransaccionOrigen).
 *
 * El histórico lo llena el trigger trg_TransRecarga_Insert_ToHistorico (una
 * fila por recarga). Sin la restricción, una re-ejecución manual o una carga
 * duplicada dejaba dos filas para la misma recarga y los reportes que unen por
 * COALESCE(IdTransaccionOrigen, Id) contaban el monto dos veces.
 *
 * Es información financiera: si hay duplicados la migración se DETIENE (no
 * borra). Pre-chequeo: scripts/sql/prechecks/1737900021000-UqHistRecargaOrigen.sql
 */
export class UqHistRecargaOrigen1737900021000 implements MigrationInterface {
  name = 'UqHistRecargaOrigen1737900021000';

  public async up(q: QueryRunner): Promise<void> {
    if (await this.indiceExiste(q)) return;
    const dups: Array<{ n: number | string }> = await q.query(`
      SELECT COUNT(*) AS n FROM (
        SELECT IdTransaccionOrigen
          FROM HistoricoTransaccionesRecarga
         WHERE IdTransaccionOrigen IS NOT NULL
         GROUP BY IdTransaccionOrigen
        HAVING COUNT(*) > 1
      ) d
    `);
    if (Number(dups[0]?.n ?? 0) > 0) {
      throw new Error(
        'HistoricoTransaccionesRecarga tiene IdTransaccionOrigen duplicados; ' +
          'ejecutar el pre-chequeo y depurar manualmente antes de migrar.',
      );
    }
    await q.query(`
      ALTER TABLE HistoricoTransaccionesRecarga
        ADD UNIQUE INDEX UQ_HistoricoTransaccionesRecarga_IdTransaccionOrigen (IdTransaccionOrigen)
    `);
  }

  public async down(q: QueryRunner): Promise<void> {
    if (await this.indiceExiste(q)) {
      await q.query(
        'DROP INDEX UQ_HistoricoTransaccionesRecarga_IdTransaccionOrigen ON HistoricoTransaccionesRecarga',
      );
    }
  }

  private async indiceExiste(q: QueryRunner): Promise<boolean> {
    const rows: Array<{ cnt: number | string }> = await q.query(
      `SELECT COUNT(*) AS cnt FROM information_schema.STATISTICS
        WHERE TABLE_SCHEMA = DATABASE()
          AND TABLE_NAME = 'HistoricoTransaccionesRecarga'
          AND INDEX_NAME = 'UQ_HistoricoTransaccionesRecarga_IdTransaccionOrigen'`,
    );
    return Number(rows[0]?.cnt ?? 0) > 0;
  }
}

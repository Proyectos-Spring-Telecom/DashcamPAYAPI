import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * D3-06 (remediación V3): un contador no puede registrar dos conteos con la
 * misma FechaHora (reintentos duplicados). UNIQUE (NumeroSerieContador,
 * FechaHora). Se conserva IX_ConteoPasajeros_Serie_FechaHora (FechaHora
 * primero) para las consultas por rango de fechas.
 *
 * No borra datos: si ya hay duplicados, aborta y pide depurarlos con
 * scripts/sql/prechecks/1737900018000-UqConteoPasajeros.sql.
 */
export class UqConteoPasajeros1737900018000 implements MigrationInterface {
  name = 'UqConteoPasajeros1737900018000';

  public async up(q: QueryRunner): Promise<void> {
    if (await this.indiceExiste(q, 'UQ_ConteoPasajeros_Serie_FechaHora')) {
      return;
    }
    const dup: Array<{ n: number | string }> = await q.query(`
      SELECT COUNT(*) AS n FROM (
        SELECT 1 FROM ConteoPasajeros
         GROUP BY NumeroSerieContador, FechaHora
        HAVING COUNT(*) > 1
      ) d
    `);
    if (Number(dup[0]?.n ?? 0) > 0) {
      throw new Error(
        'UqConteoPasajeros: existen conteos duplicados por (NumeroSerieContador, FechaHora). ' +
          'Depúrelos con scripts/sql/prechecks/1737900018000-UqConteoPasajeros.sql y reintente.',
      );
    }
    await q.query(`
      ALTER TABLE ConteoPasajeros
        ADD UNIQUE INDEX UQ_ConteoPasajeros_Serie_FechaHora (NumeroSerieContador, FechaHora)
    `);
  }

  public async down(q: QueryRunner): Promise<void> {
    if (await this.indiceExiste(q, 'UQ_ConteoPasajeros_Serie_FechaHora')) {
      await q.query(
        `DROP INDEX UQ_ConteoPasajeros_Serie_FechaHora ON ConteoPasajeros`,
      );
    }
  }

  private async indiceExiste(q: QueryRunner, nombre: string): Promise<boolean> {
    const rows: Array<{ cnt: number | string }> = await q.query(
      `
      SELECT COUNT(*) AS cnt
      FROM information_schema.STATISTICS
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = 'ConteoPasajeros'
        AND INDEX_NAME = ?
    `,
      [nombre],
    );
    return Number(rows[0]?.cnt ?? 0) > 0;
  }
}

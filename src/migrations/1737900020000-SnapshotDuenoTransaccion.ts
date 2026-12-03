import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * V2-22 (remediación V3): la pertenencia de una transacción se resolvía con el
 * dueño ACTUAL del monedero. Si el monedero cambiaba de pasajero o de cliente,
 * el nuevo dueño veía el historial del anterior.
 *
 * Se agrega un snapshot del dueño al momento de la operación:
 *   IdClienteDueno / IdPasajeroDueno
 * en TransaccionesRecarga, TransaccionesDebito y sus históricos.
 *
 * El snapshot lo llena un trigger BEFORE INSERT (desde Monederos; para el
 * débito TPV sin monedero, desde Viajes.IdCliente). Así cubre todos los
 * caminos de inserción (código, trigger de histórico, SQL manual) sin depender
 * de cada INSERT de la aplicación.
 *
 * Limitación documentada: el backfill de filas existentes usa el dueño actual
 * del monedero (no hay forma de reconstruir el dueño histórico).
 */
/**
 * SQL estático por tabla (lint:sql no admite identificadores interpolados).
 */
interface SqlTabla {
  tabla: string;
  indice: string;
  addCliente: string;
  addPasajero: string;
  crearIndice: string;
  backfill: string;
  dropTrigger: string;
  crearTrigger: string;
  dropIndice: string;
  dropPasajero: string;
  dropCliente: string;
}

const TABLAS: SqlTabla[] = [
  {
    tabla: 'TransaccionesRecarga',
    indice: 'IX_TransaccionesRecarga_PasajeroDueno',
    addCliente:
      'ALTER TABLE TransaccionesRecarga ADD COLUMN IdClienteDueno BIGINT NULL',
    addPasajero:
      'ALTER TABLE TransaccionesRecarga ADD COLUMN IdPasajeroDueno BIGINT NULL',
    crearIndice:
      'CREATE INDEX IX_TransaccionesRecarga_PasajeroDueno ON TransaccionesRecarga (IdPasajeroDueno)',
    backfill: `
      UPDATE TransaccionesRecarga t
        LEFT JOIN Monederos m ON m.NumeroSerie = t.NumeroSerieMonedero
         SET t.IdClienteDueno = m.IdCliente,
             t.IdPasajeroDueno = m.IdPasajero
       WHERE t.IdClienteDueno IS NULL`,
    dropTrigger:
      'DROP TRIGGER IF EXISTS trg_TransaccionesRecarga_SnapshotDueno',
    crearTrigger: `
      CREATE TRIGGER trg_TransaccionesRecarga_SnapshotDueno BEFORE INSERT ON TransaccionesRecarga
      FOR EACH ROW
      BEGIN
          IF NEW.IdClienteDueno IS NULL AND NEW.NumeroSerieMonedero IS NOT NULL THEN
            SELECT m.IdCliente, m.IdPasajero
              INTO @dc_cliente, @dc_pasajero
              FROM Monederos m
             WHERE m.NumeroSerie = NEW.NumeroSerieMonedero
             LIMIT 1;
            SET NEW.IdClienteDueno = @dc_cliente;
            SET NEW.IdPasajeroDueno = @dc_pasajero;
            SET @dc_cliente = NULL, @dc_pasajero = NULL;
          END IF;
      END`,
    dropIndice:
      'DROP INDEX IX_TransaccionesRecarga_PasajeroDueno ON TransaccionesRecarga',
    dropPasajero:
      'ALTER TABLE TransaccionesRecarga DROP COLUMN IdPasajeroDueno',
    dropCliente: 'ALTER TABLE TransaccionesRecarga DROP COLUMN IdClienteDueno',
  },
  {
    tabla: 'TransaccionesDebito',
    indice: 'IX_TransaccionesDebito_PasajeroDueno',
    addCliente:
      'ALTER TABLE TransaccionesDebito ADD COLUMN IdClienteDueno BIGINT NULL',
    addPasajero:
      'ALTER TABLE TransaccionesDebito ADD COLUMN IdPasajeroDueno BIGINT NULL',
    crearIndice:
      'CREATE INDEX IX_TransaccionesDebito_PasajeroDueno ON TransaccionesDebito (IdPasajeroDueno)',
    backfill: `
      UPDATE TransaccionesDebito t
        LEFT JOIN Monederos m ON m.NumeroSerie = t.NumeroSerieMonedero
        LEFT JOIN Viajes v ON v.Id = t.IdViaje
         SET t.IdClienteDueno = COALESCE(m.IdCliente, v.IdCliente),
             t.IdPasajeroDueno = m.IdPasajero
       WHERE t.IdClienteDueno IS NULL`,
    dropTrigger: 'DROP TRIGGER IF EXISTS trg_TransaccionesDebito_SnapshotDueno',
    crearTrigger: `
      CREATE TRIGGER trg_TransaccionesDebito_SnapshotDueno BEFORE INSERT ON TransaccionesDebito
      FOR EACH ROW
      BEGIN
          IF NEW.IdClienteDueno IS NULL AND NEW.NumeroSerieMonedero IS NOT NULL THEN
            SELECT m.IdCliente, m.IdPasajero
              INTO @dc_cliente, @dc_pasajero
              FROM Monederos m
             WHERE m.NumeroSerie = NEW.NumeroSerieMonedero
             LIMIT 1;
            SET NEW.IdClienteDueno = @dc_cliente;
            SET NEW.IdPasajeroDueno = @dc_pasajero;
            SET @dc_cliente = NULL, @dc_pasajero = NULL;
          END IF;
          IF NEW.IdClienteDueno IS NULL AND NEW.IdViaje IS NOT NULL THEN
            SET NEW.IdClienteDueno = (SELECT v.IdCliente FROM Viajes v WHERE v.Id = NEW.IdViaje LIMIT 1);
          END IF;
      END`,
    dropIndice:
      'DROP INDEX IX_TransaccionesDebito_PasajeroDueno ON TransaccionesDebito',
    dropPasajero: 'ALTER TABLE TransaccionesDebito DROP COLUMN IdPasajeroDueno',
    dropCliente: 'ALTER TABLE TransaccionesDebito DROP COLUMN IdClienteDueno',
  },
  {
    tabla: 'HistoricoTransaccionesRecarga',
    indice: 'IX_HistoricoTransaccionesRecarga_PasajeroDueno',
    addCliente:
      'ALTER TABLE HistoricoTransaccionesRecarga ADD COLUMN IdClienteDueno BIGINT NULL',
    addPasajero:
      'ALTER TABLE HistoricoTransaccionesRecarga ADD COLUMN IdPasajeroDueno BIGINT NULL',
    crearIndice:
      'CREATE INDEX IX_HistoricoTransaccionesRecarga_PasajeroDueno ON HistoricoTransaccionesRecarga (IdPasajeroDueno)',
    backfill: `
      UPDATE HistoricoTransaccionesRecarga t
        LEFT JOIN Monederos m ON m.NumeroSerie = t.NumeroSerieMonedero
         SET t.IdClienteDueno = m.IdCliente,
             t.IdPasajeroDueno = m.IdPasajero
       WHERE t.IdClienteDueno IS NULL`,
    dropTrigger:
      'DROP TRIGGER IF EXISTS trg_HistoricoTransaccionesRecarga_SnapshotDueno',
    crearTrigger: `
      CREATE TRIGGER trg_HistoricoTransaccionesRecarga_SnapshotDueno BEFORE INSERT ON HistoricoTransaccionesRecarga
      FOR EACH ROW
      BEGIN
          IF NEW.IdClienteDueno IS NULL AND NEW.NumeroSerieMonedero IS NOT NULL THEN
            SELECT m.IdCliente, m.IdPasajero
              INTO @dc_cliente, @dc_pasajero
              FROM Monederos m
             WHERE m.NumeroSerie = NEW.NumeroSerieMonedero
             LIMIT 1;
            SET NEW.IdClienteDueno = @dc_cliente;
            SET NEW.IdPasajeroDueno = @dc_pasajero;
            SET @dc_cliente = NULL, @dc_pasajero = NULL;
          END IF;
      END`,
    dropIndice:
      'DROP INDEX IX_HistoricoTransaccionesRecarga_PasajeroDueno ON HistoricoTransaccionesRecarga',
    dropPasajero:
      'ALTER TABLE HistoricoTransaccionesRecarga DROP COLUMN IdPasajeroDueno',
    dropCliente:
      'ALTER TABLE HistoricoTransaccionesRecarga DROP COLUMN IdClienteDueno',
  },
  {
    tabla: 'HistoricoTransaccionesDebito',
    indice: 'IX_HistoricoTransaccionesDebito_PasajeroDueno',
    addCliente:
      'ALTER TABLE HistoricoTransaccionesDebito ADD COLUMN IdClienteDueno BIGINT NULL',
    addPasajero:
      'ALTER TABLE HistoricoTransaccionesDebito ADD COLUMN IdPasajeroDueno BIGINT NULL',
    crearIndice:
      'CREATE INDEX IX_HistoricoTransaccionesDebito_PasajeroDueno ON HistoricoTransaccionesDebito (IdPasajeroDueno)',
    backfill: `
      UPDATE HistoricoTransaccionesDebito t
        LEFT JOIN Monederos m ON m.NumeroSerie = t.NumeroSerieMonedero
        LEFT JOIN Viajes v ON v.Id = t.IdViaje
         SET t.IdClienteDueno = COALESCE(m.IdCliente, v.IdCliente),
             t.IdPasajeroDueno = m.IdPasajero
       WHERE t.IdClienteDueno IS NULL`,
    dropTrigger:
      'DROP TRIGGER IF EXISTS trg_HistoricoTransaccionesDebito_SnapshotDueno',
    crearTrigger: `
      CREATE TRIGGER trg_HistoricoTransaccionesDebito_SnapshotDueno BEFORE INSERT ON HistoricoTransaccionesDebito
      FOR EACH ROW
      BEGIN
          IF NEW.IdClienteDueno IS NULL AND NEW.NumeroSerieMonedero IS NOT NULL THEN
            SELECT m.IdCliente, m.IdPasajero
              INTO @dc_cliente, @dc_pasajero
              FROM Monederos m
             WHERE m.NumeroSerie = NEW.NumeroSerieMonedero
             LIMIT 1;
            SET NEW.IdClienteDueno = @dc_cliente;
            SET NEW.IdPasajeroDueno = @dc_pasajero;
            SET @dc_cliente = NULL, @dc_pasajero = NULL;
          END IF;
          IF NEW.IdClienteDueno IS NULL AND NEW.IdViaje IS NOT NULL THEN
            SET NEW.IdClienteDueno = (SELECT v.IdCliente FROM Viajes v WHERE v.Id = NEW.IdViaje LIMIT 1);
          END IF;
      END`,
    dropIndice:
      'DROP INDEX IX_HistoricoTransaccionesDebito_PasajeroDueno ON HistoricoTransaccionesDebito',
    dropPasajero:
      'ALTER TABLE HistoricoTransaccionesDebito DROP COLUMN IdPasajeroDueno',
    dropCliente:
      'ALTER TABLE HistoricoTransaccionesDebito DROP COLUMN IdClienteDueno',
  },
];

export class SnapshotDuenoTransaccion1737900020000
  implements MigrationInterface
{
  name = 'SnapshotDuenoTransaccion1737900020000';

  public async up(q: QueryRunner): Promise<void> {
    for (const t of TABLAS) {
      if (!(await this.columnaExiste(q, t.tabla, 'IdClienteDueno'))) {
        await q.query(t.addCliente);
      }
      if (!(await this.columnaExiste(q, t.tabla, 'IdPasajeroDueno'))) {
        await q.query(t.addPasajero);
      }
      if (!(await this.indiceExiste(q, t.tabla, t.indice))) {
        await q.query(t.crearIndice);
      }
      // Backfill con el dueño actual (limitación documentada arriba).
      await q.query(t.backfill);
      await q.query(t.dropTrigger);
      await q.query(t.crearTrigger);
    }
  }

  public async down(q: QueryRunner): Promise<void> {
    for (const t of TABLAS) {
      await q.query(t.dropTrigger);
      if (await this.indiceExiste(q, t.tabla, t.indice)) {
        await q.query(t.dropIndice);
      }
      if (await this.columnaExiste(q, t.tabla, 'IdPasajeroDueno')) {
        await q.query(t.dropPasajero);
      }
      if (await this.columnaExiste(q, t.tabla, 'IdClienteDueno')) {
        await q.query(t.dropCliente);
      }
    }
  }

  private async columnaExiste(
    q: QueryRunner,
    tabla: string,
    col: string,
  ): Promise<boolean> {
    const rows: Array<{ cnt: number | string }> = await q.query(
      `SELECT COUNT(*) AS cnt FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
      [tabla, col],
    );
    return Number(rows[0]?.cnt ?? 0) > 0;
  }

  private async indiceExiste(
    q: QueryRunner,
    tabla: string,
    nombre: string,
  ): Promise<boolean> {
    const rows: Array<{ cnt: number | string }> = await q.query(
      `SELECT COUNT(*) AS cnt FROM information_schema.STATISTICS
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ?`,
      [tabla, nombre],
    );
    return Number(rows[0]?.cnt ?? 0) > 0;
  }
}

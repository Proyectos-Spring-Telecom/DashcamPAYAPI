import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * T-A1 (remediación V3): una aprobación NetPay (orderId / transactionId) solo
 * puede respaldar UNA operación. Sin esto, la misma evidencia de cobro real
 * se podía presentar en N reservas TPV distintas.
 *
 * Tabla PagosNetPayConsumidos: se inserta en la MISMA transacción que el abono
 * (recarga) o el registro del pasaje (débito). Un ER_DUP_ENTRY revierte la
 * operación completa.
 *
 * Los NULL de TransactionId no chocan entre sí (UNIQUE de MySQL), por eso la
 * unicidad fuerte es sobre OrderId (obligatorio en PagoTerminalDto).
 */
export class PagosNetPayConsumidos1737900017000 implements MigrationInterface {
  name = 'PagosNetPayConsumidos1737900017000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE IF NOT EXISTS PagosNetPayConsumidos (
        Id BIGINT NOT NULL AUTO_INCREMENT,
        Origen VARCHAR(20) NOT NULL,
        OrderId VARCHAR(100) NOT NULL,
        TransactionId VARCHAR(100) NULL,
        Folio VARCHAR(20) NULL,
        IdTransaccion BIGINT NOT NULL,
        ClaveIdempotencia VARCHAR(100) NULL,
        Monto DECIMAL(10,2) NOT NULL,
        IdUsuario BIGINT NULL,
        FechaRegistro DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (Id),
        UNIQUE KEY UQ_PagosNetPayConsumidos_OrderId (OrderId),
        UNIQUE KEY UQ_PagosNetPayConsumidos_TransactionId (TransactionId),
        KEY IDX_PagosNetPayConsumidos_Origen (Origen, IdTransaccion)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
    `);

    // Backfill con la evidencia TPV ya registrada. INSERT IGNORE: si hubiera
    // duplicados previos se conserva el primero y el resto queda para revisión
    // manual (consulta de pre-chequeo en scripts/sql/prechecks/).
    await q.query(`
      INSERT IGNORE INTO PagosNetPayConsumidos
        (Origen, OrderId, TransactionId, Folio, IdTransaccion, ClaveIdempotencia, Monto, IdUsuario, FechaRegistro)
      SELECT 'RECARGA_TPV', OrderIdNetPay, NULLIF(TransactionIdNetPay, ''), FolioNetPay,
             Id, ClaveIdempotencia, Monto, IdUsuario, FHRegistro
        FROM TransaccionesRecarga
       WHERE IdMetodoPago = 5 AND OrderIdNetPay IS NOT NULL AND OrderIdNetPay <> ''
       ORDER BY Id
    `);
    await q.query(`
      INSERT IGNORE INTO PagosNetPayConsumidos
        (Origen, OrderId, TransactionId, Folio, IdTransaccion, ClaveIdempotencia, Monto, IdUsuario)
      SELECT 'DEBITO_TPV', OrderIdNetPay, NULLIF(TransactionIdNetPay, ''), FolioNetPay,
             Id, ClaveIdempotencia, Monto, NULL
        FROM TransaccionesDebito
       WHERE IdMetodoPago = 5 AND OrderIdNetPay IS NOT NULL AND OrderIdNetPay <> ''
       ORDER BY Id
    `);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query('DROP TABLE IF EXISTS PagosNetPayConsumidos');
  }
}

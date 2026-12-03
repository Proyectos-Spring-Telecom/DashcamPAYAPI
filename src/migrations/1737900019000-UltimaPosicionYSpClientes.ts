import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * N-11 (remediación V3): rutinas de BD versionadas en el repositorio.
 *
 * 1. UltimaPosicion: UNIQUE (NumeroSerieValidador). El trigger anterior hacía
 *    "IF EXISTS → UPDATE ELSE INSERT": dos posiciones concurrentes del mismo
 *    validador podían insertar dos filas. UltimaPosicion es una caché derivada
 *    de Posiciones, por lo que los duplicados se depuran conservando la fila
 *    más reciente (mayor Id).
 * 2. trg_act_ult_pos: INSERT ... ON DUPLICATE KEY UPDATE (atómico), sin DEFINER
 *    explícito (queda el usuario que ejecuta la migración).
 * 3. spGetClientes: SQL SECURITY INVOKER (se ejecuta con los permisos de quien
 *    llama, no con los del definer `dev`@`%`) y guarda contra ciclos en
 *    IdPadre (la CTE con UNION ALL no terminaba ante A→B→A) y profundidad
 *    máxima de 20 niveles. Devuelve las mismas columnas que antes.
 *
 * Nota operativa: con binlog activo, crear triggers/rutinas puede requerir
 * log_bin_trust_function_creators=1 o privilegio SUPER/SYSTEM_VARIABLES_ADMIN.
 */
export class UltimaPosicionYSpClientes1737900019000
  implements MigrationInterface
{
  name = 'UltimaPosicionYSpClientes1737900019000';

  public async up(q: QueryRunner): Promise<void> {
    // --- 1. UNIQUE en UltimaPosicion ---
    if (!(await this.indiceExiste(q, 'UltimaPosicion', 'UQ_UltimaPosicion_Serie'))) {
      await q.query(`
        DELETE up FROM UltimaPosicion up
        INNER JOIN UltimaPosicion keep
          ON keep.NumeroSerieValidador = up.NumeroSerieValidador
         AND keep.Id > up.Id
      `);
      await q.query(`
        ALTER TABLE UltimaPosicion
          ADD UNIQUE INDEX UQ_UltimaPosicion_Serie (NumeroSerieValidador)
      `);
    }

    // --- 2. Trigger atómico ---
    await q.query('DROP TRIGGER IF EXISTS trg_act_ult_pos');
    await q.query(`
      CREATE TRIGGER trg_act_ult_pos AFTER INSERT ON Posiciones
      FOR EACH ROW
      BEGIN
        DECLARE v_estado TINYINT;
        IF NEW.Estado IS NULL THEN
          IF NEW.Velocidad = 0 THEN
            SET v_estado = 0;
          ELSEIF NEW.Velocidad > 0 AND NEW.Velocidad <= 5 THEN
            SET v_estado = 1;
          ELSE
            SET v_estado = 2;
          END IF;
        ELSE
          SET v_estado = NEW.Estado;
        END IF;

        INSERT INTO UltimaPosicion
          (Exactitud, Estado, Velocidad, Direccion, Latitud, Longitud,
           FechaHora, FHRegistro, NumeroSerieValidador)
        VALUES
          (NEW.Exactitud, v_estado, NEW.Velocidad, NEW.Direccion, NEW.Latitud,
           NEW.Longitud, NEW.FechaHora, NEW.FHRegistro, NEW.NumeroSerieValidador)
        ON DUPLICATE KEY UPDATE
          Exactitud = VALUES(Exactitud),
          Estado = VALUES(Estado),
          Velocidad = VALUES(Velocidad),
          Direccion = VALUES(Direccion),
          Latitud = VALUES(Latitud),
          Longitud = VALUES(Longitud),
          FechaHora = VALUES(FechaHora),
          FHRegistro = VALUES(FHRegistro);
      END
    `);

    // --- 3. spGetClientes con INVOKER y guarda de ciclos ---
    await q.query('DROP PROCEDURE IF EXISTS spGetClientes');
    await q.query(`
      CREATE PROCEDURE spGetClientes(IN p_IdCliente BIGINT)
      SQL SECURITY INVOKER
      READS SQL DATA
      BEGIN
        WITH RECURSIVE CTE_Clientes AS (
          SELECT
            Id, IdPadre, Estatus, Nombre, ApellidoPaterno, ApellidoMaterno,
            Nombre AS Padre,
            CAST(CONCAT(',', Id, ',') AS CHAR(4000)) AS Ruta,
            0 AS Nivel
          FROM Clientes
          WHERE Id = p_IdCliente

          UNION ALL

          SELECT
            c.Id, c.IdPadre, c.Estatus, c.Nombre, c.ApellidoPaterno,
            c.ApellidoMaterno,
            cte.Nombre AS Padre,
            CONCAT(cte.Ruta, c.Id, ','),
            cte.Nivel + 1
          FROM Clientes c
          INNER JOIN CTE_Clientes cte ON c.IdPadre = cte.Id
          WHERE LOCATE(CONCAT(',', c.Id, ','), cte.Ruta) = 0
            AND cte.Nivel < 20
        )
        SELECT Id, IdPadre, Estatus, Nombre, ApellidoPaterno, ApellidoMaterno, Padre
          FROM CTE_Clientes;
      END
    `);
  }

  public async down(q: QueryRunner): Promise<void> {
    // Restaura el comportamiento previo (no atómico) del trigger y del SP.
    await q.query('DROP TRIGGER IF EXISTS trg_act_ult_pos');
    await q.query(`
      CREATE TRIGGER trg_act_ult_pos AFTER INSERT ON Posiciones
      FOR EACH ROW
      BEGIN
        DECLARE v_estado TINYINT;
        IF NEW.Estado IS NULL THEN
          IF NEW.Velocidad = 0 THEN
            SET v_estado = 0;
          ELSEIF NEW.Velocidad > 0 AND NEW.Velocidad <= 5 THEN
            SET v_estado = 1;
          ELSE
            SET v_estado = 2;
          END IF;
        ELSE
          SET v_estado = NEW.Estado;
        END IF;
        IF EXISTS (SELECT 1 FROM UltimaPosicion
                    WHERE NumeroSerieValidador = NEW.NumeroSerieValidador) THEN
          UPDATE UltimaPosicion
             SET Exactitud = NEW.Exactitud, Estado = v_estado,
                 Velocidad = NEW.Velocidad, Direccion = NEW.Direccion,
                 Latitud = NEW.Latitud, Longitud = NEW.Longitud,
                 FechaHora = NEW.FechaHora, FHRegistro = NEW.FHRegistro
           WHERE NumeroSerieValidador = NEW.NumeroSerieValidador;
        ELSE
          INSERT INTO UltimaPosicion
            (Exactitud, Estado, Velocidad, Direccion, Latitud, Longitud,
             FechaHora, FHRegistro, NumeroSerieValidador)
          VALUES
            (NEW.Exactitud, v_estado, NEW.Velocidad, NEW.Direccion, NEW.Latitud,
             NEW.Longitud, NEW.FechaHora, NEW.FHRegistro, NEW.NumeroSerieValidador);
        END IF;
      END
    `);
    await q.query('DROP PROCEDURE IF EXISTS spGetClientes');
    await q.query(`
      CREATE PROCEDURE spGetClientes(IN p_IdCliente INT)
      BEGIN
        WITH RECURSIVE CTE_Clientes AS (
          SELECT Id, IdPadre, Estatus, Nombre, ApellidoPaterno, ApellidoMaterno,
                 Nombre AS Padre
            FROM Clientes WHERE Id = p_IdCliente
          UNION ALL
          SELECT c.Id, c.IdPadre, c.Estatus, c.Nombre, c.ApellidoPaterno,
                 c.ApellidoMaterno, cte.Nombre AS Padre
            FROM Clientes c
            INNER JOIN CTE_Clientes cte ON c.IdPadre = cte.Id
        )
        SELECT * FROM CTE_Clientes;
      END
    `);
    if (await this.indiceExiste(q, 'UltimaPosicion', 'UQ_UltimaPosicion_Serie')) {
      // El FK sobre NumeroSerieValidador necesita un índice: se conserva el
      // compuesto IX_UltimaPosicion_NumeroSerieValidador_FechaHora.
      await q.query('DROP INDEX UQ_UltimaPosicion_Serie ON UltimaPosicion');
    }
  }

  private async indiceExiste(
    q: QueryRunner,
    tabla: string,
    nombre: string,
  ): Promise<boolean> {
    const rows: Array<{ cnt: number | string }> = await q.query(
      `
      SELECT COUNT(*) AS cnt
      FROM information_schema.STATISTICS
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = ?
        AND INDEX_NAME = ?
    `,
      [tabla, nombre],
    );
    return Number(rows[0]?.cnt ?? 0) > 0;
  }
}

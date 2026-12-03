-- Pre-chequeo de la migración 1737900021000-UqHistRecargaOrigen (WP-3.15b).
-- Debe devolver 0 filas antes de ejecutar migration:run. Si devuelve filas,
-- la migración se detiene: depurar a mano (dato financiero, no se borra solo).
SELECT IdTransaccionOrigen, COUNT(*) AS n, GROUP_CONCAT(Id ORDER BY Id) AS ids
  FROM HistoricoTransaccionesRecarga
 WHERE IdTransaccionOrigen IS NOT NULL
 GROUP BY IdTransaccionOrigen
HAVING COUNT(*) > 1;

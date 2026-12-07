-- Pre-chequeo de la migración 1737900018000-UqConteoPasajeros (D3-06).
-- Debe devolver 0 filas antes de ejecutar migration:run.
SELECT NumeroSerieContador, FechaHora, COUNT(*) AS n, GROUP_CONCAT(Id ORDER BY Id) AS ids
  FROM ConteoPasajeros
 GROUP BY NumeroSerieContador, FechaHora
HAVING COUNT(*) > 1;

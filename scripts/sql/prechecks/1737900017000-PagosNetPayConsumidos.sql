-- Pre-chequeo de la migración 1737900017000-PagosNetPayConsumidos (T-A1).
-- Evidencia NetPay TPV repetida: el backfill conserva solo la primera fila;
-- las demás deben revisarse manualmente (posible abono sin cobro).
SELECT 'RECARGA' AS origen, OrderIdNetPay, COUNT(*) AS n, GROUP_CONCAT(Id ORDER BY Id) AS ids
  FROM TransaccionesRecarga
 WHERE IdMetodoPago = 5 AND OrderIdNetPay IS NOT NULL
 GROUP BY OrderIdNetPay HAVING COUNT(*) > 1
UNION ALL
SELECT 'DEBITO', OrderIdNetPay, COUNT(*), GROUP_CONCAT(Id ORDER BY Id)
  FROM TransaccionesDebito
 WHERE IdMetodoPago = 5 AND OrderIdNetPay IS NOT NULL
 GROUP BY OrderIdNetPay HAVING COUNT(*) > 1;

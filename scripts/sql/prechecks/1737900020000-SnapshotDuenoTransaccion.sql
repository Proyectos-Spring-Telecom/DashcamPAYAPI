-- Pre-chequeo de la migración 1737900020000-SnapshotDuenoTransaccion (V2-22).
-- Informativo: transacciones cuyo monedero ya no existe (quedarán sin snapshot
-- de pasajero; el débito TPV toma el cliente de Viajes).
SELECT 'TransaccionesRecarga' AS tabla, COUNT(*) AS sin_monedero
  FROM TransaccionesRecarga t LEFT JOIN Monederos m ON m.NumeroSerie = t.NumeroSerieMonedero
 WHERE m.NumeroSerie IS NULL
UNION ALL
SELECT 'TransaccionesDebito', COUNT(*)
  FROM TransaccionesDebito t LEFT JOIN Monederos m ON m.NumeroSerie = t.NumeroSerieMonedero
 WHERE m.NumeroSerie IS NULL;

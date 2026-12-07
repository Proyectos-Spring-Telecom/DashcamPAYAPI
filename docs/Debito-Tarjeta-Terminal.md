# API — Cobro de pasaje con tarjeta en terminal (TPV)

> **Estado de seguridad (remediación V3, 2026-12-03).** Este flujo está **deshabilitado por defecto** (`TPV_CARD_ENABLED=false` → 403). El API todavía no verifica contra NetPay que el cobro ocurrió: la evidencia `pagoTerminal` la declara la app (hallazgo T-C1). Antes de habilitarlo en producción se debe implementar la verificación del lado servidor (consulta NetPay por `orderId`/folio o webhook firmado) y la conciliación TPV. Cambios ya vigentes:
> - Una misma evidencia NetPay (`orderId`/`transactionId`) solo se acepta una vez (409 si se reutiliza).
> - Una reserva solo la confirma o reutiliza el usuario que la creó (operador/rol 11); administración (1/2) puede operar cualquiera del tenant.
> - La confirmación de recarga exige el mismo `numeroSerieValidador` de la reserva.
> - `bin` (6-8 dígitos), `ultimos4` (4 dígitos), `authCode`, `rrn`, `orderId`, `transactionId`, `storeId`, `afiliacion` y `terminal` tienen formato estricto; `claveIdempotencia` 8-64 caracteres `[A-Za-z0-9._:-]`.
> - Las rutas `.../{claveIdempotencia}/cancelar` ya funcionan (antes respondían 404).

Implementación de la propuesta 2026-11-11.

## Endpoints

| Método | Path | Uso |
|--------|------|-----|
| `POST` | `/transacciones/debito/tarjeta/reserva` | Reserva (tarifa fija, calcula monto) |
| `POST` | `/transacciones/debito/tarjeta` | Confirma abono (no cobra NetPay) |
| `POST` | `/transacciones/debito/tarjeta/reserva/{clave}/cancelar` | Cancela reserva |

Roles: 1, 2, 3, 11. Solo `TipoTarifa = 1`.

## Migración

```bash
npm run migration:run
```

Incluye `ReservasDebitoTarjeta` y columnas TPV / monedero nullable en `TransaccionesDebito`.

## Guía app

`docs/App-Cobro-Pasaje-Tarjeta.md`

/**
 * Formato aceptado para claveIdempotencia (V3-B-01 / T-B7).
 * UUID, ULID u otro identificador opaco generado por el cliente:
 * 8-64 caracteres [A-Za-z0-9._:-]. Rechaza espacios, comillas y separadores
 * que no aportan entropía y facilitan colisiones o inyección en logs.
 */
export const CLAVE_IDEMPOTENCIA_REGEX = /^[A-Za-z0-9._:-]{8,64}$/;

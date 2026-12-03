/**
 * Enforce activo por defecto. Para volver a compatible: ENFORCE_*=false.
 *
 * V3-A-01/V3-A-05 (remediación V3): los controles que ya no admiten modo
 * compatible se volvieron incondicionales y su flag se eliminó:
 * - ENFORCE_ROLES_DENY_DEFAULT  → RolesGuard / DeviceAuthGuard niegan siempre.
 * - ENFORCE_CVV2_FORBIDDEN      → CVV rechazado siempre (PCI DSS 3.3.1).
 * - ENFORCE_CASH_RECHARGE_ROLES → recarga en efectivo solo roles 1/2/3/11.
 * - ENFORCE_PIN_BINDING / ENFORCE_VERIFY_USERNAME → no tenían efecto.
 * Si esas variables siguen en el entorno se ignoran.
 */
function flag(name: string): boolean {
  const raw = process.env[name];
  if (raw == null || raw === '') return true;
  return String(raw).toLowerCase() === 'true';
}

/**
 * Opt-in: ausente o vacío = false. Para funcionalidades que solo deben
 * encenderse de forma explícita (p. ej. mientras no tengan verificación
 * del lado servidor).
 */
function optIn(name: string): boolean {
  const raw = process.env[name];
  if (raw == null || raw === '') return false;
  return String(raw).toLowerCase() === 'true';
}

export const SecurityFlags = {
  /**
   * Débito y recarga exigen claveIdempotencia. Única ventana de transición
   * que se conserva: ENFORCE_IDEMPOTENCY_KEY=false explícito.
   */
  idempotencyKey: () => flag('ENFORCE_IDEMPOTENCY_KEY'),
  /**
   * T-C1: cobro/recarga con tarjeta en terminal (idMetodoPago=5). Apagado
   * por defecto hasta que el abono se verifique contra NetPay en servidor.
   */
  tpvCardEnabled: () => optIn('TPV_CARD_ENABLED'),
  /**
   * WP-3.15c: el débito con QR exige un qrToken firmado. Opt-in mientras los
   * validadores se actualizan; si llega el token, se verifica siempre.
   */
  qrSignatureRequired: () => optIn('QR_SIGNATURE_REQUIRED'),
};

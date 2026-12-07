import { createHmac, randomBytes, timingSafeEqual } from 'crypto';

/**
 * WP-3.15c (remediación V3): QR del monedero firmado.
 *
 * Antes el QR era un JSON en claro ({ saldo, numeroSerie, idMonedero, ... }):
 * cualquiera que conociera el número de serie de un monedero podía fabricar
 * un QR válido y cobrarle pasajes. Ahora el QR lleva un token compacto
 *
 *   v1.<base64url(payload JSON)>.<base64url(HMAC-SHA256)>
 *
 * con expiración (`exp`, segundos epoch) y un nonce. El saldo NO va en el
 * token: el servidor siempre usa el saldo de la BD.
 */
export interface QrPayload {
  /** Número de serie del monedero. */
  ns: string;
  /** Id del monedero. */
  im: number;
  /** Id del pasajero. */
  ip: number;
  /** Número de pasajes solicitados. */
  np: number;
  /** Expiración (segundos epoch). */
  exp: number;
  /** Nonce. */
  n: string;
}

export const QR_TOKEN_REGEX = /^v1\.[A-Za-z0-9_-]{10,600}\.[A-Za-z0-9_-]{43}$/;

const b64url = (b: Buffer): string => b.toString('base64url');

function hmac(secret: string, data: string): Buffer {
  return createHmac('sha256', secret).update(`qr|${data}`).digest();
}

export function firmarQr(
  datos: Omit<QrPayload, 'exp' | 'n'>,
  secret: string,
  ttlSegundos: number,
  ahoraMs = Date.now(),
): { token: string; exp: number } {
  if (!secret || secret.length < 32) {
    throw new Error('QR_SIGNING_SECRET ausente o demasiado corto');
  }
  const exp =
    Math.floor(ahoraMs / 1000) + Math.max(30, Math.floor(ttlSegundos));
  const payload: QrPayload = { ...datos, exp, n: b64url(randomBytes(9)) };
  const cuerpo = b64url(Buffer.from(JSON.stringify(payload), 'utf8'));
  return { token: `v1.${cuerpo}.${b64url(hmac(secret, cuerpo))}`, exp };
}

/** Motivo de rechazo, o el payload si el token es válido y vigente. */
export function verificarQr(
  token: string,
  secret: string,
  ahoraMs = Date.now(),
):
  | { ok: true; payload: QrPayload }
  | { ok: false; motivo: string; payload?: QrPayload } {
  if (typeof token !== 'string' || !QR_TOKEN_REGEX.test(token)) {
    return { ok: false, motivo: 'formato' };
  }
  if (!secret || secret.length < 32) return { ok: false, motivo: 'config' };
  const [, cuerpo, firma] = token.split('.');
  const esperada = hmac(secret, cuerpo);
  const recibida = Buffer.from(firma, 'base64url');
  if (
    recibida.length !== esperada.length ||
    !timingSafeEqual(recibida, esperada)
  ) {
    return { ok: false, motivo: 'firma' };
  }
  let payload: QrPayload;
  try {
    payload = JSON.parse(Buffer.from(cuerpo, 'base64url').toString('utf8'));
  } catch {
    return { ok: false, motivo: 'formato' };
  }
  if (
    typeof payload?.ns !== 'string' ||
    !Number.isFinite(payload?.exp) ||
    !Number.isFinite(payload?.im)
  ) {
    return { ok: false, motivo: 'formato' };
  }
  if (Math.floor(ahoraMs / 1000) > payload.exp) {
    // Firma válida pero vencida: se devuelve el payload para que el llamador
    // pueda aceptarlo SOLO al cerrar un viaje ya abierto con ese QR.
    return { ok: false, motivo: 'expirado', payload };
  }
  return { ok: true, payload };
}

export function qrTtlSegundos(): number {
  const n = Number(process.env.QR_TTL_SECONDS);
  return Number.isFinite(n) && n > 0 ? n : 900;
}

/** Allowlist compartida por HTTP (main.ts) y Socket.IO: CORS_ORIGINS separados por coma. */
export function corsOrigins(): string[] {
  return (process.env.CORS_ORIGINS ?? 'https://dashcampay.com')
    .split(',')
    .map((o) => o.trim())
    .filter((o) => o.length > 0);
}

/**
 * V3-C-03: solo un Origin de la allowlist recibe cabeceras CORS (con
 * credentials). Sin Origin (apps nativas, curl, healthchecks) no se emiten
 * cabeceras CORS: esos clientes no las necesitan y la petición se procesa
 * igual; así nunca se responde `Access-Control-Allow-Credentials` a un
 * origen no verificado.
 */
export function isOriginAllowed(origin: string | undefined): boolean {
  return !!origin && corsOrigins().includes(origin);
}

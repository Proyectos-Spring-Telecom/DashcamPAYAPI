import { readFileSync } from 'fs';

/**
 * TLS hacia MySQL (V3-C-02 / CRYPTO-04). Activo por defecto: solo
 * DB_SSL=false explícito lo desactiva (desarrollo local sin TLS).
 * - DB_SSL_REJECT_UNAUTHORIZED=false acepta certificados no verificables
 *   (solo para pruebas; en producción debe quedar en true).
 * - DB_SSL_CA: ruta a un bundle PEM de CA (p. ej. global-bundle.pem de RDS).
 */
export function mysqlSslOption(): {
  ssl?: { rejectUnauthorized: boolean; ca?: string };
} {
  if (String(process.env.DB_SSL ?? '').toLowerCase() === 'false') return {};
  const ssl: { rejectUnauthorized: boolean; ca?: string } = {
    rejectUnauthorized: process.env.DB_SSL_REJECT_UNAUTHORIZED !== 'false',
  };
  const caPath = process.env.DB_SSL_CA?.trim();
  if (caPath) {
    ssl.ca = readFileSync(caPath, 'utf8');
  }
  return { ssl };
}

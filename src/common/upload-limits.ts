/**
 * WP-4.3 (remediación V3): límites de Multer comunes a todas las cargas.
 * Además de fileSize, se acotan archivos, campos y partes del multipart para
 * mitigar el DoS por cuerpos con miles de partes (CVE de multer/busboy) y que
 * un formulario cuele archivos extra. El DTO multipart más grande del repo
 * (create-mantenimiento-vehicular) tiene ~46 campos: se deja holgura x2.
 */
export const MULTER_LIMITES = {
  fileSize: 10 * 1024 * 1024, // máximo 10 MB
  files: 1,
  fields: 100,
  parts: 101,
  fieldNameSize: 100,
  fieldSize: 64 * 1024,
  headerPairs: 200,
} as const;

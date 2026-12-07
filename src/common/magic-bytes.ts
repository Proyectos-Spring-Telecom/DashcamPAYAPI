export type AllowedUploadKind = 'png' | 'jpeg' | 'pdf';

const SIGNATURES: Array<{ kind: AllowedUploadKind; bytes: number[] }> = [
  { kind: 'png', bytes: [0x89, 0x50, 0x4e, 0x47] },
  { kind: 'jpeg', bytes: [0xff, 0xd8, 0xff] },
  { kind: 'pdf', bytes: [0x25, 0x50, 0x44, 0x46] },
];

export function detectAllowedUploadKind(
  buffer?: Buffer | Uint8Array | null,
): AllowedUploadKind | null {
  if (!buffer || buffer.length < 4) return null;
  for (const sig of SIGNATURES) {
    if (sig.bytes.every((byte, i) => buffer[i] === byte)) {
      return sig.kind;
    }
  }
  return null;
}

export function extensionForUploadKind(kind: AllowedUploadKind): string {
  return kind === 'jpeg' ? 'jpg' : kind;
}

export function contentTypeForUploadKind(kind: AllowedUploadKind): string {
  return kind === 'png'
    ? 'image/png'
    : kind === 'jpeg'
      ? 'image/jpeg'
      : 'application/pdf';
}

/** MIME declarado por el cliente coherente con el tipo detectado por bytes. */
export function mimeCoincideConTipo(
  mimetype: string | undefined,
  kind: AllowedUploadKind,
): boolean {
  const m = String(mimetype ?? '').toLowerCase();
  if (kind === 'jpeg') return m === 'image/jpeg' || m === 'image/jpg';
  return m === contentTypeForUploadKind(kind);
}

const PNG_IEND = [
  0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
];

/** Nombres PDF activos: JS, acciones automáticas, adjuntos, multimedia, XFA. */
const PDF_ACTIVO =
  /\/(JavaScript|JS|OpenAction|AA|Launch|EmbeddedFile|EmbeddedFiles|RichMedia|XFA|SubmitForm|ImportData|GoToR|GoToE)\b/;

/**
 * V3-C-06: validación estructural más allá del prefijo. Devuelve el motivo
 * del rechazo o null si el contenido es aceptable.
 * - PNG: debe terminar en el chunk IEND (sin datos anexados → sin polyglot).
 * - JPEG: debe terminar en EOI (FFD9), tolerando relleno 0x00 final.
 * - PDF: debe tener %%EOF al final y no contener JavaScript ni acciones
 *   automáticas (los nombres se normalizan: /J#61vaScript → /JavaScript).
 */
export function validarContenidoUpload(
  buffer: Buffer,
  kind: AllowedUploadKind,
): string | null {
  if (kind === 'png') {
    if (buffer.length < PNG_IEND.length + 8) return 'PNG incompleto';
    const tail = buffer.subarray(buffer.length - PNG_IEND.length);
    return PNG_IEND.every((b, i) => tail[i] === b)
      ? null
      : 'PNG con datos después de IEND';
  }
  if (kind === 'jpeg') {
    let end = buffer.length;
    while (end > 2 && buffer[end - 1] === 0x00) end--;
    return end >= 4 && buffer[end - 2] === 0xff && buffer[end - 1] === 0xd9
      ? null
      : 'JPEG sin marcador de fin';
  }
  const texto = buffer.toString('latin1');
  const cola = texto.slice(-1024);
  if (!/%%EOF\s*$/.test(cola)) return 'PDF sin %%EOF final';
  const normalizado = texto.replace(/#([0-9A-Fa-f]{2})/g, (_m, h: string) =>
    String.fromCharCode(parseInt(h, 16)),
  );
  if (PDF_ACTIVO.test(normalizado)) return 'PDF con contenido activo';
  return null;
}

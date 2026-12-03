import {
  detectAllowedUploadKind,
  extensionForUploadKind,
  mimeCoincideConTipo,
  validarContenidoUpload,
} from './magic-bytes';

describe('magic-bytes', () => {
  it('detecta PNG, JPEG y PDF por firma', () => {
    expect(detectAllowedUploadKind(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d]))).toBe(
      'png',
    );
    expect(detectAllowedUploadKind(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe(
      'jpeg',
    );
    expect(detectAllowedUploadKind(Buffer.from([0x25, 0x50, 0x44, 0x46, 0x2d]))).toBe(
      'pdf',
    );
  });

  it('rechaza binarios disfrazados', () => {
    expect(detectAllowedUploadKind(Buffer.from([0x4d, 0x5a, 0x90, 0x00]))).toBeNull();
    expect(detectAllowedUploadKind(Buffer.from([0x00, 0x00]))).toBeNull();
    expect(detectAllowedUploadKind(null)).toBeNull();
  });

  it('mapea extensión canónica', () => {
    expect(extensionForUploadKind('png')).toBe('png');
    expect(extensionForUploadKind('jpeg')).toBe('jpg');
    expect(extensionForUploadKind('pdf')).toBe('pdf');
  });

  describe('validarContenidoUpload (V3-C-06)', () => {
    const IEND = Buffer.from([
      0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
    ]);
    const png = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      Buffer.alloc(20),
      IEND,
    ]);

    it('PNG íntegro pasa; PNG con datos anexados (polyglot) no', () => {
      expect(validarContenidoUpload(png, 'png')).toBeNull();
      const poly = Buffer.concat([png, Buffer.from('%PDF-1.4 <script>')]);
      expect(validarContenidoUpload(poly, 'png')).toMatch(/IEND/);
    });

    it('JPEG exige EOI', () => {
      const ok = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x01, 0xff, 0xd9, 0x00]);
      expect(validarContenidoUpload(ok, 'jpeg')).toBeNull();
      const mal = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x01, 0x02, 0x03]);
      expect(validarContenidoUpload(mal, 'jpeg')).not.toBeNull();
    });

    it('PDF con JavaScript u OpenAction (aun ofuscado) se rechaza', () => {
      const ok = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\n%%EOF\n', 'latin1');
      expect(validarContenidoUpload(ok, 'pdf')).toBeNull();
      const js = Buffer.from('%PDF-1.4\n<</OpenAction 2 0 R>>\n%%EOF', 'latin1');
      expect(validarContenidoUpload(js, 'pdf')).toMatch(/activo/);
      const ofus = Buffer.from('%PDF-1.4\n<</S/J#61vaScript>>\n%%EOF', 'latin1');
      expect(validarContenidoUpload(ofus, 'pdf')).toMatch(/activo/);
      const sinEof = Buffer.from('%PDF-1.4\n<<>>', 'latin1');
      expect(validarContenidoUpload(sinEof, 'pdf')).toMatch(/EOF/);
    });

    it('MIME declarado debe coincidir con el tipo detectado (V3-C-05)', () => {
      expect(mimeCoincideConTipo('image/jpg', 'jpeg')).toBe(true);
      expect(mimeCoincideConTipo('image/png', 'pdf')).toBe(false);
    });
  });
});

import { firmarQr, QR_TOKEN_REGEX, verificarQr } from './qr-firma';

const SECRET = 'x'.repeat(40);
const DATOS = { ns: 'MON-0001', im: 10, ip: 20, np: 1 };

describe('qr-firma (WP-3.15c)', () => {
  it('firma y verifica un token vigente', () => {
    const { token } = firmarQr(DATOS, SECRET, 600, 1_000_000);
    expect(QR_TOKEN_REGEX.test(token)).toBe(true);
    const r = verificarQr(token, SECRET, 1_000_000 + 1000);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.payload.ns).toBe('MON-0001');
  });

  it('rechaza un token expirado', () => {
    const { token } = firmarQr(DATOS, SECRET, 60, 0);
    expect(verificarQr(token, SECRET, 61_000 + 1000)).toMatchObject({
      ok: false,
      motivo: 'expirado',
    });
  });

  it('rechaza un payload alterado (otro monedero)', () => {
    const { token } = firmarQr(DATOS, SECRET, 600);
    const [v, , firma] = token.split('.');
    const otro = Buffer.from(
      JSON.stringify({ ...DATOS, ns: 'MON-9999', exp: 9e9, n: 'a' }),
    ).toString('base64url');
    expect(verificarQr(`${v}.${otro}.${firma}`, SECRET)).toMatchObject({
      ok: false,
      motivo: 'firma',
    });
  });

  it('rechaza con otra llave y con basura', () => {
    const { token } = firmarQr(DATOS, SECRET, 600);
    expect(verificarQr(token, 'y'.repeat(40)).ok).toBe(false);
    expect(verificarQr('{"numeroSerie":"MON-0001"}', SECRET).ok).toBe(false);
  });

  it('no firma sin llave suficiente', () => {
    expect(() => firmarQr(DATOS, 'corta', 600)).toThrow();
  });
});

import { isOriginAllowed } from './cors-origins';

describe('isOriginAllowed (V3-C-03)', () => {
  const saved = process.env.CORS_ORIGINS;
  beforeAll(() => {
    process.env.CORS_ORIGINS = 'https://app.dashcampay.com,https://admin.dashcampay.com';
  });
  afterAll(() => {
    process.env.CORS_ORIGINS = saved;
  });

  it('solo la allowlist recibe cabeceras CORS', () => {
    expect(isOriginAllowed('https://app.dashcampay.com')).toBe(true);
    expect(isOriginAllowed('https://evil.example')).toBe(false);
  });

  it('sin Origin no se emiten cabeceras CORS', () => {
    expect(isOriginAllowed(undefined)).toBe(false);
    expect(isOriginAllowed('')).toBe(false);
  });
});

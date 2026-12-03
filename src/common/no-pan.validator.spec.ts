import { contienePan } from './no-pan.validator';

describe('contienePan (T-B6)', () => {
  it('detecta PAN de prueba con y sin separadores', () => {
    expect(contienePan('4111111111111111')).toBe(true);
    expect(contienePan('4111 1111 1111 1111')).toBe(true);
    expect(contienePan('ord-5555-5555-5555-4444-x')).toBe(true);
  });

  it('no marca identificadores normales', () => {
    expect(contienePan('R-000123456')).toBe(false);
    expect(contienePan('a1b2c3d4-e5f6-47a8-9b0c-1d2e3f4a5b6c')).toBe(false);
    expect(contienePan('1234')).toBe(false);
    expect(contienePan(undefined)).toBe(false);
  });
});

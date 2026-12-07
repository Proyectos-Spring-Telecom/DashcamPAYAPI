import { SecurityFlags } from './security-flags';

describe('SecurityFlags', () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });

  it('idempotencyKey: ausente = enforce (V3-B-01)', () => {
    delete process.env.ENFORCE_IDEMPOTENCY_KEY;
    expect(SecurityFlags.idempotencyKey()).toBe(true);
    process.env.ENFORCE_IDEMPOTENCY_KEY = 'false';
    expect(SecurityFlags.idempotencyKey()).toBe(false);
    process.env.ENFORCE_IDEMPOTENCY_KEY = 'TRUE';
    expect(SecurityFlags.idempotencyKey()).toBe(true);
  });

  it('tpvCardEnabled: opt-in, ausente = apagado (T-C1)', () => {
    delete process.env.TPV_CARD_ENABLED;
    expect(SecurityFlags.tpvCardEnabled()).toBe(false);
    process.env.TPV_CARD_ENABLED = '';
    expect(SecurityFlags.tpvCardEnabled()).toBe(false);
    process.env.TPV_CARD_ENABLED = 'yes';
    expect(SecurityFlags.tpvCardEnabled()).toBe(false);
    process.env.TPV_CARD_ENABLED = 'true';
    expect(SecurityFlags.tpvCardEnabled()).toBe(true);
  });
});

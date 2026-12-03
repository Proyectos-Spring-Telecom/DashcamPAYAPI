/**
 * Integración contra un Redis real (H-55 / WP-4.5). Se omite si no está
 * REDIS_TEST_URL; en CI corre contra el servicio Redis del workflow.
 * ¡Vacía la BD de Redis indicada!
 */
import { Redis } from 'ioredis';
import { MailCola, MAIL_COLA_NOMBRE } from './mail-cola';
import { ThrottlerStorageResiliente } from '../common/throttler-storage';

const URL = process.env.REDIS_TEST_URL;
const d = URL ? describe : describe.skip;
const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));

d('Integración con Redis real', () => {
  let r: Redis;
  beforeAll(async () => {
    r = new Redis(URL!);
    await r.flushdb();
  });
  afterAll(() => r.disconnect());

  it('cola de correo: envía, reintenta transitorios y deja 5xx en failed', async () => {
    const intentos: Record<string, number> = {};
    const enviados: string[] = [];
    const perdidos: string[] = [];
    const cola = new MailCola(
      URL!,
      async (c) => {
        intentos[c.subject] = (intentos[c.subject] ?? 0) + 1;
        if (c.subject === 'transitorio' && intentos[c.subject] === 1) {
          throw Object.assign(new Error('421'), { responseCode: 421 });
        }
        if (c.subject === 'permanente') {
          throw Object.assign(new Error('550'), { responseCode: 550 });
        }
        enviados.push(c.subject);
      },
      (c) => perdidos.push(c.subject),
    );
    try {
      await esperar(300);
      for (const s of ['ok', 'transitorio', 'permanente']) {
        await cola.encolar({ to: 'a@example.com', subject: s, html: 'x' });
      }
      await esperar(7500); // primer reintento a los 5 s
      expect(enviados.sort()).toEqual(['ok', 'transitorio']);
      expect(intentos).toEqual({ ok: 1, transitorio: 2, permanente: 1 });
      expect(perdidos).toEqual(['permanente']);
      expect(await r.zcard(`bull:${MAIL_COLA_NOMBRE}:failed`)).toBe(1);
      expect(await r.zcard(`bull:${MAIL_COLA_NOMBRE}:completed`)).toBe(0);
    } finally {
      await cola.cerrar();
    }
  }, 20000);

  it('throttler: dos instancias comparten el contador', async () => {
    const a = ThrottlerStorageResiliente.desdeUrl(URL!);
    const b = ThrottlerStorageResiliente.desdeUrl(URL!);
    try {
      await esperar(300);
      await a.increment('k-int', 60000, 3, 60000, 'default');
      await b.increment('k-int', 60000, 3, 60000, 'default');
      const tercero = await a.increment('k-int', 60000, 3, 60000, 'default');
      const cuarto = await b.increment('k-int', 60000, 3, 60000, 'default');
      expect(tercero.totalHits).toBe(3);
      // blockDuration = ttl, como lo pasa ThrottlerGuard por defecto.
      expect(cuarto.isBlocked).toBe(true);
      expect(a.getFallos() + b.getFallos()).toBe(0);
    } finally {
      a.onModuleDestroy();
      b.onModuleDestroy();
    }
  });
});

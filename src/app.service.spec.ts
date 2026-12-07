import { ServiceUnavailableException } from '@nestjs/common';
import { AppService } from './app.service';

function ds(esperadas: string[], aplicadas: string[]) {
  return {
    migrations: esperadas.map((name) => ({ name })),
    query: jest.fn(async (sql: string) =>
      sql === 'SELECT 1' ? [{ 1: 1 }] : aplicadas.map((name) => ({ name })),
    ),
  } as any;
}

describe('AppService.ready (WP-4.4)', () => {
  it('ok cuando todas las migraciones están aplicadas', async () => {
    const s = new AppService(ds(['A1', 'B2'], ['A1', 'B2', 'Z9']));
    await expect(s.ready()).resolves.toEqual({ status: 'ok' });
  });

  it('503 si hay migraciones pendientes', async () => {
    const s = new AppService(ds(['A1', 'B2'], ['A1']));
    await expect(s.ready()).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});

import { ExecutionContext, NotFoundException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { DataSource } from 'typeorm';
import { TenantOwnershipGuard } from './tenant-ownership.guard';
import {
  TENANT_EXEMPT_KEY,
  TENANT_RESOURCE_KEY,
} from './tenant-resource.decorator';

function ctx(params: Record<string, string>): ExecutionContext {
  return {
    getHandler: () => ({}),
    getClass: () => ({}),
    switchToHttp: () => ({
      getRequest: () => ({
        params,
        method: 'GET',
        route: { path: '/x/:id' },
        user: { rol: 2, cliente: 7 },
      }),
    }),
  } as unknown as ExecutionContext;
}

describe('TenantOwnershipGuard (fail-closed)', () => {
  let reflector: Reflector;
  let guard: TenantOwnershipGuard;

  beforeEach(() => {
    reflector = new Reflector();
    guard = new TenantOwnershipGuard(reflector, {} as DataSource);
  });

  function meta(resource?: unknown, exempt?: string) {
    jest.spyOn(reflector, 'getAllAndOverride').mockImplementation((key) => {
      if (key === TENANT_RESOURCE_KEY) return resource;
      if (key === TENANT_EXEMPT_KEY) return exempt;
      return undefined;
    });
  }

  it('niega una ruta con :id sin @TenantResource ni @TenantExempt', async () => {
    meta();
    await expect(guard.canActivate(ctx({ id: '5' }))).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('deja pasar una ruta con :id y @TenantExempt', async () => {
    meta(undefined, 'Catálogo global sin IdCliente');
    await expect(guard.canActivate(ctx({ id: '5' }))).resolves.toBe(true);
  });

  it('deja pasar una ruta sin parámetro de objeto', async () => {
    meta();
    await expect(
      guard.canActivate(ctx({ page: '1', limit: '10' })),
    ).resolves.toBe(true);
  });

  describe('reservas TPV por claveIdempotencia (T-M1)', () => {
    const clave = 'a1b2c3d4-e5f6-47a8-9b0c-1d2e3f4a5b6c';

    function guardCon(rows: unknown[]) {
      const query = jest.fn((sql: string) =>
        Promise.resolve(sql.startsWith('CALL spGetClientes') ? [[]] : rows),
      );
      const g = new TenantOwnershipGuard(reflector, {
        query,
      } as unknown as DataSource);
      return { g, query };
    }

    it('permite cancelar una reserva de recarga del propio tenant', async () => {
      meta({ resolver: 'reservaRecargaByClave', idParam: 'claveIdempotencia' });
      const { g, query } = guardCon([{ IdCliente: 7 }]);
      await expect(
        g.canActivate(ctx({ claveIdempotencia: clave })),
      ).resolves.toBe(true);
      expect(query).toHaveBeenCalled();
    });

    it('404 si la reserva es de otro tenant', async () => {
      meta({ resolver: 'reservaRecargaByClave', idParam: 'claveIdempotencia' });
      const { g } = guardCon([{ IdCliente: 99 }]);
      await expect(
        g.canActivate(ctx({ claveIdempotencia: clave })),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('404 si la reserva no existe', async () => {
      meta({
        resolver: 'reservaDebitoTarjetaByClave',
        idParam: 'claveIdempotencia',
      });
      const { g } = guardCon([]);
      await expect(
        g.canActivate(ctx({ claveIdempotencia: clave })),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('404 sin consultar si la clave trae caracteres no permitidos', async () => {
      meta({ resolver: 'reservaRecargaByClave', idParam: 'claveIdempotencia' });
      const { g, query } = guardCon([{ IdCliente: 7 }]);
      await expect(
        g.canActivate(ctx({ claveIdempotencia: "x' OR '1'='1" })),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(query).not.toHaveBeenCalled();
    });
  });

  it('rechaza un id con formato inválido antes de consultar', async () => {
    meta({ resolver: 'monedero' });
    await expect(
      guard.canActivate(ctx({ id: '1 OR 1' })),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});

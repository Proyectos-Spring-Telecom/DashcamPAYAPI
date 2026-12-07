import { BitacoraLoggerService } from './bitacora.service';
import { bitacoraCanonicalEncadenado, hmacBitacora } from './bitacora-hmac';
import { Bitacora } from 'src/entities/Bitacora';

const SECRET = 'x'.repeat(40);

function fila(id: number, prev: string | null, legacy = false): Bitacora {
  const campos = {
    modulo: 'Transacciones',
    descripcion: `evento ${id}`,
    accion: 'CREATE',
    query: { id },
    estatus: 'SUCCESS',
    error: null,
    idUsuario: 1,
    idModulo: 25,
    fechaCreacion: new Date(Date.UTC(2026, 11, 3, 10, 0, id)),
  };
  const hash = hmacBitacora(
    bitacoraCanonicalEncadenado(campos, legacy ? null : prev),
    SECRET,
  );
  return {
    id,
    ...campos,
    hash,
    hashAnterior: legacy ? null : prev,
  } as unknown as Bitacora;
}

function cadena(n: number): Bitacora[] {
  const out: Bitacora[] = [];
  let prev: string | null = null;
  for (let i = 1; i <= n; i++) {
    const f = fila(i, prev);
    out.push(f);
    prev = f.hash;
  }
  return out;
}

function servicio(filas: Bitacora[]): BitacoraLoggerService {
  const qb: any = {
    where: () => qb,
    andWhere: () => qb,
    orderBy: () => qb,
    limit: () => qb,
    getMany: () => Promise.resolve(filas),
  };
  const repo = {
    createQueryBuilder: () => qb,
    query: () => Promise.resolve([]),
  };
  return new BitacoraLoggerService(
    repo as any,
    {} as any,
    { subscribers: [] } as any,
  );
}

describe('BitacoraLoggerService.verifyChain (N-09)', () => {
  const saved = process.env.BITACORA_HMAC_SECRET;
  beforeAll(() => {
    process.env.BITACORA_HMAC_SECRET = SECRET;
  });
  afterAll(() => {
    process.env.BITACORA_HMAC_SECRET = saved;
  });

  it('cadena íntegra → válida y devuelve el ancla', async () => {
    const filas = cadena(5);
    const r = await servicio(filas).verifyChain(1);
    expect(r.valido).toBe(true);
    expect(r.ultimoId).toBe(5);
    expect(r.ultimoHash).toBe(filas[4].hash);
  });

  it('detecta una fila borrada en medio', async () => {
    const filas = cadena(5);
    filas.splice(2, 1);
    const r = await servicio(filas).verifyChain(1);
    expect(r.valido).toBe(false);
    expect(r.primeraInvalida).toBe(4);
  });

  it('detecta una fila alterada', async () => {
    const filas = cadena(4);
    (filas[1] as any).descripcion = 'modificada';
    const r = await servicio(filas).verifyChain(1);
    expect(r).toMatchObject({ valido: false, primeraInvalida: 2 });
  });

  it('rechaza una fila legacy después del inicio de la cadena', async () => {
    const filas = cadena(3);
    filas.push(fila(4, null, true));
    const r = await servicio(filas).verifyChain(1);
    expect(r).toMatchObject({ valido: false, primeraInvalida: 4 });
  });
});

import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { PagoTerminalDto } from './pago-terminal.dto';
import { ConfirmarDebitoTarjetaDto } from './confirmar-debito-tarjeta.dto';

const base = {
  folio: 'R-000123456',
  orderId: 'ord_123-abc',
  montoCobrado: '100.00',
  naturalezaTarjeta: 'DEBITO',
};

function errores(obj: Record<string, unknown>): string[] {
  return validateSync(plainToInstance(PagoTerminalDto, obj)).map(
    (e) => e.property,
  );
}

describe('PagoTerminalDto (T-B6/T-B7)', () => {
  it('acepta evidencia válida', () => {
    expect(
      errores({ ...base, bin: '41111111', ultimos4: '1111', marca: 'VISA' }),
    ).toEqual([]);
  });

  it('rechaza BIN y últimos 4 no numéricos o con longitud incorrecta', () => {
    expect(errores({ ...base, bin: '4111' })).toContain('bin');
    expect(errores({ ...base, ultimos4: '11a1' })).toContain('ultimos4');
  });

  it('rechaza un PAN en un campo libre', () => {
    expect(errores({ ...base, marca: 'VISA 4111111111111111' })).toContain(
      'marca',
    );
  });

  it('rechaza orderId con caracteres de inyección y montos desmedidos', () => {
    expect(errores({ ...base, orderId: "x' OR 1=1" })).toContain('orderId');
    expect(errores({ ...base, montoCobrado: '99999999' })).toContain(
      'montoCobrado',
    );
  });
});

describe('ConfirmarDebitoTarjetaDto', () => {
  const ok = {
    claveIdempotencia: 'a1b2c3d4-e5f6-47a8-9b0c-1d2e3f4a5b6c',
    idViaje: 1,
    numeroSerieValidador: 'abc',
    cantidadPasajes: 1,
    monto: 12,
    idMetodoPago: 5,
    pagoTerminal: base,
  };
  const props = (o: Record<string, unknown>) =>
    validateSync(plainToInstance(ConfirmarDebitoTarjetaDto, o)).map(
      (e) => e.property,
    );

  it('acepta un payload válido', () => {
    expect(props(ok)).toEqual([]);
  });

  it('valida rangos de coordenadas, tope de monto y formato de clave', () => {
    expect(props({ ...ok, latitud: 200 })).toContain('latitud');
    expect(props({ ...ok, longitud: -500 })).toContain('longitud');
    expect(props({ ...ok, monto: 1e7 })).toContain('monto');
    expect(props({ ...ok, claveIdempotencia: 'abc' })).toContain(
      'claveIdempotencia',
    );
  });
});

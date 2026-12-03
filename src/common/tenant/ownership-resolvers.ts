import { DataSource } from 'typeorm';
import { ulid } from 'ulid';

/**
 * H-66: formato del identificador opaco (ULID = Crockford base32, 26 chars).
 * Compatible con el id numérico: el lookup acepta ambos durante la transición.
 */
export const PUBLIC_ID_REGEX = /^[0-9A-HJKMNP-TV-Z]{26}$/;
export const NUMERIC_ID_REGEX = /^\d{1,19}$/;

/** true si el identificador recibido tiene forma de PublicId (ULID). */
export function esPublicId(id: number | string): boolean {
  return typeof id === 'string' && PUBLIC_ID_REGEX.test(id);
}

/** Genera un identificador opaco (ULID) para una fila nueva. */
export function generarPublicId(): string {
  return ulid();
}

/**
 * Resolvers que aceptan tanto el id numérico como el PublicId por `:id`.
 * El guard relaja el formato SOLO para estos; el resto sigue en `^\d{1,19}$`.
 */
export const RESOLVERS_OPAQUE = new Set([
  'pasajero',
  'monedero',
  'transaccionDebito',
]);

/**
 * Datos del token relevantes para autorización multi-tenant.
 * Coinciden con lo que devuelve `JwtStrategy.validate`.
 */
export interface TenantUser {
  userId: number;
  cliente: number;
  rol: number;
  idOperador?: number;
}

/**
 * Un resolver decide si el recurso identificado por `id` pertenece al tenant
 * del usuario. Debe replicar EXACTAMENTE la regla de visibilidad que ya usan
 * los listados del módulo, para no cambiar lo que un usuario legítimo ve.
 *
 * @returns true si el recurso existe y es del tenant; false si no existe o no
 *          pertenece (el guard responde 404 en ambos casos, sin filtrar la
 *          existencia del recurso).
 */
export type OwnershipResolver = (
  ds: DataSource,
  id: number | string,
  user: TenantUser,
) => Promise<boolean>;

/** Rol Super Administrador: ve todo (equivale al `case 1` de los listados). */
export const ROL_SUPER_ADMIN = 1;
/** Rol Pasajero: su pertenencia es por `IdPasajero`, no por cliente. */
export const ROL_PASAJERO = 9;

/**
 * Conjunto de clientes visibles para el usuario (él mismo + descendientes),
 * usando el mismo `spGetClientes` que los listados.
 */
type Queryable = {
  query: (sql: string, params?: unknown[]) => Promise<unknown>;
};

const hierarchyCache = new Map<number, { ids: number[]; exp: number }>();
const HIERARCHY_TTL_MS = Number(
  process.env.CLIENTES_HIERARCHY_TTL_MS ?? 60_000,
);

export function invalidateClientesPermitidos(cliente?: number): void {
  if (cliente == null) {
    hierarchyCache.clear();
    return;
  }
  hierarchyCache.delete(Number(cliente));
}

export async function clientesPermitidos(
  ds: Queryable,
  cliente: number,
): Promise<number[]> {
  const key = Number(cliente);
  if (!Number.isFinite(key) || key <= 0) return [];

  const now = Date.now();
  const hit = hierarchyCache.get(key);
  if (hit && hit.exp > now) {
    return hit.ids.slice();
  }

  const result = await ds.query('CALL spGetClientes(?);', [key]);
  const filas = Array.isArray(result) ? ((result as unknown[])[0] ?? []) : [];
  const seen = new Set<number>();
  const ids: number[] = [];
  for (const row of filas as Array<{ Id?: number | string }>) {
    const n = Number(row?.Id);
    if (!Number.isFinite(n) || n <= 0 || seen.has(n)) continue;
    seen.add(n);
    ids.push(n);
  }
  if (!seen.has(key)) {
    ids.push(key);
  }
  hierarchyCache.set(key, { ids, exp: now + HIERARCHY_TTL_MS });
  return ids.slice();
}

export async function clienteHijosDesdeSp(
  ds: Queryable,
  cliente: number,
): Promise<{ ids: number[]; placeholders: string; data?: unknown[] }> {
  const ids = await clientesPermitidos(ds, cliente);
  if (ids.length === 0) {
    // Sentinel: evita `IN ()` inválido; ningún Id real es -1.
    return { ids: [-1], placeholders: '?', data: [] };
  }
  return { ids, placeholders: ids.map(() => '?').join(', ') };
}

/** true si hay ids de tenant reales (no el sentinel vacío). */
export function tieneIdsTenant(ids?: number[] | null): boolean {
  return (
    Array.isArray(ids) &&
    ids.length > 0 &&
    !(ids.length === 1 && Number(ids[0]) === -1)
  );
}

/** Id del pasajero asociado al usuario del token (para rol Pasajero). */
async function pasajeroIdDeUsuario(
  ds: DataSource,
  userId: number,
): Promise<number | null> {
  const filas = await ds.query(
    'SELECT Id FROM Pasajeros WHERE IdUsuario = ? ORDER BY Id ASC LIMIT 1',
    [userId],
  );
  return filas?.[0]?.Id != null ? Number(filas[0].Id) : null;
}

/** ¿El IdCliente dado está dentro de los clientes permitidos del usuario? */
async function clienteEnAlcance(
  ds: DataSource,
  user: TenantUser,
  idCliente: number | null,
): Promise<boolean> {
  if (idCliente == null) return false;
  const permitidos = await clientesPermitidos(ds, user.cliente);
  return permitidos.includes(Number(idCliente));
}

/**
 * Regla para recursos que cuelgan de un monedero (monedero, pasajero,
 * transacciones): rol Pasajero pertenece por `IdPasajero`; el resto por
 * `IdCliente`. Replica el `case 9` de esos listados.
 */
async function pertenecePorClienteOPasajero(
  ds: DataSource,
  user: TenantUser,
  idCliente: number | null,
  idPasajero: number | null,
): Promise<boolean> {
  if (Number(user.rol) === ROL_PASAJERO) {
    const pid = await pasajeroIdDeUsuario(ds, user.userId);
    return pid !== null && idPasajero !== null && Number(idPasajero) === pid;
  }
  return clienteEnAlcance(ds, user, idCliente);
}

/**
 * Factory: resolver cuya `sql` recibe el id y devuelve una fila con `IdCliente`
 * (directo o vía joins). La pertenencia es por cliente (self + descendientes).
 * Sirve para todos los recursos operativos scopeados por cliente.
 */
function porIdCliente(sql: string): OwnershipResolver {
  return async (ds, id, user) => {
    const row = (await ds.query(sql, [id]))?.[0];
    if (!row) return false;
    return clienteEnAlcance(
      ds,
      user,
      row.IdCliente != null ? Number(row.IdCliente) : null,
    );
  };
}

/**
 * Factory: resolver cuya `sql` devuelve `IdCliente` e `IdPasajero`. Aplica la
 * regla cliente-o-pasajero (para recursos que cuelgan del monedero).
 */
function porClienteOPasajero(sql: string): OwnershipResolver {
  return async (ds, id, user) => {
    const row = (await ds.query(sql, [id]))?.[0];
    if (!row) return false;
    return pertenecePorClienteOPasajero(
      ds,
      user,
      row.IdCliente != null ? Number(row.IdCliente) : null,
      row.IdPasajero != null ? Number(row.IdPasajero) : null,
    );
  };
}

/**
 * Registro central de resolvers de pertenencia por recurso.
 * Se referencian por nombre desde `@TenantResource('<nombre>')`.
 *
 * Cada SQL replica el join de pertenencia que ya usa el listado del módulo
 * (fuente de verdad), para no cambiar lo que ve un usuario legítimo.
 */
export const ownershipResolvers: Record<string, OwnershipResolver> = {
  // --- El recurso ES un cliente: debe estar dentro del alcance del token ---
  cliente: async (ds, id, user) => clienteEnAlcance(ds, user, Number(id)),

  // --- Recursos que cuelgan del monedero (rol Pasajero por IdPasajero) ---
  // H-66: acepta Id numérico o PublicId (ULID). Columna elegida desde lista
  // fija interna, no desde entrada del usuario (el valor viaja por `?`).
  monedero: async (ds, id, user) => {
    const col = esPublicId(id) ? 'PublicId' : 'Id';
    const row = (
      await ds.query(
        'SELECT IdCliente, IdPasajero FROM Monederos WHERE ' +
          col +
          ' = ? LIMIT 1',
        [id],
      )
    )?.[0];
    if (!row) return false;
    return pertenecePorClienteOPasajero(
      ds,
      user,
      row.IdCliente != null ? Number(row.IdCliente) : null,
      row.IdPasajero != null ? Number(row.IdPasajero) : null,
    );
  },
  monederoBySerie: async (ds, id, user) => {
    const row = (
      await ds.query(
        'SELECT IdCliente, IdPasajero FROM Monederos WHERE NumeroSerie = ? OR IdCard = ? LIMIT 1',
        [id, id],
      )
    )?.[0];
    if (!row) return false;
    return pertenecePorClienteOPasajero(
      ds,
      user,
      row.IdCliente != null ? Number(row.IdCliente) : null,
      row.IdPasajero != null ? Number(row.IdPasajero) : null,
    );
  },
  // H-66: acepta Id numérico o PublicId (ULID) del pasajero.
  pasajero: async (ds, id, user) => {
    if (Number(user.rol) === ROL_PASAJERO) {
      const pid = await pasajeroIdDeUsuario(ds, user.userId);
      if (pid === null) return false;
      if (esPublicId(id)) {
        const prop = (
          await ds.query(
            'SELECT Id FROM Pasajeros WHERE PublicId = ? LIMIT 1',
            [id],
          )
        )?.[0];
        return prop?.Id != null && Number(prop.Id) === pid;
      }
      return Number(id) === pid;
    }
    // Otros roles: el pasajero pertenece vía el cliente de su monedero.
    const col = esPublicId(id) ? 'p.PublicId' : 'p.Id';
    const row = (
      await ds.query(
        'SELECT m.IdCliente AS IdCliente' +
          ' FROM Pasajeros p' +
          ' INNER JOIN Monederos m ON m.IdPasajero = p.Id' +
          ' WHERE ' +
          col +
          ' = ?' +
          ' ORDER BY m.Id ASC LIMIT 1',
        [id],
      )
    )?.[0];
    if (!row) return false;
    return clienteEnAlcance(
      ds,
      user,
      row.IdCliente != null ? Number(row.IdCliente) : null,
    );
  },
  // H-66: acepta Id numérico o PublicId (ULID) de la transacción débito.
  transaccionDebito: async (ds, id, user) => {
    const col = esPublicId(id) ? 'td.PublicId' : 'td.Id';
    const row = (
      await ds.query(
        // V2-22: dueño al momento de la operación (snapshot); filas sin
        // snapshot (previas a la migración 20) caen al dueño actual.
        'SELECT CASE WHEN td.IdClienteDueno IS NOT NULL THEN td.IdClienteDueno ELSE m.IdCliente END AS IdCliente,' +
          ' CASE WHEN td.IdClienteDueno IS NOT NULL THEN td.IdPasajeroDueno ELSE m.IdPasajero END AS IdPasajero' +
          ' FROM TransaccionesDebito td' +
          ' LEFT JOIN Monederos m ON td.NumeroSerieMonedero = m.NumeroSerie' +
          ' WHERE ' +
          col +
          ' = ? LIMIT 1',
        [id],
      )
    )?.[0];
    if (!row) return false;
    return pertenecePorClienteOPasajero(
      ds,
      user,
      row.IdCliente != null ? Number(row.IdCliente) : null,
      row.IdPasajero != null ? Number(row.IdPasajero) : null,
    );
  },
  transaccionRecarga: porClienteOPasajero(
    // V2-22: snapshot del dueño; sin snapshot, dueño actual.
    `SELECT CASE WHEN tr.IdClienteDueno IS NOT NULL THEN tr.IdClienteDueno ELSE m.IdCliente END AS IdCliente,
            CASE WHEN tr.IdClienteDueno IS NOT NULL THEN tr.IdPasajeroDueno ELSE m.IdPasajero END AS IdPasajero
       FROM TransaccionesRecarga tr
       LEFT JOIN Monederos m ON tr.NumeroSerieMonedero = m.NumeroSerie
      WHERE tr.Id = ? LIMIT 1`,
  ),

  // --- Reservas TPV (T-M1): id = ClaveIdempotencia (texto) ---
  // Recarga: el tenant es el del monedero reservado.
  reservaRecargaByClave: porIdCliente(
    `SELECT m.IdCliente AS IdCliente
       FROM ReservasRecarga r
       INNER JOIN Monederos m ON m.NumeroSerie = r.NumeroSerieMonedero
      WHERE r.ClaveIdempotencia = ? LIMIT 1`,
  ),
  // Débito: el tenant es el del viaje reservado.
  reservaDebitoTarjetaByClave: porIdCliente(
    `SELECT vi.IdCliente AS IdCliente
       FROM ReservasDebitoTarjeta r
       INNER JOIN Viajes vi ON vi.Id = r.IdViaje
      WHERE r.ClaveIdempotencia = ? LIMIT 1`,
  ),

  // --- Recursos con IdCliente directo ---
  vehiculo: porIdCliente(
    'SELECT IdCliente FROM Vehiculos WHERE Id = ? LIMIT 1',
  ),
  instalacion: porIdCliente(
    'SELECT IdCliente FROM Instalaciones WHERE Id = ? LIMIT 1',
  ),
  taller: porIdCliente('SELECT IdCliente FROM Talleres WHERE Id = ? LIMIT 1'),
  transbordo: porIdCliente(
    'SELECT IdCliente FROM TransbordosPermitidos WHERE Id = ? LIMIT 1',
  ),
  turno: porIdCliente('SELECT IdCliente FROM Turnos WHERE Id = ? LIMIT 1'),
  validador: porIdCliente(
    'SELECT IdCliente FROM Validadores WHERE Id = ? LIMIT 1',
  ),
  zona: porIdCliente('SELECT IdCliente FROM Zonas WHERE Id = ? LIMIT 1'),
  contador: porIdCliente(
    'SELECT IdCliente FROM Contadores WHERE Id = ? LIMIT 1',
  ),
  usuario: porIdCliente('SELECT IdCliente FROM Usuarios WHERE Id = ? LIMIT 1'),
  viaje: porIdCliente('SELECT IdCliente FROM Viajes WHERE Id = ? LIMIT 1'),
  catTipoPasajero: porIdCliente(
    'SELECT IdCliente FROM CatTiposPasajeros WHERE Id = ? LIMIT 1',
  ),
  historicoInstalacion: porIdCliente(
    'SELECT IdCliente FROM HistoricoInstalaciones WHERE Id = ? LIMIT 1',
  ),

  // --- Recursos con IdCliente transitivo (mismo join que su listado) ---
  operador: porIdCliente(
    `SELECT u.IdCliente AS IdCliente
       FROM Operadores o
       INNER JOIN Usuarios u ON o.IdUsuario = u.Id
      WHERE o.Id = ? LIMIT 1`,
  ),
  licencia: porIdCliente(
    `SELECT u.IdCliente AS IdCliente
       FROM Licencias l
       INNER JOIN Operadores o ON l.IdOperador = o.Id
       INNER JOIN Usuarios u ON o.IdUsuario = u.Id
      WHERE l.Id = ? LIMIT 1`,
  ),
  ruta: porIdCliente(
    `SELECT z.IdCliente AS IdCliente
       FROM Rutas ru
       INNER JOIN Zonas z ON ru.IdZona = z.Id
      WHERE ru.Id = ? LIMIT 1`,
  ),
  variante: porIdCliente(
    `SELECT z.IdCliente AS IdCliente
       FROM Variantes v
       INNER JOIN Rutas ru ON v.IdRuta = ru.Id
       INNER JOIN Zonas z ON ru.IdZona = z.Id
      WHERE v.Id = ? LIMIT 1`,
  ),
  tarifa: porIdCliente(
    `SELECT z.IdCliente AS IdCliente
       FROM Tarifas t
       INNER JOIN Variantes v ON t.IdVariante = v.Id
       INNER JOIN Rutas ru ON v.IdRuta = ru.Id
       INNER JOIN Zonas z ON ru.IdZona = z.Id
      WHERE t.Id = ? LIMIT 1`,
  ),
  verificacion: porIdCliente(
    `SELECT i.IdCliente AS IdCliente
       FROM Verificaciones ve
       INNER JOIN Instalaciones i ON ve.IdInstalacion = i.Id
      WHERE ve.Id = ? LIMIT 1`,
  ),
  incidente: porIdCliente(
    `SELECT i.IdCliente AS IdCliente
       FROM Incidentes inc
       INNER JOIN Instalaciones i ON inc.IdInstalacion = i.Id
      WHERE inc.Id = ? LIMIT 1`,
  ),
  mantenimientoCombustible: porIdCliente(
    `SELECT i.IdCliente AS IdCliente
       FROM MantenimientoCombustible mc
       INNER JOIN Instalaciones i ON mc.IdInstalacion = i.Id
      WHERE mc.Id = ? LIMIT 1`,
  ),
  mantenimientoKilometraje: porIdCliente(
    `SELECT i.IdCliente AS IdCliente
       FROM MantenimientoKilometraje mk
       INNER JOIN Instalaciones i ON mk.IdInstalacion = i.Id
      WHERE mk.Id = ? LIMIT 1`,
  ),
  mantenimientoVehicular: porIdCliente(
    `SELECT i.IdCliente AS IdCliente
       FROM MantenimientoVehicular mv
       INNER JOIN Instalaciones i ON mv.IdInstalacion = i.Id
      WHERE mv.Id = ? LIMIT 1`,
  ),
  posicion: porIdCliente(
    `SELECT d.IdCliente AS IdCliente
       FROM Posiciones p
       INNER JOIN Validadores d ON p.NumeroSerieValidador = d.NumeroSerie
      WHERE p.Id = ? LIMIT 1`,
  ),
  conteoPasajero: porIdCliente(
    `SELECT bv.IdCliente AS IdCliente
       FROM ConteoPasajeros cp
       INNER JOIN Contadores bv ON cp.NumeroSerieContador = bv.NumeroSerie
      WHERE cp.Id = ? LIMIT 1`,
  ),
  usuarioInstalacion: porIdCliente(
    `SELECT i.IdCliente AS IdCliente
       FROM UsuariosInstalaciones ui
       INNER JOIN Instalaciones i ON ui.IdInstalacion = i.Id
      WHERE ui.Id = ? LIMIT 1`,
  ),
  usuarioZona: porIdCliente(
    `SELECT z.IdCliente AS IdCliente
       FROM UsuariosZonas uz
       INNER JOIN Zonas z ON uz.IdZona = z.Id
      WHERE uz.Id = ? LIMIT 1`,
  ),
  bitacoraEntry: porIdCliente(
    `SELECT u.IdCliente AS IdCliente
       FROM Bitacora b
       INNER JOIN Usuarios u ON b.IdUsuario = u.Id
      WHERE b.Id = ? LIMIT 1`,
  ),
};

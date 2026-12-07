import { clienteHijosDesdeSp, tieneIdsTenant } from 'src/common/tenant/ownership-resolvers';
import {
  ForbiddenException,
  HttpException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
  OnModuleDestroy,
} from '@nestjs/common';
import { CreateBitacoraDto } from './dto/create-bitacora.dto';
import {
  bitacoraCanonical,
  bitacoraCanonicalEncadenado,
  coerceBitacoraQuery,
  hashesIguales,
  hmacBitacora,
} from './bitacora-hmac';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { Bitacora } from 'src/entities/Bitacora';
import {
  DataSource,
  EntityManager,
  EntitySubscriberInterface,
  Repository,
} from 'typeorm';
import { ApiResponseCommon } from 'src/common/ApiResponse';
import { Clientes } from 'src/entities/Clientes';

type BitacoraArgs = Parameters<BitacoraLoggerService['logToBitacora']>;
const PENDIENTES = 'bitacoraPendiente';

@Injectable()
export class BitacoraLoggerService implements OnModuleDestroy {
  private readonly logger = new Logger(BitacoraLoggerService.name);
  /** Escrituras en serie dentro del proceso; el GET_LOCK del encadenamiento queda fuera de la ruta del cobro. */
  private cola: Promise<void> = Promise.resolve();

  constructor(
    @InjectRepository(Bitacora)
    private readonly bitacoraRepository: Repository<Bitacora>,
    @InjectRepository(Clientes)
    private readonly clienteRepository: Repository<Clientes>,
    @InjectDataSource()
    private readonly dataSource: DataSource,
  ) {
    this.dataSource.subscribers.push(this.subscriberTransacciones());
  }

  /**
   * Registro de bitácora que no bloquea ni revierte al llamador (R2).
   * Dentro de una transacción queda pendiente y se encola solo si la
   * transacción externa confirma; si revierte, se descarta. Un fallo de la
   * bitácora se loguea y nunca deshace el cobro.
   */
  registrar(args: BitacoraArgs, manager?: EntityManager): void {
    const qr = manager?.queryRunner;
    if (qr?.isTransactionActive) {
      const pendientes: BitacoraArgs[] = (qr.data[PENDIENTES] ??= []);
      pendientes.push(args);
      return;
    }
    this.encolar(args);
  }

  /** V3-C-01: escrituras de bitácora perdidas desde el arranque. */
  private fallosEscritura = 0;

  /** Para health/monitoreo: cuántos eventos no se pudieron registrar. */
  getFallosEscritura(): number {
    return this.fallosEscritura;
  }

  private encolar(args: BitacoraArgs): void {
    this.cola = this.cola
      .then(() => this.escribirConReintentos(args))
      .catch((error) => {
        // V3-C-01: fail-open (no revierte el cobro) pero visible: contador,
        // log de nivel error con los datos mínimos para reconstruir el evento.
        this.fallosEscritura++;
        const [modulo, descripcion, accion, , idUsuario, idModulo, estatus] =
          args;
        this.logger.error(
          `BITACORA_PERDIDA total=${this.fallosEscritura} modulo=${String(
            modulo,
          )} accion=${String(accion)} idUsuario=${String(
            idUsuario,
          )} idModulo=${String(idModulo)} estatus=${String(
            estatus,
          )} descripcion=${JSON.stringify(String(descripcion ?? '').slice(0, 200))}: ${
            (error as Error)?.message
          }`,
        );
      });
  }

  private async escribirConReintentos(args: BitacoraArgs): Promise<void> {
    const esperas = [0, 200, 1000];
    let ultimo: unknown;
    for (const ms of esperas) {
      if (ms) await new Promise((r) => setTimeout(r, ms));
      try {
        await this.logToBitacora(...args);
        return;
      } catch (error) {
        ultimo = error;
      }
    }
    throw ultimo;
  }

  private subscriberTransacciones(): EntitySubscriberInterface {
    return {
      // Con savepoints el evento también llega al liberar uno: solo cuenta el COMMIT externo.
      afterTransactionCommit: (event) => {
        const qr = event.queryRunner;
        if (qr.isTransactionActive) return;
        const pendientes = qr.data?.[PENDIENTES] as BitacoraArgs[] | undefined;
        if (!pendientes?.length) return;
        delete qr.data[PENDIENTES];
        pendientes.forEach((args) => this.encolar(args));
      },
      afterTransactionRollback: (event) => {
        const qr = event.queryRunner;
        if (!qr.isTransactionActive && qr.data) delete qr.data[PENDIENTES];
      },
    };
  }

  /** Espera a que la cola termine antes de apagar el proceso. */
  async onModuleDestroy(): Promise<void> {
    await this.cola;
  }
  createBitacora(_createBitacoraDto: CreateBitacoraDto) {
    return 'This action adds a new bitacora';
  }

  //funcion para obtener los clientes hijos
  private async clienteHijos(cliente: number) {
    return clienteHijosDesdeSp(this.clienteRepository.manager, cliente);
  }

  async findAllListBitacora(cliente: number, rol: number) {
    try {
      let bitacora;
      switch (rol) {
        case 1:
          // Consulta de datos listado Usuario SuperAdministrador
          bitacora = await this.bitacoraRepository.query(
            `
SELECT
  -- Bitácora
  b.Id AS id,
  b.Modulo AS modulo,
  b.Descripcion AS descripcion,
  b.Accion AS accion,
  b.Query AS query,
  b.FechaCreacion AS fechaCreacion,
  b.Estatus AS estatus,
  b.Error AS error,

  -- Usuario
  u.Id AS idUsuario,
  u.Nombre AS nombreUsuario,
  u.ApellidoPaterno AS apellidoPaternoUsuario,
  u.ApellidoMaterno AS apellidoMaternoUsuario,
  u.UserName AS UserNameUsuario,
  u.Estatus AS estatusUsuario,

  -- Módulo
  m.Id AS idModulo,
  m.Nombre AS nombreModulo,
  m.Descripcion AS descripcionModulo

FROM Bitacora b
INNER JOIN Usuarios u ON b.IdUsuario = u.Id
INNER JOIN Modulos m ON b.IdModulo = m.Id



ORDER BY b.FechaCreacion DESC;
            `,
          );
          break;

        case 3:
        default:
          // Consulta de datos listado resto Usuario
          const { ids, placeholders } = await this.clienteHijos(cliente);
          bitacora = await this.bitacoraRepository.query(
            `
SELECT
  -- Bitácora
  b.Id AS id,
  b.Modulo AS modulo,
  b.Descripcion AS descripcion,
  b.Accion AS accion,
  b.Query AS query,
  b.FechaCreacion AS fechaCreacion,
  b.Estatus AS estatus,
  b.Error AS error,

  -- Usuario
  u.Id AS idUsuario,
  u.Nombre AS nombreUsuario,
  u.ApellidoPaterno AS apellidoPaternoUsuario,
  u.ApellidoMaterno AS apellidoMaternoUsuario,
  u.UserName AS UserNameUsuario,
  u.Estatus AS estatusUsuario,

  -- Módulo
  m.Id AS idModulo,
  m.Nombre AS nombreModulo,
  m.Descripcion AS descripcionModulo

FROM Bitacora b
INNER JOIN Usuarios u ON b.IdUsuario = u.Id
INNER JOIN Modulos m ON b.IdModulo = m.Id
WHERE u.IdCliente IN (${placeholders})   -- 🔹 aquí colocas el ID del cliente que quieres consultar

ORDER BY b.FechaCreacion DESC;
            `,
            [...ids],
          );
          break;
      }

      const data = bitacora.map((item) => this.presentBitacora(item));

      const result: ApiResponseCommon = {
        data: data,
      };
      return result;
    } catch (error) {
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        'Ocurrió un error al obtener las bitácoras listado.',
      );
    }
  }

  async findAll(cliente: number, rol: number, page: number, limit: number) {
    try {
      const offset = (page - 1) * limit;
      let totalResult;
      let bitacora;

      switch (rol) {
        case 1:
          // Consulta de datos paginados Usuario SuperAdministrador
          bitacora = await this.bitacoraRepository.query(
            `
SELECT
  -- Bitácora
  b.Id AS id,
  b.Modulo AS modulo,
  b.Descripcion AS descripcion,
  b.Accion AS accion,
  b.Query AS query,
  b.FechaCreacion AS fechaCreacion,
  b.Estatus AS estatus,
  b.Error AS error,

  -- Usuario
  u.Id AS idUsuario,
  u.Nombre AS nombreUsuario,
  u.ApellidoPaterno AS apellidoPaternoUsuario,
  u.ApellidoMaterno AS apellidoMaternoUsuario,
  u.UserName AS UserNameUsuario,
  u.Estatus AS estatusUsuario,

  -- Módulo
  m.Id AS idModulo,
  m.Nombre AS nombreModulo,
  m.Descripcion AS descripcionModulo

FROM Bitacora b
INNER JOIN Usuarios u ON b.IdUsuario = u.Id
INNER JOIN Modulos m ON b.IdModulo = m.Id



ORDER BY b.FechaCreacion DESC
LIMIT ? OFFSET ?;
            `,
            [limit, offset],
          );

          // Query para total (sin paginación)
          totalResult = await this.bitacoraRepository.query(
            `
  SELECT COUNT(*) AS total
 FROM Bitacora b
INNER JOIN Usuarios u ON b.IdUsuario = u.Id
INNER JOIN Modulos m ON b.IdModulo = m.Id
  `,
          );
          break;

        case 3:
        default:
          // Consulta de datos paginados resto Usuario
          const { ids, placeholders } = await this.clienteHijos(cliente);
          bitacora = await this.bitacoraRepository.query(
            `
SELECT
  -- Bitácora
  b.Id AS id,
  b.Modulo AS modulo,
  b.Descripcion AS descripcion,
  b.Accion AS accion,
  b.Query AS query,
  b.FechaCreacion AS fechaCreacion,
  b.Estatus AS estatus,
  b.Error AS error,

  -- Usuario
  u.Id AS idUsuario,
  u.Nombre AS nombreUsuario,
  u.ApellidoPaterno AS apellidoPaternoUsuario,
  u.ApellidoMaterno AS apellidoMaternoUsuario,
  u.UserName AS UserNameUsuario,
  u.Estatus AS estatusUsuario,

  -- Módulo
  m.Id AS idModulo,
  m.Nombre AS nombreModulo,
  m.Descripcion AS descripcionModulo

FROM Bitacora b
INNER JOIN Usuarios u ON b.IdUsuario = u.Id
INNER JOIN Modulos m ON b.IdModulo = m.Id

WHERE u.IdCliente IN (${placeholders})   -- 🔹 aquí colocas el ID del cliente que quieres consultar

ORDER BY b.FechaCreacion DESC
LIMIT ? OFFSET ?;
            `,
            [...ids, limit, offset],
          );

          // Query para total (sin paginación)
          totalResult = await this.bitacoraRepository.query(
            `
  SELECT COUNT(*) AS total
 FROM Bitacora b
INNER JOIN Usuarios u ON b.IdUsuario = u.Id
INNER JOIN Modulos m ON b.IdModulo = m.Id
WHERE u.IdCliente IN (${placeholders})   -- 🔹 aquí colocas el ID del cliente que quieres consultar
  `,
            [...ids],
          );
          break;
      }

      const total = Number(totalResult[0]?.total ?? 0);

      const data = bitacora.map((item) => this.presentBitacora(item));
      const result: ApiResponseCommon = {
        data: data,
        paginated: {
          total: total,
          page,
          lastPage: Math.ceil(total / limit),
        },
      };
      return result;
    } catch (error) {
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        'Ocurrió un error al obtener las bitácoras paginada.',
      );
    }
  }

  async findOne(id: number, cliente = 0, rol = 1) {
    try {
      let whereSql = 'WHERE b.Id = ?';
      let params: Array<number> = [id];
      if (Number(rol) !== 1) {
        const { ids, placeholders } = await this.clienteHijos(cliente);
        if (!tieneIdsTenant(ids)) {
          throw new NotFoundException('Bitácora no encontrada');
        }
        whereSql += ` AND u.IdCliente IN (${placeholders})`;
        params = [id, ...ids];
      }

      const bitacora = await this.bitacoraRepository.query(
        `
SELECT
  -- Bitácora
  b.Id AS id,
  b.Modulo AS modulo,
  b.Descripcion AS descripcion,
  b.Accion AS accion,
  b.Query AS query,
  b.FechaCreacion AS fechaCreacion,
  b.Estatus AS estatus,
  b.Error AS error,

  -- Usuario
  u.Id AS idUsuario,
  u.Nombre AS nombreUsuario,
  u.ApellidoPaterno AS apellidoPaternoUsuario,
  u.ApellidoMaterno AS apellidoMaternoUsuario,
  u.UserName AS UserNameUsuario,
  u.Estatus AS estatusUsuario,

  -- Módulo
  m.Id AS idModulo,
  m.Nombre AS nombreModulo,
  m.Descripcion AS descripcionModulo

FROM Bitacora b
INNER JOIN Usuarios u ON b.IdUsuario = u.Id
INNER JOIN Modulos m ON b.IdModulo = m.Id

${whereSql}

ORDER BY b.FechaCreacion DESC;
            `,
        params,
      );

      if (bitacora.length === 0) {
        throw new NotFoundException(`Bitácora con ID: ${id} no encontrada.`);
      }

      const data = bitacora.map((item) => this.presentBitacora(item));

      return { data: data };
    } catch (error) {
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException({
        message: 'Ocurrió un error al obtener las bitácoras paginada.',
      });
    }
  }

  async logToBitacora(
    modulo: string,
    descripcion: string,
    accion: string,
    query: object,
    idUsuario: number,
    idModulo: number,
    estatus?: string,
    error?: string,
  ) {
    // M-013: segundos enteros. FechaCreacion es DATETIME(0) y MySQL REDONDEA
    // los milisegundos (>= 500 sube un segundo), mientras el hash los truncaba:
    // cerca de la mitad de los registros verificaban como "alterados".
    const fechaCreacion = new Date(Math.floor(Date.now() / 1000) * 1000);
    const querySanitizado = this.sanitizeQuery(query);

    const descripcionSafe = this.truncate(descripcion, 250);
    const moduloSafe = this.truncate(modulo, 100);
    const accionSafe = this.truncate(accion, 45);
    const errorSafe = this.safeBitacoraError(error);

    const campos = {
      modulo: moduloSafe,
      descripcion: descripcionSafe,
      accion: accionSafe,
      query: querySanitizado,
      estatus: estatus ?? null,
      error: errorSafe ?? null,
      idUsuario,
      idModulo,
      fechaCreacion,
    };
    const secret = process.env.BITACORA_HMAC_SECRET as string;

    const runner = this.dataSource.createQueryRunner();
    await runner.connect();
    await runner.startTransaction();
    try {
      const lock: Array<{ ok?: number | string | null }> = await runner.query(
        `SELECT GET_LOCK('dashcam_bitacora_chain', 10) AS ok`,
      );
      if (Number(lock?.[0]?.ok) !== 1) {
        throw new InternalServerErrorException(
          'No se pudo registrar la bitácora.',
        );
      }
      const previa: Array<{ Hash?: string | null }> = await runner.query(
        'SELECT Hash FROM Bitacora ORDER BY Id DESC LIMIT 1',
      );
      const hashAnterior = previa[0]?.Hash ?? null;
      const hash = hmacBitacora(
        bitacoraCanonicalEncadenado(campos, hashAnterior),
        secret,
      );
      const registro = runner.manager.getRepository(Bitacora).create({
        ...campos,
        hash,
        hashAnterior,
      });
      await runner.manager.getRepository(Bitacora).save(registro);
      await runner.commitTransaction();
    } catch (error) {
      await runner.rollbackTransaction();
      if (error instanceof HttpException) throw error;
      throw new InternalServerErrorException(
        'No se pudo registrar la bitácora.',
      );
    } finally {
      try {
        await runner.query(`SELECT RELEASE_LOCK('dashcam_bitacora_chain')`);
      } catch {
        // Si la conexión ya se cerró, el candado se suelta con ella.
      }
      await runner.release();
    }
  }

  private presentBitacora(item: Record<string, unknown>) {
    return {
      ...item,
      id: Number(item.id),
      idUsuario: Number(item.idUsuario),
      idModulo: Number(item.idModulo),
      error: this.safeBitacoraError(
        item.error == null ? undefined : String(item.error),
      ) ?? null,
      query: this.redactStoredQuery(item.query),
    };
  }

  private redactStoredQuery(query: unknown): unknown {
    if (query == null || query === '') return query ?? null;
    let parsed: unknown = query;
    if (typeof query === 'string') {
      try {
        parsed = JSON.parse(query);
      } catch {
        return {};
      }
    }
    if (!parsed || typeof parsed !== 'object') return {};
    return this.sanitizeQuery(parsed);
  }

  /** No persistir ni mostrar texto del driver, de SQL ni de la red. */
  private safeBitacoraError(error?: string): string | undefined {
    if (!error) return undefined;
    const text = String(error);
    if (
      /queryfailed|sql syntax|unknown column|duplicate entry|ER_[A-Z0-9_]+|econnreset|econnrefused|sqlstate|deadlock|cannot add or update a child row/i.test(
        text,
      )
    ) {
      return 'Error interno';
    }
    return this.truncate(text, 200);
  }

  private truncate(value: string | null | undefined, max: number): string {
    const text = value ?? '';
    return text.length > max ? text.slice(0, max) : text;
  }

  private isSensitiveKey(key: string): boolean {
    // H-45/H-81: nunca persistir PII/credenciales en claro en el Query de la
    // bitácora. El saneo es por allowlist (pickQueryIds descarta todo lo que no
    // esté permitido), pero además estas claves se bloquean explícitamente como
    // defensa en profundidad (insensible a mayúsculas, recursivo).
    return /password|passhash|cvv|cvc|cardnumber|tarjeta|pan|pin|codigo|curp|fechanacimiento|nacimiento|billing|devicefinger|fingerprint|token|secret|privatekey|apikey|authorization|cookie|correo|email|telefono|nombre|apellido/i.test(
      key,
    );
  }

  private isAllowedQueryKey(key: string): boolean {
    // V3-C-04: sin comodín /^clave/ (dejaba pasar claveAcceso, claveRastreo,
    // claveInterbancaria). claveIdempotencia está en la lista explícita.
    return /^(id|ids|estatus|monto|accion|rol|cantidad|cantidadPasajes|claveIdempotencia)$/i.test(
      key,
    )
      || /^id[A-Z]/.test(key)
      || /Id$/.test(key)
      || /^numeroSerie/i.test(key);
  }

  private pickQueryIds(value: unknown, depth = 0): Record<string, unknown> {
    if (!value || typeof value !== 'object' || depth > 4) return {};
    const obj = value as Record<string, unknown>;
    const keys = Object.keys(obj);
    if (
      keys.length === 1 &&
      /dto$/i.test(keys[0]) &&
      obj[keys[0]] &&
      typeof obj[keys[0]] === 'object'
    ) {
      return this.pickQueryIds(obj[keys[0]], depth + 1);
    }
    const out: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(obj)) {
      if (this.isSensitiveKey(key)) continue;
      if (this.isAllowedQueryKey(key)) {
        if (child == null || ['string', 'number', 'boolean'].includes(typeof child)) {
          out[key] = child;
        } else if (Array.isArray(child) && child.every((x) => typeof x === 'number' || typeof x === 'string')) {
          out[key] = child.slice(0, 50);
        } else if (typeof child === 'object') {
          const nested = this.pickQueryIds(child, depth + 1);
          if (Object.keys(nested).length) out[key] = nested;
        }
      } else if (child && typeof child === 'object' && !Array.isArray(child)) {
        Object.assign(out, this.pickQueryIds(child, depth + 1));
      }
    }
    return out;
  }

  private sanitizeQuery(query: any): any {
    if (!query || typeof query !== 'object') return {};
    return this.pickQueryIds(query);
  }

  /** HMAC de una fila (formato encadenado o legacy, con tolerancia M-013). */
  private hmacFilaValido(r: Bitacora): boolean {
    const campos = {
      modulo: r.modulo,
      descripcion: r.descripcion,
      accion: r.accion,
      query: coerceBitacoraQuery(r.query),
      estatus: r.estatus,
      error: r.error,
      idUsuario: r.idUsuario,
      idModulo: r.idModulo,
      fechaCreacion: r.fechaCreacion,
    };
    const secret = process.env.BITACORA_HMAC_SECRET as string;
    const coincide = (c: typeof campos): boolean =>
      hashesIguales(
        r.hash,
        hmacBitacora(bitacoraCanonicalEncadenado(c, r.hashAnterior), secret),
      ) ||
      (!r.hashAnterior &&
        hashesIguales(r.hash, hmacBitacora(bitacoraCanonical(c), secret)));
    if (coincide(campos)) return true;
    if (r.fechaCreacion) {
      // Registros previos al truncado (M-013): MySQL redondeó hacia arriba los
      // milisegundos que el hash había truncado; se compara con 1 s menos.
      return coincide({
        ...campos,
        fechaCreacion: new Date(new Date(r.fechaCreacion).getTime() - 1000),
      });
    }
    return false;
  }

  async verifyIntegrity(id: number): Promise<{ id: number; valido: boolean }> {
    const r = await this.bitacoraRepository.findOne({ where: { id } });
    if (!r) {
      throw new NotFoundException(`Bitácora con ID ${id} no encontrada.`);
    }
    let valido = this.hmacFilaValido(r);
    if (valido && r.hashAnterior) {
      const previa: Array<{ Hash?: string | null }> =
        await this.bitacoraRepository.query(
          'SELECT Hash FROM Bitacora WHERE Id < ? ORDER BY Id DESC LIMIT 1',
          [r.id],
        );
      valido = hashesIguales(previa[0]?.Hash ?? null, r.hashAnterior);
    } else if (valido && !r.hashAnterior) {
      // N-09: una fila sin encadenar solo es legítima si es anterior al inicio
      // de la cadena. Después de la primera fila encadenada, una fila "legacy"
      // es una inserción o reescritura fuera del flujo normal.
      const encadenadaPrevia: Array<{ Id?: number }> =
        await this.bitacoraRepository.query(
          'SELECT Id FROM Bitacora WHERE Id < ? AND HashAnterior IS NOT NULL LIMIT 1',
          [r.id],
        );
      if (encadenadaPrevia.length > 0) valido = false;
    }
    return { id, valido };
  }

  /**
   * N-09 / V3-C-01: verificación de la cadena completa en un rango. Detecta
   * filas alteradas (HMAC), filas borradas o reordenadas en medio (enlace
   * HashAnterior) y filas legacy insertadas después del inicio de la cadena.
   * Con `hasta` omitido verifica hasta la última fila y devuelve su hash como
   * ancla para comparar contra una copia externa (detección de truncado de cola).
   */
  async verifyChain(
    desde: number,
    hasta?: number,
  ): Promise<{
    desde: number;
    hasta: number | null;
    revisadas: number;
    valido: boolean;
    primeraInvalida: number | null;
    motivo: string | null;
    ultimoId: number | null;
    ultimoHash: string | null;
  }> {
    const LIMITE = 5000;
    const inicio = Math.max(1, Math.floor(desde));
    const fin =
      hasta != null && Number.isFinite(hasta) ? Math.floor(hasta) : null;
    const filas = await this.bitacoraRepository
      .createQueryBuilder('b')
      .where('b.id >= :inicio', { inicio })
      .andWhere(fin != null ? 'b.id <= :fin' : '1=1', { fin })
      .orderBy('b.id', 'ASC')
      .limit(LIMITE)
      .getMany();

    const previa: Array<{ Hash?: string | null; HashAnterior?: string | null }> =
      await this.bitacoraRepository.query(
        'SELECT Hash, HashAnterior FROM Bitacora WHERE Id < ? ORDER BY Id DESC LIMIT 1',
        [inicio],
      );
    let hashPrevio: string | null = previa[0]?.Hash ?? null;
    let cadenaIniciada = !!previa[0]?.HashAnterior;
    if (!cadenaIniciada && inicio > 1) {
      const enc: Array<{ Id?: number }> = await this.bitacoraRepository.query(
        'SELECT Id FROM Bitacora WHERE Id < ? AND HashAnterior IS NOT NULL LIMIT 1',
        [inicio],
      );
      cadenaIniciada = enc.length > 0;
    }

    const resultado = (
      valido: boolean,
      primeraInvalida: number | null,
      motivo: string | null,
    ) => ({
      desde: inicio,
      hasta: fin,
      revisadas: filas.length,
      valido,
      primeraInvalida,
      motivo,
      ultimoId: filas.length ? Number(filas[filas.length - 1].id) : null,
      ultimoHash: filas.length ? filas[filas.length - 1].hash : null,
    });

    for (const r of filas) {
      if (!this.hmacFilaValido(r)) {
        return resultado(false, Number(r.id), 'HMAC no coincide');
      }
      if (r.hashAnterior) {
        if (!hashesIguales(hashPrevio, r.hashAnterior)) {
          return resultado(
            false,
            Number(r.id),
            'Enlace roto: falta, sobra o se alteró la fila anterior',
          );
        }
        cadenaIniciada = true;
      } else if (cadenaIniciada) {
        return resultado(
          false,
          Number(r.id),
          'Fila sin encadenar después del inicio de la cadena',
        );
      }
      hashPrevio = r.hash;
    }
    return resultado(true, null, null);
  }
}

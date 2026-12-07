import { Logger } from '@nestjs/common';
import { Job, Queue, UnrecoverableError, Worker } from 'bullmq';
import { Redis } from 'ioredis';

/** Solo lo necesario para reconstruir el correo (serializable en Redis). */
export interface CorreoEncolado {
  from?: string;
  to: string;
  subject: string;
  html: string;
}

export const MAIL_COLA_NOMBRE = 'dcp-mail';
const INTENTOS = 5;

/**
 * H-55 (remediación V3): cola persistente de correo con BullMQ sobre
 * REDIS_URL. Sobrevive reinicios y reparte el envío entre instancias.
 *
 * - 5 intentos con backoff exponencial (5 s, 10 s, 20 s, ...).
 * - Un rechazo SMTP 5xx (buzón inexistente, dominio inválido) no se reintenta.
 * - Dead-letter: los trabajos fallidos quedan en el conjunto "failed" de la
 *   cola 7 días (máx. 1000) para revisión o reintento manual, y se registra
 *   MAIL_PERDIDO sin el destinatario.
 * - Los completados se borran de inmediato: el HTML lleva tokens de un solo
 *   uso y no debe quedarse en Redis.
 */
export class MailCola {
  private readonly logger = new Logger('MailCola');
  private readonly conexionCola: Redis;
  private readonly conexionWorker: Redis;
  private readonly queue: Queue<CorreoEncolado>;
  private readonly worker: Worker<CorreoEncolado>;
  private ultimoAviso = 0;
  private avisosOmitidos = 0;

  /** Mientras Redis está caído ioredis reintenta varias veces por segundo. */
  private avisar(msg: string): void {
    const ahora = Date.now();
    if (ahora - this.ultimoAviso < 60_000) {
      this.avisosOmitidos++;
      return;
    }
    const extra = this.avisosOmitidos
      ? ` (+${this.avisosOmitidos} avisos omitidos)`
      : '';
    this.ultimoAviso = ahora;
    this.avisosOmitidos = 0;
    this.logger.warn(msg + extra);
  }

  constructor(
    url: string,
    enviar: (c: CorreoEncolado) => Promise<unknown>,
    alPerderse: (c: CorreoEncolado, motivo: string) => void,
  ) {
    // La cola falla rápido si Redis no está (el llamador envía directo).
    this.conexionCola = new Redis(url, {
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      connectTimeout: 2000,
    });
    // El worker usa conexión bloqueante: BullMQ exige maxRetriesPerRequest=null.
    this.conexionWorker = new Redis(url, { maxRetriesPerRequest: null });
    for (const c of [this.conexionCola, this.conexionWorker]) {
      c.on('error', (e) => this.avisar(`Redis: ${e.message}`));
    }

    this.queue = new Queue<CorreoEncolado>(MAIL_COLA_NOMBRE, {
      connection: this.conexionCola,
      defaultJobOptions: {
        attempts: INTENTOS,
        backoff: { type: 'exponential', delay: 5000 },
        removeOnComplete: true,
        removeOnFail: { age: 7 * 24 * 3600, count: 1000 },
      },
    });

    this.worker = new Worker<CorreoEncolado>(
      MAIL_COLA_NOMBRE,
      async (job: Job<CorreoEncolado>) => {
        try {
          await enviar(job.data);
        } catch (e) {
          if (esRechazoPermanente(e)) {
            throw new UnrecoverableError(
              `SMTP ${(e as { responseCode?: number }).responseCode}`,
            );
          }
          throw e;
        }
      },
      { connection: this.conexionWorker, concurrency: 2 },
    );
    this.worker.on('failed', (job, err) => {
      if (!job) return;
      const definitivo =
        err instanceof UnrecoverableError ||
        err?.name === 'UnrecoverableError' ||
        job.attemptsMade >= (job.opts.attempts ?? INTENTOS);
      if (definitivo) alPerderse(job.data, err?.message ?? 'desconocido');
    });
    this.worker.on('error', (e) => this.avisar(`Worker: ${e.message}`));
    this.queue.on('error', (e) => this.avisar(`Cola: ${e.message}`));
  }

  /**
   * Con Redis caído, `queue.add` espera la conexión indefinidamente: se
   * rechaza de inmediato si la conexión no está lista y, si lo está, con un
   * tope de 3 s. El llamador hace fallback al envío directo.
   */
  async encolar(c: CorreoEncolado): Promise<void> {
    if (this.conexionCola.status !== 'ready') {
      throw new Error(`Redis no disponible (${this.conexionCola.status})`);
    }
    await conTimeout(this.queue.add('enviar', c), 3000, 'encolar correo');
  }

  async cerrar(): Promise<void> {
    await conTimeout(
      Promise.allSettled([this.worker.close(), this.queue.close()]),
      5000,
      'cerrar cola',
    ).catch(() => undefined);
    this.conexionCola.disconnect();
    this.conexionWorker.disconnect();
  }
}

function conTimeout<T>(p: Promise<T>, ms: number, que: string): Promise<T> {
  let t: NodeJS.Timeout;
  return Promise.race([
    p,
    new Promise<never>((_, rej) => {
      t = setTimeout(() => rej(new Error(`Timeout al ${que}`)), ms);
    }),
  ]).finally(() => clearTimeout(t));
}

export function esRechazoPermanente(e: unknown): boolean {
  const code = (e as { responseCode?: number })?.responseCode;
  return typeof code === 'number' && code >= 500 && code < 600;
}

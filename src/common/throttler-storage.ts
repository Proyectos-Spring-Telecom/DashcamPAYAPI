import { Logger, OnModuleDestroy } from '@nestjs/common';
import { ThrottlerStorage, ThrottlerStorageService } from '@nestjs/throttler';
import { ThrottlerStorageRedisService } from '@nest-lab/throttler-storage-redis';

type Registro = Awaited<ReturnType<ThrottlerStorage['increment']>>;

/**
 * WP-4.5 (remediación V3): contadores del throttler compartidos entre
 * instancias vía Redis (REDIS_URL). Con N réplicas en memoria, el límite real
 * era N veces el configurado.
 *
 * Si Redis falla, se usa temporalmente el storage en memoria en vez de
 * responder 500 a todas las peticiones (el límite sigue aplicando por
 * instancia). Los fallos se registran con un máximo de un aviso por minuto.
 */
export class ThrottlerStorageResiliente
  implements ThrottlerStorage, OnModuleDestroy
{
  private readonly logger = new Logger('ThrottlerStorage');
  private readonly memoria = new ThrottlerStorageService();
  private ultimoAviso = 0;
  private fallos = 0;

  constructor(private readonly redis: ThrottlerStorageRedisService) {
    // Sin listener, ioredis imprime "Unhandled error event" en cada reintento.
    this.redis.redis.on('error', () => undefined);
  }

  static desdeUrl(url: string): ThrottlerStorageResiliente {
    return new ThrottlerStorageResiliente(
      new ThrottlerStorageRedisService(url, {
        maxRetriesPerRequest: 1,
        enableOfflineQueue: false,
        connectTimeout: 2000,
        keyPrefix: 'dcp:throttle:',
      }),
    );
  }

  async increment(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
    throttlerName: string,
  ): Promise<Registro> {
    try {
      return await this.redis.increment(
        key,
        ttl,
        limit,
        blockDuration,
        throttlerName,
      );
    } catch (e) {
      this.fallos++;
      const ahora = Date.now();
      if (ahora - this.ultimoAviso > 60_000) {
        this.ultimoAviso = ahora;
        this.logger.error(
          `Redis no disponible para el throttler; se usa memoria local (fallos=${this.fallos}): ${(e as Error).message}`,
        );
      }
      return this.memoria.increment(
        key,
        ttl,
        limit,
        blockDuration,
        throttlerName,
      );
    }
  }

  getFallos(): number {
    return this.fallos;
  }

  onModuleDestroy(): void {
    this.redis.onModuleDestroy();
    this.memoria.onApplicationShutdown();
  }
}

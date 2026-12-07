import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { DataSource } from 'typeorm';
import { TransaccionesService } from '../transacciones/transacciones.service';
import { conLockDistribuido } from '../common/db-lock';

/**
 * H-20 / WP-3.1: concilia las reservas de recarga NetPay que quedaron sin
 * resolver (EN_PROCESO vencidas o PENDIENTE_CONCILIAR). La lógica vive en
 * TransaccionesService.conciliarReservasPendientes(); este job solo la dispara
 * periódicamente. Se desactiva con CONCILIACION_ENABLED=false.
 */
@Injectable()
export class ConciliacionJob {
  private readonly logger = new Logger(ConciliacionJob.name);
  private corriendo = false;

  constructor(
    private readonly transaccionesService: TransaccionesService,
    private readonly dataSource: DataSource,
  ) {}

  @Cron(CronExpression.EVERY_5_MINUTES)
  async ejecutar(): Promise<void> {
    if (process.env.CONCILIACION_ENABLED === 'false') return;
    if (this.corriendo) return;
    this.corriendo = true;
    try {
      // WP-4.5: una sola instancia concilia aunque haya varias réplicas.
      await conLockDistribuido(
        this.dataSource,
        'dcp:job:conciliacion',
        async () => {
          const r =
            await this.transaccionesService.conciliarReservasPendientes();
          if (r.revisadas > 0) {
            this.logger.log(
              `Conciliación NetPay: ${r.resueltas}/${r.revisadas} reservas resueltas.`,
            );
          }
        },
      );
    } catch (e) {
      this.logger.error(`Conciliación falló: ${(e as Error).message}`);
    } finally {
      this.corriendo = false;
    }
  }
}

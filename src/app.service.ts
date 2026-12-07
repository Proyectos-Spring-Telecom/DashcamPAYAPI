import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { DataSource } from 'typeorm';

@Injectable()
export class AppService {
  /** Caché del chequeo de migraciones (solo cambian en un despliegue). */
  private migracionesOk: { valor: boolean; hasta: number } | null = null;

  constructor(private readonly dataSource: DataSource) {}

  getHello(): string {
    return 'Hello World!';
  }

  /**
   * WP-4.4 (remediación V3): la instancia no está lista si hay migraciones
   * compiladas que no se han aplicado en la BD (p. ej. se desplegó sin correr
   * `npm run migration:run`). Solo lee la tabla `migrations` (sin DDL, a
   * diferencia de DataSource.showMigrations()).
   */
  async ready() {
    await this.dataSource.query('SELECT 1');
    if (!(await this.migracionesAplicadas())) {
      throw new ServiceUnavailableException({
        status: 'not_ready',
        reason: 'migraciones_pendientes',
      });
    }
    return { status: 'ok' };
  }

  private async migracionesAplicadas(): Promise<boolean> {
    const ahora = Date.now();
    if (this.migracionesOk && this.migracionesOk.hasta > ahora) {
      return this.migracionesOk.valor;
    }
    const esperadas = this.dataSource.migrations
      .map((m) => m.name ?? m.constructor.name)
      .filter((n): n is string => !!n);
    let valor = true;
    if (esperadas.length > 0) {
      const rows: Array<{ name: string }> = await this.dataSource.query(
        'SELECT name FROM migrations',
      );
      const aplicadas = new Set(rows.map((r) => r.name));
      valor = esperadas.every((n) => aplicadas.has(n));
    }
    // Pendientes: se reintenta pronto; aplicadas: se cachea más tiempo.
    this.migracionesOk = { valor, hasta: ahora + (valor ? 300_000 : 15_000) };
    return valor;
  }
}

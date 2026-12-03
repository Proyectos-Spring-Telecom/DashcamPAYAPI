import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerModule, ThrottlerGuard } from '@nestjs/throttler';
import { ScheduleModule } from '@nestjs/schedule';
import { JobsModule } from './jobs/jobs.module';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { CommonModule } from './common/common.module';
import { mysqlSslOption } from './common/mysql-ssl';
import { ThrottlerStorageResiliente } from './common/throttler-storage';
import { UsuariosModule } from './usuarios/usuarios.module';
import { AuthModule } from './auth/auth.module';
import { BitacoraModule } from './bitacora/bitacora.module';
import { ClientesModule } from './clientes/clientes.module';
import { ValidadoresModule } from './validadores/validadores.module';
import { ModulosModule } from './modulos/modulos.module';
import { MonederosModule } from './monederos/monederos.module';
import { OperadoresModule } from './operadores/operadores.module';
import { PasajerosModule } from './pasajeros/pasajeros.module';
import { PermisosModule } from './permisos/permisos.module';
import { RolesModule } from './roles/roles.module';
import { TransaccionesModule } from './transacciones/transacciones.module';
import { VehiculosModule } from './vehiculos/vehiculos.module';
import { ContadoresModule } from './contadores/contadores.module';
import { RutasModule } from './rutas/rutas.module';
import { PosicionesModule } from './posiciones/posiciones.module';
import { S3Module } from './s3/s3.module';
import { ConteopasajerosModule } from './conteopasajeros/conteopasajeros.module';
import { InstalacionesModule } from './instalaciones/instalaciones.module';
import { TurnosModule } from './turnos/turnos.module';
import { ZonasModule } from './zonas/zonas.module';
import { UsuarioszonasModule } from './usuarioszonas/usuarioszonas.module';
import { UsuariosinstalacionesModule } from './usuariosinstalaciones/usuariosinstalaciones.module';
import { VariantesModule } from './variantes/variantes.module';
import { TarifasModule } from './tarifas/tarifas.module';
import { ViajesModule } from './viajes/viajes.module';
import { ViajesconteosModule } from './viajesconteos/viajesconteos.module';
import { ViajestransaccionesModule } from './viajestransacciones/viajestransacciones.module';
import { MailModule } from './mail/mail.module';
import { HistoricoinstalacionesModule } from './historicoinstalaciones/historicoinstalaciones.module';
import { MonitoreoModule } from './monitoreo/monitoreo.module';
import { CatpasajeroModule } from './cattiposasajeros/catpasajero.module';
import { CatcombustibleModule } from './cattipocombustible/catcombustible.module';
import { LicenciasModule } from './licencias/licencias.module';
import { CatcategorialicenciaModule } from './catcategorialicencia/catcategorialicencia.module';
import { CattipolicenciaModule } from './cattipolicencia/cattipolicencia.module';
import { CattipodescuentoModule } from './cattipodescuento/cattipodescuento.module';
import { CattipotransaccionesModule } from './cattipotransacciones/cattipotransacciones.module';
import { TalleresModule } from './talleres/talleres.module';
import { CatEstatusMantenimientoModule } from './cat-estatus-mantenimiento/cat-estatus-mantenimiento.module';
import { CatReferenciaServicioModule } from './cat-referencia-servicio/cat-referencia-servicio.module';
import { CatTipoCombustibleModule } from './cat-tipo-combustible/cat-tipo-combustible.module';
import { CatTipoVerificacionesModule } from './cat-tipo-verificaciones/cat-tipo-verificaciones.module';
import { MantenimientoVehicularModule } from './mantenimiento-vehicular/mantenimiento-vehicular.module';
import { MantenimientoCombustibleModule } from './mantenimiento-combustible/mantenimiento-combustible.module';
import { MantenimientoKilometrajeModule } from './mantenimiento-kilometraje/mantenimiento-kilometraje.module';
import { TransbordosModule } from './transbordos/transbordos.module';
import { VerificacionesModule } from './verificaciones/verificaciones.module';
import { ReportesModule } from './reportes/reportes.module';
import { DashboardModule } from './dashboard/dashboard.module';
import { IncidentesModule } from './incidentes/incidentes.module';
import { CatTipoTarifaModule } from './cat-tipo-tarifa/cat-tipo-tarifa.module';
import { NetpayModule } from './netpay/netpay.module';
import { CatMetodoPagoModule } from './cat-metodo-pago/cat-metodo-pago.module';
import { DireccionesModule } from './direcciones/direcciones.module';
import Joi from 'joi';
import { LoggerService } from './common/logger.service';
import { JwtAuthGuard } from './guard/jwt-auth.guard';
import { RolesGuard } from './guard/roles.guard';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      ignoreEnvFile: true,
      // PATH, HOME y el resto del entorno del proceso no están en el esquema.
      validationOptions: {
        allowUnknown: true,
        abortEarly: false,
      },
      validationSchema: Joi.object({
        DB_HOST: Joi.string().required(),
        DB_PORT: Joi.number().default(3306),
        DB_USER: Joi.string().required(),
        DB_PASSWORD: Joi.string().allow(''), // Puede estar vacío si no hay pass
        DB_DATABASE: Joi.string().required(),
        JWT_SECRET: Joi.string().required(),
        JWT_EXPIRES_IN: Joi.string().required(),
        JWT_REFRESH_SECRET: Joi.string().required(),
        JWT_REFRESH_EXPIRES: Joi.string().default('7d'),
        // WP-3.15f: obligatorio y distinto de JWT_SECRET (sin fallback).
        JWT_PURPOSE_SECRET: Joi.string()
          .required()
          .invalid(Joi.ref('JWT_SECRET'))
          .messages({ 'any.invalid': 'JWT_PURPOSE_SECRET debe ser distinto de JWT_SECRET' }),
        JWT_CONFIRMACION: Joi.string().default('15m'),
        JWT_ISSUER: Joi.string().default('dashcampay-api'),
        JWT_AUDIENCE: Joi.string().default('dashcampay'),
        RECARGA_MONTO_MAX: Joi.number().default(10000),
        ENFORCE_IDEMPOTENCY_KEY: Joi.string()
          .valid('true', 'false')
          .default('true'),
        TPV_CARD_ENABLED: Joi.string()
          .valid('true', 'false')
          .default('false'),
        // WP-3.15c: QR del monedero firmado. Mientras los validadores no envíen
        // qrToken, QR_SIGNATURE_REQUIRED=false (transición).
        QR_SIGNATURE_REQUIRED: Joi.string()
          .valid('true', 'false')
          .default('false'),
        QR_SIGNING_SECRET: Joi.when('QR_SIGNATURE_REQUIRED', {
          is: 'true',
          then: Joi.string().min(32).required(),
          otherwise: Joi.string().min(32).allow('').optional(),
        }),
        QR_TTL_SECONDS: Joi.number().integer().min(30).max(86400).default(900),
        AWS_REGION: Joi.string().required(),
        AWS_ACCESS_KEY_ID: Joi.string().required(),
        AWS_SECRET_ACCESS_KEY: Joi.string().required(),
        AWS_S3_BUCKET: Joi.string().required(),
        UPLOAD_MAX_SIZE: Joi.string().required(),
        HOST: Joi.string().optional(),
        SMTP: Joi.string().optional(),
        E_MAIL: Joi.string().optional(),
        E_MAIL_PASS: Joi.string().optional(),
        E_MAIL_PASSWORD: Joi.string().optional(),
        SMTP_PASSWORD: Joi.string().optional(),
        NETPAY_ENVIRONMENT: Joi.string()
          .valid('sandbox', 'production')
          .default('sandbox'),
        NETPAY_BASE_URL: Joi.string().uri().optional(),
        NETPAY_PUBLIC_KEY: Joi.string().optional(),
        NETPAY_PRIVATE_KEY: Joi.string().optional(),
        // WP-3.15d: obligatorio en producción; sin default a /dev.
        FRONTEND_BASE_URL: Joi.string()
          .uri({ scheme: ['https', 'http'] })
          .when('NODE_ENV', {
            is: 'production',
            then: Joi.string().uri({ scheme: ['https'] }).required(),
            otherwise: Joi.optional(),
          }),
        CORS_ORIGINS: Joi.string().optional(),
        ENFORCE_HTTPS: Joi.string().valid('true', 'false').default('false'),
        SWAGGER_ENABLED: Joi.string().valid('true', 'false').default('false'),
        SWAGGER_USER: Joi.string().optional(),
        SWAGGER_PASSWORD: Joi.string().optional(),
        MAX_LOGIN_ATTEMPTS: Joi.number().default(10),
        LOCKOUT_MINUTES: Joi.number().default(30),
        OTP_MAX_ATTEMPTS: Joi.number().default(5),
        OTP_PEPPER: Joi.string().min(32).required(),
        // V3-C-01: misma exigencia que OTP_PEPPER.
        BITACORA_HMAC_SECRET: Joi.string().min(32).required(),
        DB_TIME_OFFSET_HOURS: Joi.number().default(-6),
        ABIERTA_TTL_HOURS: Joi.number().default(4),
        ABIERTA_SWEEP_MINUTES: Joi.number().default(15),
        RESERVA_STALE_MINUTES: Joi.number().default(15),
        CONCILIACION_ENABLED: Joi.string().valid('true', 'false').default('true'),
        // WP-4.5/H-55: con REDIS_URL se comparten throttler, Socket.IO y la
        // cola de correo entre instancias.
        REDIS_URL: Joi.string().optional(),
        MAIL_QUEUE_ENABLED: Joi.string().valid('true', 'false').default('true'),
        RETENCION_POSICIONES_DIAS: Joi.number().default(0),
        RETENCION_BITACORA_DIAS: Joi.number().default(0),
        RETENCION_REFRESH_DIAS: Joi.number().default(0),
        RETENCION_OTP_DIAS: Joi.number().default(0),
        DB_POOL_LIMIT: Joi.number().default(10),
        DB_SLOW_QUERY_MS: Joi.number().default(2000),
        TRUST_PROXY_HOPS: Joi.number().default(1),
        MAX_PIN_ATTEMPTS: Joi.number().default(5),
        // V3-C-02: TLS a MySQL activo por defecto.
        DB_SSL: Joi.string().valid('true', 'false').default('true'),
        DB_SSL_CA: Joi.string().optional(),
        DB_SSL_REJECT_UNAUTHORIZED: Joi.string()
          .valid('true', 'false')
          .default('true'),
        PORT: Joi.number().port().default(3000),
        CLIENTES_HIERARCHY_TTL_MS: Joi.number()
          .integer()
          .min(1000)
          .max(3_600_000)
          .default(60_000),
      }),
    }),

    // WP-4.5: con REDIS_URL los contadores se comparten entre instancias.
    ThrottlerModule.forRootAsync({
      useFactory: () => ({
        throttlers: [
          {
            ttl: 60000,
            limit: 100,
          },
        ],
        ...(process.env.REDIS_URL
          ? { storage: ThrottlerStorageResiliente.desdeUrl(process.env.REDIS_URL) }
          : {}),
      }),
    }),

    ScheduleModule.forRoot(),

    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        type: 'mysql',
        host: config.get<string>('DB_HOST'),
        port: config.get<number>('DB_PORT'),
        username: config.get<string>('DB_USER'),
        password: config.get<string>('DB_PASSWORD'),
        database: config.get<string>('DB_DATABASE'),
        autoLoadEntities: false,
        entities: [__dirname + '/entities/*{.ts,.js}'],
        migrations: [__dirname + '/migrations/*{.ts,.js}'],
        migrationsRun: false,
        synchronize: false, //Nunca poner en true
        // DATE (nacimiento, licencias, verificaciones) como 'YYYY-MM-DD': con
        // Date a medianoche UTC, TypeORM y el front lo pasaban a hora local
        // (UTC-6) y cada edición de un pasajero le restaba un día.
        dateStrings: ['DATE'],
        timezone: 'Z',
        ...mysqlSslOption(),
        // Log de queries que superan el umbral (ms). H-54: visibilidad de
        // consultas lentas sin cambiar comportamiento.
        maxQueryExecutionTime: Number(config.get<string>('DB_SLOW_QUERY_MS') ?? 2000),
        extra: {
          // Tope del pool (H-54): dimensionable por entorno, default conservador.
          connectionLimit: Number(config.get<string>('DB_POOL_LIMIT') ?? 10),
          // Evita que bigint se devuelvan como string
          decimalNumbers: true,
          // Tras un rato sin tráfico, la red entre la API y MySQL cortaba las
          // conexiones del pool en silencio y la primera petición daba 500
          // (ECONNRESET). Keep-alive TCP las mantiene vivas y las ociosas de
          // más se cierran antes de que alguien las reutilice rotas.
          enableKeepAlive: true,
          keepAliveInitialDelay: 10000,
          maxIdle: 2,
          idleTimeout: 60000,
        },
      }),
    }),

    CommonModule,

    UsuariosModule,

    AuthModule,

    BitacoraModule,

    ClientesModule,

    ValidadoresModule,

    ModulosModule,

    MonederosModule,

    OperadoresModule,

    PasajerosModule,

    PermisosModule,

    RolesModule,

    TransaccionesModule,

    VehiculosModule,

    ContadoresModule,

    RutasModule,

    PosicionesModule,

    S3Module,

    ConteopasajerosModule,

    InstalacionesModule,

    TurnosModule,

    ZonasModule,

    UsuarioszonasModule,

    UsuariosinstalacionesModule,

    VariantesModule,

    TarifasModule,

    ViajesModule,

    ViajesconteosModule,

    ViajestransaccionesModule,

    MailModule,

    HistoricoinstalacionesModule,

    MonitoreoModule,

    CatpasajeroModule,

    CatcombustibleModule,

    TalleresModule,

    CatEstatusMantenimientoModule,

    CatReferenciaServicioModule,

    CatTipoCombustibleModule,

    CatTipoVerificacionesModule,

    MantenimientoVehicularModule,

    MantenimientoCombustibleModule,

    MantenimientoKilometrajeModule,

    VerificacionesModule,

    IncidentesModule,

    LicenciasModule,

    CatcategorialicenciaModule,

    CattipolicenciaModule,

    CattipodescuentoModule,

    CattipotransaccionesModule,

    TransbordosModule,
    ReportesModule,

    DashboardModule,

    IncidentesModule,

    CatTipoTarifaModule,

    NetpayModule,

    CatMetodoPagoModule,

    DireccionesModule,

    JobsModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    LoggerService,
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
    {
      provide: APP_GUARD,
      useClass: JwtAuthGuard,
    },
    {
      provide: APP_GUARD,
      useClass: RolesGuard,
    },
  ],
})
export class AppModule {}

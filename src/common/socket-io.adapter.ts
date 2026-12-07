import { INestApplicationContext, WebSocketAdapter } from '@nestjs/common';
import { MessageMappingProperties } from '@nestjs/websockets';
import { Observable, fromEvent, EMPTY } from 'rxjs';
import { mergeMap, filter } from 'rxjs/operators';
import { Namespace, Server, ServerOptions } from 'socket.io';
import { createAdapter } from '@socket.io/redis-adapter';
import { Redis } from 'ioredis';
import { Logger } from '@nestjs/common';
import { isOriginAllowed } from './cors-origins';

/**
 * Adaptador de Socket.IO para NestJS
 * Implementa correctamente WebSocketAdapter para evitar conflictos
 * Usa un patrón singleton para evitar múltiples instancias del servidor
 */
export class SocketIOAdapter implements WebSocketAdapter {
  private static ioServer: Server | null = null;
  private static readonly logger = new Logger('SocketIOAdapter');
  private static redisClientes: Redis[] = [];

  /**
   * H-16: escalado horizontal. Si REDIS_URL está definido, conecta el
   * @socket.io/redis-adapter para propagar eventos entre instancias. Sin la
   * variable, el servidor sigue en memoria (comportamiento actual, local).
   */
  private static attachRedis(server: Server): void {
    const url = process.env.REDIS_URL;
    if (!url) return;
    try {
      // maxRetriesPerRequest: null -> los comandos esperan la reconexión en
      // vez de rechazarse. Con un límite (antes 3), el SUBSCRIBE del adaptador
      // se rechazaba sin manejador y el proceso entero se caía al arrancar con
      // Redis inaccesible.
      const pub = new Redis(url, {
        lazyConnect: false,
        maxRetriesPerRequest: null,
      });
      const sub = pub.duplicate();
      this.redisClientes = [pub, sub];
      let ultimoAviso = 0;
      const avisar = (quien: string, e: Error) => {
        const ahora = Date.now();
        if (ahora - ultimoAviso < 60_000) return;
        ultimoAviso = ahora;
        this.logger.error(`Redis ${quien}: ${e.message}`);
      };
      pub.on('error', (e) => avisar('pub', e));
      sub.on('error', (e) => avisar('sub', e));
      server.adapter(createAdapter(pub, sub));
      this.logger.log('Socket.IO con adaptador Redis (escalado horizontal).');
    } catch (e) {
      this.logger.error(
        `No se pudo conectar el adaptador Redis; se sigue en memoria: ${(e as Error).message}`,
      );
    }
  }

  constructor(private app: INestApplicationContext) {}

  create(
    port: number,
    options?: ServerOptions & { namespace?: string; server?: any },
  ): any {
    // Si ya existe una instancia del servidor principal
    if (SocketIOAdapter.ioServer) {
      // Si se solicita un namespace específico, retornar ese namespace
      if (options?.namespace) {
        return SocketIOAdapter.ioServer.of(options.namespace);
      }
      // Si no, retornar el servidor principal
      return SocketIOAdapter.ioServer;
    }

    if (!this.app) {
      SocketIOAdapter.ioServer = new Server(port, options);
      return options?.namespace
        ? SocketIOAdapter.ioServer.of(options.namespace)
        : SocketIOAdapter.ioServer;
    }

    // Obtener el servidor HTTP de la aplicación
    const httpServer = this.getHttpServer();

    if (!httpServer) {
      SocketIOAdapter.ioServer = new Server(port, options);
      return options?.namespace
        ? SocketIOAdapter.ioServer.of(options.namespace)
        : SocketIOAdapter.ioServer;
    }

    // Crear UNA ÚNICA instancia del servidor Socket.IO adjunto al servidor HTTP de NestJS.
    // El CORS es del servidor (no del namespace): se fija siempre con la allowlist de HTTP,
    // sin importar qué gateway se cree primero; nunca '*'.
    SocketIOAdapter.ioServer = new Server(httpServer, {
      ...options,
      cors: {
        origin: (
          origin: string | undefined,
          cb: (e: Error | null, ok?: boolean) => void,
        ) => cb(null, isOriginAllowed(origin)),
        methods: ['GET', 'POST'],
        credentials: true,
      },
    });

    SocketIOAdapter.attachRedis(SocketIOAdapter.ioServer);

    // Si se solicita un namespace, retornarlo
    if (options?.namespace) {
      return SocketIOAdapter.ioServer.of(options.namespace);
    }

    return SocketIOAdapter.ioServer;
  }

  bindClientConnect(server: Server, callback: Function) {
    server.on('connection', (socket: any) => callback(socket));
  }

  bindClientDisconnect(client: any, callback: Function) {
    client.on('disconnect', () => callback(client));
  }

  bindMessageHandlers(
    client: any,
    handlers: MessageMappingProperties[],
    transform: (data: any) => Observable<any>,
  ) {
    const _disconnect$ = fromEvent(client, 'disconnect').pipe(
      mergeMap(() => EMPTY),
    );

    handlers.forEach(({ message, callback }) => {
      const source$ = fromEvent(client, message).pipe(
        mergeMap((payload: any) => {
          const { data, ack } = this.mapPayload(payload);
          return transform(callback(data, ack)).pipe(
            filter((response: any) => !isNil(response)),
          );
        }),
      );
      source$.subscribe((response: any) => {
        if (client.connected) {
          client.emit(message, response);
        }
      });
    });
  }

  mapPayload(payload: any): { data: any; ack?: Function } {
    if (!Array.isArray(payload)) {
      return { data: payload };
    }
    const lastElement = payload[payload.length - 1];
    const isAck = typeof lastElement === 'function';
    if (isAck) {
      const size = payload.length - 1;
      return {
        data: size === 1 ? payload[0] : payload.slice(0, size),
        ack: lastElement,
      };
    }
    return { data: payload.length === 1 ? payload[0] : payload };
  }

  /** Nest lo invoca al apagar (después de close). Libera las conexiones Redis. */
  async dispose(): Promise<void> {
    const clientes = SocketIOAdapter.redisClientes;
    SocketIOAdapter.redisClientes = [];
    await Promise.allSettled(clientes.map((c) => c.quit()));
  }

  close(server: Server | Namespace) {
    // create() devuelve un Namespace para los gateways con namespace, que no
    // tiene close(): se cierra el servidor raíz una sola vez.
    const raiz = server instanceof Namespace ? server.server : server;
    if (SocketIOAdapter.ioServer === null) return; // ya cerrado
    void raiz.close();
    // Limpiar la instancia singleton al cerrar
    SocketIOAdapter.ioServer = null;
  }

  private getHttpServer(): any {
    try {
      // Intentar obtener el servidor HTTP de la aplicación
      return (
        (this.app as any).getHttpServer?.() ||
        (this.app as any).getHttpAdapter?.()?.getHttpServer?.() ||
        (this.app as any).httpAdapter?.getHttpServer?.()
      );
    } catch {
      return null;
    }
  }
}

function isNil(value: any): boolean {
  return value === undefined || value === null;
}

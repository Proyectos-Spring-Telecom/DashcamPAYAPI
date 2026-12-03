import { clienteHijosDesdeSp } from 'src/common/tenant/ownership-resolvers';
import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  OnGatewayConnection,
  OnGatewayDisconnect,
  ConnectedSocket,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { Injectable, Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ConnectedUsers } from 'src/entities/ConnectedUsers';
import { Clientes } from 'src/entities/Clientes';
import { Usuarios } from 'src/entities/Usuarios';
import { isOriginAllowed } from 'src/common/cors-origins';
import { JwtTyp, jwtAudience, jwtIssuer } from 'src/auth/jwt-types';
import { isTokenVersionAccepted } from 'src/auth/token-version';

interface AuthenticatedSocket extends Socket {
  userId?: number;
  cliente?: number;
  rol?: number;
}

interface SessionData {
  userId: number;
  cliente: number;
  rol: number;
  socket: Socket;
  rooms: Set<string>;
}

@Injectable()
@WebSocketGateway({
  namespace: '/monitoreo',
  cors: {
    // Misma allowlist que HTTP; '*' con credentials dejaba conectar desde cualquier sitio.
    origin: (origin: string | undefined, cb: (e: Error | null, ok?: boolean) => void) =>
      cb(null, isOriginAllowed(origin)),
    methods: ['GET', 'POST'],
    credentials: true,
  },
  transports: ['websocket', 'polling'],
  allowEIO3: true,
})
export class MonitoreoGateway
  implements OnGatewayConnection, OnGatewayDisconnect
{
  @WebSocketServer()
  server: Server;

  private readonly logger = new Logger(MonitoreoGateway.name);
  private activeSessions = new Map<string, SessionData>(); // socketId -> SessionData
  private lastActiveIntervals = new Map<string, NodeJS.Timeout>(); // socketId -> interval

  constructor(
    private jwtService: JwtService,
    private configService: ConfigService,
    @InjectRepository(ConnectedUsers)
    private readonly connectedUsersRepository: Repository<ConnectedUsers>,
    @InjectRepository(Clientes)
    private readonly clienteRepository: Repository<Clientes>,
    @InjectRepository(Usuarios)
    private readonly usuariosRepository: Repository<Usuarios>,
  ) {}

  async handleConnection(client: AuthenticatedSocket) {
    try {
      const token = client.handshake.auth?.token;

      if (!token || typeof token !== 'string') {
        this.logger.warn(
          `Conexión rechazada: sin token - SocketId: ${client.id}`,
        );
        client.disconnect();
        return;
      }

      // Verificar y decodificar JWT
      const payload = this.jwtService.verify(token, {
        secret: this.configService.get<string>('JWT_SECRET'),
        algorithms: ['HS256'],
        issuer: jwtIssuer(),
        audience: jwtAudience(),
      });

      if (payload?.typ !== JwtTyp.ACCESS) {
        this.logger.warn(
          `Conexión rechazada: token de propósito ${payload.typ} - SocketId: ${client.id}`,
        );
        client.disconnect();
        return;
      }

      // Rol y cliente desde la BD (BIGINT → number), igual que JwtStrategy.
      const user = await this.usuariosRepository.findOne({
        where: { id: payload.id },
        select: ['id', 'tokenVersion', 'estatus', 'idRol', 'idCliente'],
      });
      if (!user || Number(user.estatus) !== 1) {
        this.logger.warn(
          `Conexión rechazada: usuario inválido - SocketId: ${client.id}`,
        );
        client.disconnect();
        return;
      }
      if (!isTokenVersionAccepted(payload.tv, Number(user.tokenVersion ?? 0))) {
        this.logger.warn(
          `Conexión rechazada: sesión invalidada - SocketId: ${client.id}`,
        );
        client.disconnect();
        return;
      }

      // Asignar datos del usuario al socket
      client.userId = Number(user.id);
      client.cliente = Number(user.idCliente);
      client.rol = Number(user.idRol);

      // Buscar si el usuario ya tiene una sesi?n (activa o inactiva reciente)
      // Prioridad: primero buscar activa, luego inactiva m?s reciente
      // Si existe, reutilizar ese registro SIN actualizar socketId
      // NOTA: Siempre reutiliza el mismo registro sin importar el tiempo transcurrido
      let existingUserSession = await this.connectedUsersRepository.findOne({
        where: {
          idUsuario: payload.id,
          estatus: 1,
        },
        order: { lastActive: 'DESC' },
      });

      // Si no hay sesi?n activa, buscar la m?s reciente (inactiva) del mismo usuario
      // Esto incluye sesiones de hace d?as/semanas - siempre reutiliza el mismo registro
      if (!existingUserSession) {
        existingUserSession = await this.connectedUsersRepository.findOne({
          where: {
            idUsuario: payload.id,
          },
          order: { lastActive: 'DESC' },
        });
      }

      if (existingUserSession) {
        // Usuario ya tiene sesi?n (activa o inactiva): reutilizar el mismo registro
        // Reactivar si estaba inactiva y actualizar lastActive
        // NO actualizar socketId para mantener el mismo registro
        await this.connectedUsersRepository.update(
          { id: existingUserSession.id },
          {
            estatus: 1,
            lastActive: new Date(),
            // NO actualizamos socketId para mantener el mismo registro
          },
        );
        this.logger.log(
          `Sesi?n reutilizada: Sesi?nId: ${existingUserSession.id} | SocketId BD: ${existingUserSession.socketId} | SocketId conexi?n: ${client.id} | Usuario: ${payload.id}`,
        );

        // Limpiar sesi?n anterior de memoria si existe con el socketId anterior
        if (this.activeSessions.has(existingUserSession.socketId)) {
          const oldInterval = this.lastActiveIntervals.get(
            existingUserSession.socketId,
          );
          if (oldInterval) {
            clearInterval(oldInterval);
            this.lastActiveIntervals.delete(existingUserSession.socketId);
          }
          this.activeSessions.delete(existingUserSession.socketId);
        }
      } else {
        // Verificar si ya existe sesi?n con ese SocketId espec?fico
        const existingSocketSession =
          await this.connectedUsersRepository.findOne({
            where: { socketId: client.id },
          });

        if (existingSocketSession) {
          // Actualizar sesi?n existente con ese SocketId
          await this.connectedUsersRepository.update(
            { socketId: client.id },
            {
              estatus: 1,
              lastActive: new Date(),
            },
          );
          this.logger.log(
            `Sesi?n actualizada (mismo SocketId): SocketId: ${client.id} | Usuario: ${payload.id}`,
          );
        } else {
          // Crear nueva sesi?n solo si no existe ninguna para este usuario
          const newSession = this.connectedUsersRepository.create({
            idUsuario: payload.id,
            socketId: client.id,
            estatus: 1,
          });
          await this.connectedUsersRepository.save(newSession);
          this.logger.log(
            `Nueva sesi?n creada: SocketId: ${client.id} | Usuario: ${payload.id}`,
          );
        }
      }

      // Obtener clientes hijos para crear rooms.
      // D3-04/D3-05: el cliente sale de la BD (client.cliente), no del claim
      // del JWT, que puede estar desactualizado si el usuario cambió de cliente.
      const { ids } = await this.clienteHijos(client.cliente);

      // Unirse a rooms por cada cliente (incluyendo el propio)
      const rooms = ids.map((id) => `cliente:${id}`);
      rooms.forEach((room) => {
        void client.join(room);
      });

      // Guardar sesi?n en memoria
      this.activeSessions.set(client.id, {
        userId: client.userId,
        cliente: client.cliente,
        rol: client.rol,
        socket: client,
        rooms: new Set(rooms),
      });

      // Configurar intervalo para actualizar LastActive cada 30 segundos
      const interval = setInterval(() => {
        void this.updateLastActive(client.id);
      }, 30000); // 30 segundos
      this.lastActiveIntervals.set(client.id, interval);

      this.logger.log(
        `Cliente conectado: SocketId: ${client.id} | Usuario: ${client.userId} | Cliente: ${client.cliente} | Rooms: ${rooms.join(', ')}`,
      );

      // Notificar conexi?n exitosa
      client.emit('connected', {
        message: 'Conectado al sistema de monitoreo',
        userId: client.userId,
        cliente: client.cliente,
        rooms: rooms,
      });
    } catch (error) {
      this.logger.error(
        `Error en conexi?n: ${error.message} | SocketId: ${client.id}`,
      );
      client.disconnect();
    }
  }

  async handleDisconnect(client: AuthenticatedSocket) {
    try {
      // Limpiar intervalo
      const interval = this.lastActiveIntervals.get(client.id);
      if (interval) {
        clearInterval(interval);
        this.lastActiveIntervals.delete(client.id);
      }

      // Buscar la sesi?n activa del usuario (no por socketId porque puede haber cambiado)
      if (client.userId) {
        const userSession = await this.connectedUsersRepository.findOne({
          where: {
            idUsuario: client.userId,
            estatus: 1,
          },
        });

        if (userSession) {
          // Marcar sesi?n como desconectada (soft delete) usando el Id del registro
          await this.connectedUsersRepository.update(
            { id: userSession.id },
            {
              estatus: 0,
              lastActive: new Date(),
            },
          );
          this.logger.log(
            `Cliente desconectado: Sesi?nId: ${userSession.id} | SocketId conexi?n: ${client.id} | Usuario: ${client.userId}`,
          );
        } else {
          // Si no encuentra por usuario, intentar por socketId (fallback)
          await this.connectedUsersRepository.update(
            { socketId: client.id },
            {
              estatus: 0,
              lastActive: new Date(),
            },
          );
          this.logger.log(
            `Cliente desconectado (fallback por socketId): SocketId: ${client.id}`,
          );
        }
      } else {
        // Si no hay userId, buscar por socketId
        await this.connectedUsersRepository.update(
          { socketId: client.id },
          {
            estatus: 0,
            lastActive: new Date(),
          },
        );
        this.logger.log(
          `Cliente desconectado (sin userId): SocketId: ${client.id}`,
        );
      }

      // Eliminar de memoria
      this.activeSessions.delete(client.id);
    } catch (error) {
      this.logger.error(
        `Error al desconectar: ${error.message} | SocketId: ${client.id}`,
      );
    }
  }

  /**
   * Actualiza LastActive de una sesi?n en BD
   * Busca por socketId en memoria para obtener userId, luego busca en BD por userId
   */
  private async updateLastActive(socketId: string): Promise<void> {
    try {
      // Obtener userId desde la sesi?n en memoria
      const session = this.activeSessions.get(socketId);
      if (session && session.userId) {
        // Buscar sesi?n activa del usuario en BD
        const userSession = await this.connectedUsersRepository.findOne({
          where: {
            idUsuario: session.userId,
            estatus: 1,
          },
        });

        if (userSession) {
          // Actualizar usando el Id del registro (no socketId)
          await this.connectedUsersRepository.update(
            { id: userSession.id },
            { lastActive: new Date() },
          );
        }
      } else {
        // Fallback: buscar por socketId si no hay sesi?n en memoria
        await this.connectedUsersRepository.update(
          { socketId },
          { lastActive: new Date() },
        );
      }
    } catch (error) {
      this.logger.error(
        `Error al actualizar LastActive: ${error.message} | SocketId: ${socketId}`,
      );
    }
  }

  /**
   * Obtiene usuarios conectados por cliente
   */
  async getConnectedUsersByCliente(idCliente: number): Promise<string[]> {
    try {
      const { ids, placeholders } = await this.clienteHijos(idCliente);

      const query = `
        SELECT cu.SocketId, cu.IdUsuario 
        FROM ConnectedUsers cu 
        INNER JOIN Usuarios u ON cu.IdUsuario = u.Id 
        WHERE cu.Estatus = 1 AND u.IdCliente IN (${placeholders})
      `;

      const results = await this.clienteRepository.query(query, ids);
      return results.map((row: any) => row.SocketId);
    } catch (error) {
      this.logger.error(
        `Error al obtener usuarios conectados: ${error.message}`,
      );
      return [];
    }
  }

  /**
   * Emite actualizaci?n de posici?n a los clientes conectados del cliente correspondiente
   */
  emitPositionUpdate(positionData: {
    numeroSerieValidador: string;
    latitud: number;
    longitud: number;
    velocidad: number;
    fechaHora: Date;
    idCliente: number;
    exactitud?: string;
    direccion?: number;
    estado?: number;
    [key: string]: any;
  }): void {
    // Emitir solo a los clientes del cliente correspondiente usando rooms
    const room = `cliente:${positionData.idCliente}`;
    this.server.to(room).emit('position:update', positionData);
    this.logger.debug(
      `Posici?n emitida a room: ${room} | Validador: ${positionData.numeroSerieValidador}`,
    );
  }

  /**
   * Emite actualizaci?n completa de unidad de monitoreo
   * unidadData debe tener el mismo formato que devuelve obtenerUnidades
   */
  emitUnidadUpdate(unidadData: any, idCliente: number): void {
    const room = `cliente:${idCliente}`;
    this.server.to(room).emit('unidad:update', unidadData);
    this.logger.debug(
      `Unidad actualizada emitida a room: ${room} | Veh?culo: ${unidadData?.id}`,
    );
  }

  /**
   * Handler para suscripci?n manual a eventos espec?ficos
   */
  @SubscribeMessage('subscribe:unidades')
  handleSubscribeUnidades(@ConnectedSocket() client: AuthenticatedSocket) {
    if (!client.cliente) {
      return { error: 'No autenticado' };
    }
    // El cliente ya est? en los rooms necesarios desde handleConnection
    this.logger.debug(`Cliente suscrito a unidades: SocketId: ${client.id}`);
    return { message: 'Suscrito a actualizaciones de unidades' };
  }

  /**
   * Funci?n para obtener los clientes hijos (igual que en MonitoreoService)
   */
  private async clienteHijos(cliente: number) {
    return clienteHijosDesdeSp(this.clienteRepository.manager, cliente);
  }
}

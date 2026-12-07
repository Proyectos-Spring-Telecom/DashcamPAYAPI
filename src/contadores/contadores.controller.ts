import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  Request,
  ParseIntPipe,
  UseGuards,
  Put,
} from '@nestjs/common';
import { ContadoresService } from './contadores.service';
import { CreateContadoresDto } from './dto/create-contadores.dto';
import { UpdateContadoresDto } from './dto/update-contadores.dto';
import { ApiCrudResponse, ApiResponseCommon } from 'src/common/ApiResponse';
import { JwtAuthGuard } from 'src/guard/jwt-auth.guard';
import { Roles } from 'src/guard/roles.decorator';
import { TenantOwnershipGuard } from 'src/common/tenant/tenant-ownership.guard';
import { TenantResource } from 'src/common/tenant/tenant-resource.decorator';
import { UpdateContadoresEstatusDto } from './dto/update-contadores-estatus.dto';
import { UpdateContadoresEstadoDto } from './dto/update-contadores.estado.dto';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';

@ApiTags('Contadores')
@ApiBearerAuth('bearer-token')
@UseGuards(JwtAuthGuard, TenantOwnershipGuard)
@Roles(1, 2, 3, 11)
@Controller('contadores')
@TenantResource('contador')
export class ContadoresController {
  constructor(private readonly contadoresService: ContadoresService) {}

  @Post()
  async create(
    @Body() createContadoresDto: CreateContadoresDto,
    @Request() req,
  ): Promise<ApiCrudResponse> {
    const idUser = req.user.userId;
    return await this.contadoresService.create(
      +idUser,
      createContadoresDto,
      +req.user.cliente,
      +req.user.rol,
    );
  }

  @Get('list')
  async findAllList(@Request() req): Promise<ApiResponseCommon> {
    const _idUser = req.user.userId;
    const cliente = req.user.cliente;
    const rol = req.user.rol;
    return this.contadoresService.findAllList(+cliente, +rol);
  }

  @Get('clientes/:id')
  @TenantResource({ resolver: 'cliente', idParam: 'id' })
  async findAllContadoresClientes(
    @Param('id', ParseIntPipe) id: number,
    @Request() req,
  ): Promise<ApiResponseCommon> {
    const _idUser = req.user.userId;
    const cliente = req.user.cliente;
    const _rol = req.user.rol;
    return await this.contadoresService.findAllListClientes(
      id,
      +cliente,
      +req.user.rol,
    );
  }

  @Get(':page/:limit')
  async findAll(
    @Param('page', ParseIntPipe) page: number,
    @Param('limit', ParseIntPipe) limit: number,
    @Request() req,
  ): Promise<ApiResponseCommon> {
    const _idUser = req.user.userId;
    const cliente = req.user.cliente;
    const rol = req.user.rol;
    return this.contadoresService.findAll(+cliente, +rol, page, limit);
  }

  @Get(':id')
  findOne(@Param('id') id: string, @Request() req) {
    const _idUser = req.user.userId;
    const cliente = req.user.cliente;
    const rol = req.user.rol;
    return this.contadoresService.findOne(+id, +cliente, +rol);
  }

  @Put(':id')
  update(
    @Param('id') id: string,
    @Request() req,
    @Body() updateContadorDto: UpdateContadoresDto,
  ) {
    const idUser = req.user.userId;
    return this.contadoresService.update(
      +id,
      +idUser,
      updateContadorDto,
      +req.user.cliente,
      +req.user.rol,
    );
  }

  @Patch('actualizar/estado/:id')
  updateEstado(
    @Param('id') id: string,
    @Body() updateContadorEstadoDto: UpdateContadoresEstadoDto,
    @Request() req,
  ) {
    const idUser = req.user.userId;
    return this.contadoresService.updateEstado(
      +id,
      +idUser,
      updateContadorEstadoDto,
      +req.user.cliente,
      +req.user.rol,
    );
  }

  @Patch('estatus/:id')
  updateEstatus(
    @Param('id') id: string,
    @Body() updateContadorEstatusDto: UpdateContadoresEstatusDto,
    @Request() req,
  ) {
    const idUser = req.user.userId;
    return this.contadoresService.updateEstatus(
      +id,
      +idUser,
      updateContadorEstatusDto,
      +req.user.cliente,
      +req.user.rol,
    );
  }

  @Delete(':id')
  remove(@Param('id') id: string, @Request() req) {
    const idUser = req.user.userId;
    return this.contadoresService.remove(
      +id,
      +idUser,
      +req.user.cliente,
      +req.user.rol,
    );
  }

  /**
   * D3-02: emite o rota la credencial `x-device-token` del dispositivo.
   * El token se devuelve una sola vez; en BD solo queda su SHA-256.
   */
  @Post(':id/device-token')
  @Roles(1, 2)
  emitirTokenDispositivo(
    @Param('id', ParseIntPipe) id: number,
    @Request() req,
  ) {
    return this.contadoresService.emitirTokenDispositivo(
      id,
      +req.user.userId,
      +req.user.cliente,
      +req.user.rol,
    );
  }

  /** D3-02: revoca la credencial `x-device-token` del dispositivo. */
  @Delete(':id/device-token')
  @Roles(1, 2)
  revocarTokenDispositivo(
    @Param('id', ParseIntPipe) id: number,
    @Request() req,
  ) {
    return this.contadoresService.revocarTokenDispositivo(
      id,
      +req.user.userId,
      +req.user.cliente,
      +req.user.rol,
    );
  }
}

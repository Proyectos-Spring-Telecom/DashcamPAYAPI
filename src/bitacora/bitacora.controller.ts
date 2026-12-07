import {
  Controller,
  Get,
  Body,
  UseGuards,
  Param,
  ParseIntPipe,
  Request,
  ForbiddenException,
  Query,
  DefaultValuePipe,
} from '@nestjs/common';
import { BitacoraLoggerService } from './bitacora.service';
import { JwtAuthGuard } from 'src/guard/jwt-auth.guard';
import { TenantOwnershipGuard } from 'src/common/tenant/tenant-ownership.guard';
import { TenantResource } from 'src/common/tenant/tenant-resource.decorator';
import { ApiResponseCommon } from 'src/common/ApiResponse';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Roles } from 'src/guard/roles.decorator';

@ApiTags('Bitácora')
@ApiBearerAuth('bearer-token')
@UseGuards(JwtAuthGuard, TenantOwnershipGuard)
@Roles(1, 2)
@Controller('bitacora')
@TenantResource('bitacoraEntry')
export class BitacoraController {
  constructor(private readonly bitacoraService: BitacoraLoggerService) {}

  @Get('list') //Obseleto
  async findAllListBitacora(@Request() req): Promise<ApiResponseCommon> {
    const _idUser = req.user.userId;
    const cliente = req.user.cliente;
    const rol = req.user.rol;
    return await this.bitacoraService.findAllListBitacora(+cliente, +rol);
  }

  /**
   * N-09: verificación de la cadena HMAC en un rango (máx. 5000 filas por
   * llamada). Solo superadministrador.
   */
  @Get('integridad/cadena')
  @Roles(1)
  async verifyChain(
    @Query('desde', new DefaultValuePipe(1), ParseIntPipe) desde: number,
    @Query('hasta', new ParseIntPipe({ optional: true })) hasta?: number,
  ) {
    return await this.bitacoraService.verifyChain(desde, hasta);
  }

  // Debe ir antes de ':page/:limit': Express toma la primera que coincide y el
  // ClampPageLimitInterceptor convertía "verify" en un límite válido, así que
  // esta ruta nunca se alcanzaba.
  @Get(':id/verify')
  async verifyIntegrity(@Param('id', ParseIntPipe) id: number, @Request() req) {
    if (Number(req.user.rol) !== 1) {
      throw new ForbiddenException(
        'Solo administradores pueden verificar integridad de bitácora.',
      );
    }
    return await this.bitacoraService.verifyIntegrity(id);
  }

  @Get(':page/:limit')
  findAll(
    @Param('page', ParseIntPipe) page: number,
    @Param('limit', ParseIntPipe) limit: number,
    @Request() req,
  ): Promise<ApiResponseCommon> {
    const _idUser = req.user.userId;
    const cliente = req.user.cliente;
    const rol = req.user.rol;
    return this.bitacoraService.findAll(+cliente, +rol, page, limit);
  }

  @Get(':id')
  async findOne(@Param('id', ParseIntPipe) id: number, @Request() req) {
    return await this.bitacoraService.findOne(
      id,
      Number(req.user.cliente),
      Number(req.user.rol),
    );
  }
}

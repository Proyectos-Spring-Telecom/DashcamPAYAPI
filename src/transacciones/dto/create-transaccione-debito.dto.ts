import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  ValidateIf,
  Min,
  Max,
  MaxLength,
  Matches,
} from 'class-validator';
import { CLAVE_IDEMPOTENCIA_REGEX } from 'src/common/idempotencia';
import { QR_TOKEN_REGEX } from 'src/common/qr-firma';

export class CreateTransaccioneDebitoDto {
  @ApiProperty({
    example: 19.432608,
    description: 'Latitud de la ubicación',
  })
  @IsNumber({ maxDecimalPlaces: 7 })
  @IsNotEmpty()
  latitud: number;

  @ApiProperty({
    example: -99.133209,
    description: 'Longitud de la ubicación',
  })
  @IsNumber({ maxDecimalPlaces: 7 })
  @IsNotEmpty()
  longitud: number;

  @ApiProperty({
    example: 'MON-0001',
    description: 'Número de serie del monedero',
  })
  @ValidateIf((o) => o.esQR === true)
  @IsString()
  @IsNotEmpty({
    message: 'numeroSerieMonedero es obligatorio cuando esQR es true',
  })
  numeroSerieMonedero?: string;

  @ApiPropertyOptional({
    example: '1234567890',
    description: 'ID de la tarjeta del monedero',
  })
  @ValidateIf((o) => o.esQR === false)
  @IsString()
  @IsNotEmpty({ message: 'idCard es obligatorio cuando esQR es false' })
  idCard?: string;

  @ApiProperty({
    example: 'DISP-0001',
    description: 'Número de serie del validador',
  })
  @IsString()
  @IsNotEmpty()
  numeroSerieValidador: string;

  @ApiProperty({
    example: 1,
    description: 'ID del viaje asociado',
  })
  @IsInt()
  @IsNotEmpty()
  idViaje: number;

  @ApiProperty({
    example: false,
    description: 'Indica si la transacción fue realizada mediante QR',
    required: false,
    default: false,
  })
  @IsBoolean()
  @IsOptional()
  esQR?: boolean = false;

  @ApiPropertyOptional({
    example: 'v1.eyJucyI6Ik1PTi0wMDAxIn0.abc',
    description:
      'WP-3.15c: token firmado leído del QR del monedero (campo "token"). ' +
      'Obligatorio con esQR=true cuando QR_SIGNATURE_REQUIRED=true.',
  })
  @ValidateIf((o) => o.esQR === true && o.qrToken != null)
  @IsString()
  @Matches(QR_TOKEN_REGEX, { message: 'qrToken inválido' })
  qrToken?: string;

  @ApiPropertyOptional({
    example: false,
    description: 'Indica si se deben crear múltiples débitos',
    required: false,
    default: false,
  })
  @IsBoolean()
  @IsOptional()
  esMultiple?: boolean = false;

  @ApiPropertyOptional({
    example: 3,
    description:
      'Cantidad de pasajes a registrar. Solo tiene valor si esMultiple es true',
    required: false,
  })
  @ValidateIf((o) => o.esMultiple === true)
  @IsInt({ message: 'cantidadPasajes debe ser un número entero' })
  @Min(1, { message: 'cantidadPasajes debe ser mayor a 0' })
  @Max(50, { message: 'cantidadPasajes no puede ser mayor a 50' })
  @IsNotEmpty({
    message: 'cantidadPasajes es obligatorio cuando esMultiple es true',
  })
  cantidadPasajes?: number;

  @ApiPropertyOptional({
    example: 'a1b2c3d4-e5f6-47a8-9b0c-1d2e3f4a5b6c',
    description:
      'Llave de idempotencia generada por el dispositivo. Si el dispositivo reintenta el mismo cobro con la misma llave, la transacción no se cobra dos veces: se devuelve la transacción ya registrada.',
  })
  @IsString()
  @IsOptional()
  @MaxLength(64)
  @Matches(CLAVE_IDEMPOTENCIA_REGEX, {
    message:
      'claveIdempotencia debe tener 8-64 caracteres alfanuméricos, "-", "_", "." o ":"',
  })
  claveIdempotencia?: string;
}

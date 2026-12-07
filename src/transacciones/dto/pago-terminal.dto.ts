import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';
import { NoPan } from 'src/common/no-pan.validator';

/**
 * Evidencia del cobro presencial (NetPay Smart SDK). Sin PAN, CVV, track ni PIN.
 */
export class PagoTerminalDto {
  @ApiProperty({ example: 'R-000123456', description: 'Folio de la reserva' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(20)
  @Matches(/^[A-Za-z0-9-]+$/, { message: 'folio con formato inválido' })
  folio: string;

  @ApiProperty({ description: 'SaleResponse.orderId' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  @Matches(/^[A-Za-z0-9._:-]+$/, {
    message: 'orderId solo admite letras, dígitos y . _ : -',
  })
  orderId: string;

  @ApiPropertyOptional({ description: 'SaleResponse.transactionId' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  @Matches(/^[A-Za-z0-9._:-]+$/, {
    message: 'transactionId solo admite letras, dígitos y . _ : -',
  })
  transactionId?: string;

  @ApiPropertyOptional({ description: 'SaleResponse.authCode' })
  @IsOptional()
  @IsString()
  @MaxLength(12)
  @Matches(/^[A-Za-z0-9]+$/, { message: 'authCode con formato inválido' })
  authCode?: string;

  @ApiPropertyOptional({ description: 'SaleResponse.rrnNumber' })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  @Matches(/^[A-Za-z0-9]+$/, { message: 'rrn con formato inválido' })
  rrn?: string;

  @ApiProperty({
    example: '100.00',
    description: 'Monto cobrado en la TPV; debe coincidir con el de la reserva',
  })
  @IsString()
  @IsNotEmpty()
  @Matches(/^\d{1,6}(\.\d{1,2})?$/, {
    message: 'montoCobrado debe ser un número con hasta 2 decimales',
  })
  montoCobrado: string;

  @ApiProperty({
    example: 'CREDITO',
    description: 'Naturaleza de la tarjeta usada en la TPV',
  })
  @IsString()
  @IsIn(['CREDITO', 'DEBITO'])
  naturalezaTarjeta: 'CREDITO' | 'DEBITO';

  @ApiPropertyOptional({ description: 'SaleResponse.cardTypeName' })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  @Matches(/^[A-Za-z0-9 ._-]+$/, { message: 'marca con formato inválido' })
  @NoPan()
  marca?: string;

  @ApiPropertyOptional({ description: 'BIN (solo primeros dígitos)' })
  @IsOptional()
  @IsString()
  @MaxLength(8)
  @Matches(/^\d{6,8}$/, { message: 'bin debe tener 6 a 8 dígitos' })
  bin?: string;

  @ApiPropertyOptional({ example: '1234' })
  @IsOptional()
  @IsString()
  @MaxLength(4)
  @Matches(/^\d{4}$/, { message: 'ultimos4 debe tener 4 dígitos' })
  ultimos4?: string;

  @ApiPropertyOptional({ description: 'SaleResponse.transDate' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  @Matches(/^[0-9A-Za-z :/.+-]+$/, {
    message: 'fechaTransaccion con formato inválido',
  })
  fechaTransaccion?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(50)
  @Matches(/^[A-Za-z0-9._:-]+$/, {
    message: 'storeId solo admite letras, dígitos y . _ : -',
  })
  storeId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(50)
  @Matches(/^[A-Za-z0-9._:-]+$/, {
    message: 'afiliacion solo admite letras, dígitos y . _ : -',
  })
  afiliacion?: string;

  @ApiPropertyOptional({ description: 'SaleResponse.moduleTerminal' })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  @Matches(/^[A-Za-z0-9._:-]+$/, {
    message: 'terminal solo admite letras, dígitos y . _ : -',
  })
  terminal?: string;
}

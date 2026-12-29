import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min,
  MinLength, ValidateNested,
} from 'class-validator';
import { EhCpfOuCnpj, formatarCpfCnpj } from '../../../common/validators/cpf.validator';
import { EnderecoEntregaDto } from './pedido.dto';

export class ItemCompraDto {
  @ApiProperty()
  @IsUUID()
  produtoId!: string;

  @ApiProperty({ minimum: 1, maximum: 20 })
  @IsInt()
  @Min(1)
  @Max(20)
  quantidade!: number;
}

/** O carrinho finalizado. O e-mail é o da conta, e os preços são os do banco. */
export class FinalizarCompraDto {
  @ApiProperty({ description: 'Slug da loja', example: 'ana-silva' })
  @IsString()
  loja!: string;

  @ApiProperty({ type: [ItemCompraDto] })
  @IsArray()
  @ArrayMinSize(1, { message: 'O carrinho está vazio.' })
  @ArrayMaxSize(30, { message: 'O carrinho aceita até 30 produtos diferentes.' })
  @ArrayUnique((i: ItemCompraDto) => i?.produtoId, { message: 'Produto repetido no carrinho.' })
  @ValidateNested({ each: true })
  @Type(() => ItemCompraDto)
  itens!: ItemCompraDto[];

  @ApiPropertyOptional({ example: 'MARI10' })
  @IsOptional()
  @IsString()
  cupom?: string;

  @ApiProperty({ example: 'Tatiana Rocha' })
  @IsString()
  @MinLength(3)
  @MaxLength(120)
  clienteNome!: string;

  @ApiProperty({ example: '529.982.247-25' })
  @Transform(({ value }) => formatarCpfCnpj(value))
  @EhCpfOuCnpj()
  clienteCpf!: string;

  @ApiProperty({ example: '(61) 99999-0000' })
  @Matches(/^\(\d{2}\) \d{4,5}-\d{4}$/, { message: 'Telefone deve estar no formato (00) 00000-0000.' })
  clienteTelefone!: string;

  @ApiPropertyOptional({ description: 'Ausente para produto digital' })
  @IsOptional()
  @ValidateNested()
  @Type(() => EnderecoEntregaDto)
  entrega?: EnderecoEntregaDto;
}

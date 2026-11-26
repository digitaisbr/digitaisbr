import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { MotivoReclamacao, StatusReclamacao, StatusVenda } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  IsEmail, IsEnum, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min,
  MinLength, ValidateNested,
} from 'class-validator';
import { PaginationDto } from '../../../common/dto/pagination.dto';
import { EhCpfOuCnpj, formatarCpfCnpj } from '../../../common/validators/cpf.validator';

export class EnderecoEntregaDto {
  @ApiProperty({ example: '70000-000' })
  @Matches(/^\d{5}-\d{3}$/, { message: 'CEP deve estar no formato 00000-000.' })
  cep!: string;

  @ApiProperty({ example: 'SQN 110, Bloco A' })
  @IsString()
  @MinLength(3)
  logradouro!: string;

  @ApiProperty({ example: '113' })
  @IsString()
  @MinLength(1)
  numero!: string;

  @ApiPropertyOptional({ example: 'Apto 201' })
  @IsOptional()
  @IsString()
  complemento?: string;

  @ApiProperty({ example: 'Asa Norte' })
  @IsString()
  @MinLength(2)
  bairro!: string;

  @ApiProperty({ example: 'Brasília' })
  @IsString()
  @MinLength(2)
  cidade!: string;

  @ApiProperty({ example: 'DF' })
  @Matches(/^[A-Za-z]{2}$/, { message: 'UF deve ter duas letras.' })
  @Transform(({ value }) => (typeof value === 'string' ? value.toUpperCase() : value))
  uf!: string;
}

export class CriarPedidoDto {
  @ApiProperty({ description: 'Slug da loja onde a compra acontece', example: 'mariana-ribeiro' })
  @IsString()
  loja!: string;

  @ApiProperty()
  @IsUUID()
  produtoId!: string;

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(20)
  quantidade?: number;

  @ApiPropertyOptional({ example: 'MARI10' })
  @IsOptional()
  @IsString()
  cupom?: string;

  @ApiProperty({ example: 'Tatiana Rocha' })
  @IsString()
  @MinLength(3)
  clienteNome!: string;

  @ApiProperty({ example: 'tatiana@cliente.com' })
  @IsEmail()
  clienteEmail!: string;

  @ApiProperty({ example: '529.982.247-25', description: 'Exigido pelos meios de pagamento e pela nota fiscal' })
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

export class ReclamarDto {
  @ApiProperty({ enum: MotivoReclamacao })
  @IsEnum(MotivoReclamacao)
  motivo!: MotivoReclamacao;

  @ApiProperty({ example: 'O produto chegou com a tampa quebrada.' })
  @IsString()
  @MinLength(10, { message: 'Conte em poucas palavras o que aconteceu.' })
  @MaxLength(2000)
  descricao!: string;
}

export class FiltrarPedidosDto extends PaginationDto {
  @ApiPropertyOptional({ enum: StatusVenda })
  @IsOptional()
  @IsEnum(StatusVenda)
  status?: StatusVenda;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  parceiroId?: string;
}

export class InformarEnvioDto {
  @ApiProperty({ example: 'BR123456789BR' })
  @IsString()
  @MinLength(4)
  @MaxLength(60)
  rastreio!: string;
}

export class ReembolsarDto {
  @ApiProperty({ example: 'Comprador desistiu dentro dos 7 dias.' })
  @IsString()
  @MinLength(5)
  motivo!: string;
}

export class FiltrarReclamacoesDto {
  @ApiPropertyOptional({ enum: StatusReclamacao })
  @IsOptional()
  @IsEnum(StatusReclamacao)
  status?: StatusReclamacao;
}

export class ResolverReclamacaoDto {
  @ApiProperty({ enum: ['RESOLVIDA', 'RECUSADA', 'REEMBOLSADA'] })
  @IsIn([StatusReclamacao.RESOLVIDA, StatusReclamacao.RECUSADA, StatusReclamacao.REEMBOLSADA])
  status!: StatusReclamacao;

  @ApiProperty({ example: 'Parceiro enviou um novo produto; comprador confirmou o recebimento.' })
  @IsString()
  @MinLength(5)
  resolucao!: string;
}

export class RegistrarRepasseDto {
  @ApiProperty()
  @IsUUID()
  parceiroId!: string;

  @ApiProperty({ example: 1250.4 })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  valor!: number;

  @ApiPropertyOptional({ example: 'Pix E2E 1234…' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  referencia?: string;
}

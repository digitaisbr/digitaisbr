import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { ModeloVenda, NivelPlano, TipoBeneficio } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsDateString, IsEmail, IsEnum, IsInt, IsOptional, IsString, IsUrl, Matches, Max, Min, MinLength,
} from 'class-validator';
import { PaginationDto } from '../../../common/dto/pagination.dto';
import { EhCnpj } from '../../../common/validators/cnpj.validator';

export class CriarParceiroDto {
  @ApiProperty({ example: 'Canva Pro' })
  @IsString()
  @MinLength(2)
  nome!: string;

  @ApiPropertyOptional({ example: 'Design & Criação' })
  @IsOptional()
  @IsString()
  segmento?: string;

  @ApiPropertyOptional({ example: '12.345.678/0001-01' })
  @IsOptional()
  @Matches(/^\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}$/, {
    message: 'CNPJ deve estar no formato 00.000.000/0000-00.',
  })
  // só o formato passaria em 11.111.111/1111-11, que não é de ninguém
  @EhCnpj()
  cnpj?: string;

  @ApiPropertyOptional({ example: 'partners@canva.com' })
  @IsOptional()
  @IsEmail()
  email?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  telefone?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUrl({}, { message: 'Site inválido.' })
  site?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUrl({}, { message: 'URL de logo inválida.' })
  logoUrl?: string;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  ativo?: boolean;

  @ApiPropertyOptional({
    enum: ModeloVenda,
    default: ModeloVenda.CHECKOUT,
    description: 'CHECKOUT: o comprador paga na plataforma. AFILIADO: paga no site do parceiro.',
  })
  @IsOptional()
  @IsEnum(ModeloVenda)
  modeloVenda?: ModeloVenda;

  @ApiPropertyOptional({ default: 7, description: 'Dias depois da entrega até liberar o repasse' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  // os 7 dias de arrependimento do Código de Defesa do Consumidor cabem dentro
  @Min(7, { message: 'A carência mínima é de 7 dias, o prazo de arrependimento.' })
  @Max(90)
  carenciaDias?: number;

  @ApiPropertyOptional({
    example: 'https://api.parceiro.com/digitaisbr/pedidos',
    description: 'API de pedidos do parceiro no contrato da plataforma (recebe o pedido pago e informa a situação)',
  })
  @IsOptional()
  @Transform(({ value }) => (value === '' ? null : value))
  @IsUrl({ require_tld: false, protocols: ['https', 'http'], require_protocol: true }, { message: 'Endereço inválido.' })
  pedidosUrl?: string | null;
}

export class AtualizarParceiroDto extends PartialType(CriarParceiroDto) {
  @ApiPropertyOptional({
    description:
      'Até quando os produtos deste parceiro continuam nas vitrines que já os tinham. '
      + 'Ao desligar sem informar, vale o prazo padrão de 60 dias. Religar limpa a data.',
    example: '2026-12-31',
  })
  @IsOptional()
  @IsDateString()
  encerraEm?: string;
}

export class CriarBeneficioDto {
  @ApiProperty({ example: '50% off Canva Pro Anual' })
  @IsString()
  @MinLength(3)
  nome!: string;

  @ApiPropertyOptional({ description: 'ID do parceiro' })
  @IsOptional()
  @IsString()
  parceiroId?: string;

  @ApiProperty({ enum: NivelPlano, description: 'Plano mínimo para acessar' })
  @IsEnum(NivelPlano)
  planoMinimo!: NivelPlano;

  @ApiProperty({ enum: TipoBeneficio })
  @IsEnum(TipoBeneficio)
  tipo!: TipoBeneficio;

  @ApiPropertyOptional({ example: '50%', description: 'Rótulo do valor exibido no card' })
  @IsOptional()
  @IsString()
  valorLabel?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  descricao?: string;

  @ApiPropertyOptional({ description: 'Como resgatar o benefício' })
  @IsOptional()
  @IsString()
  instrucoes?: string;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  ativo?: boolean;
}

export class AtualizarBeneficioDto extends PartialType(CriarBeneficioDto) {}

export class FiltrarBeneficiosDto extends PaginationDto {
  @ApiPropertyOptional({ enum: TipoBeneficio })
  @IsOptional()
  @IsEnum(TipoBeneficio)
  tipo?: TipoBeneficio;

  @ApiPropertyOptional({ enum: NivelPlano })
  @IsOptional()
  @IsEnum(NivelPlano)
  planoMinimo?: NivelPlano;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  parceiroId?: string;

  @ApiPropertyOptional({ description: 'Somente benefícios liberados para o plano do associado' })
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  apenasLiberados?: boolean;
}

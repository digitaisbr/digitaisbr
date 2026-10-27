import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, IsUUID, Min, MinLength } from 'class-validator';

export class CriarNichoDto {
  @ApiProperty({ example: 'Corrida' })
  @IsString()
  @MinLength(2)
  nome!: string;

  @ApiPropertyOptional({ description: 'Categoria à qual a subcategoria pertence; omitido = categoria' })
  @IsOptional()
  @IsUUID()
  paiId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  ordem?: number;
}

export class AtualizarNichoDto {
  @ApiPropertyOptional({ example: 'Corrida de rua' })
  @IsOptional()
  @IsString()
  @MinLength(2)
  nome?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  ordem?: number;
}

export class EncaixarSugestaoDto {
  @ApiProperty({ example: 'fitness e saúde', description: 'Texto livre informado pelos associados' })
  @IsString()
  @MinLength(1)
  texto!: string;

  @ApiProperty({ description: 'Item da lista que passa a classificar esses associados' })
  @IsUUID()
  nichoId!: string;
}

export class AdotarSugestaoDto {
  @ApiProperty({ example: 'Pole dance' })
  @IsString()
  @MinLength(2)
  texto!: string;

  @ApiPropertyOptional({ description: 'Categoria onde a sugestão entra como subcategoria; omitido = nova categoria' })
  @IsOptional()
  @IsUUID()
  paiId?: string;
}

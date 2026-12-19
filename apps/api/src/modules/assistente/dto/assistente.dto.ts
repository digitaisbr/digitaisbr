import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, MaxLength, Min, MinLength,
  ValidateNested,
} from 'class-validator';
import { PaginationDto } from '../../../common/dto/pagination.dto';

export class TurnoDto {
  @ApiProperty({ enum: ['usuario', 'assistente'] })
  @IsIn(['usuario', 'assistente'])
  papel!: 'usuario' | 'assistente';

  @ApiProperty()
  @IsString()
  @MaxLength(6000)
  texto!: string;
}

export class ConversarDto {
  @ApiProperty({ example: 'Minha comissão da venda de ontem não aparece para sacar' })
  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  mensagem!: string;

  @ApiPropertyOptional({ type: [TurnoDto], description: 'Turnos anteriores desta conversa, do mais antigo ao mais novo.' })
  @IsOptional()
  @IsArray()
  // limite de mensagens por sessão (proposta, seção 11): o custo cresce com o histórico
  @ArrayMaxSize(30)
  @ValidateNested({ each: true })
  @Type(() => TurnoDto)
  historico?: TurnoDto[];

  @ApiPropertyOptional({ description: 'Conversa já começada, para continuar o mesmo registro.' })
  @IsOptional()
  @IsUUID()
  conversaId?: string;

  @ApiPropertyOptional({ description: 'Só admin: inclui as entradas técnicas (Asaas, ambiente, deploy).' })
  @IsOptional()
  @IsBoolean()
  tecnico?: boolean;
}

export class AvaliarDto {
  @ApiProperty({ description: 'Posição da resposta na conversa, como devolvida no evento "fim".' })
  @IsInt()
  @Min(0)
  indice!: number;

  @ApiProperty({ enum: [1, -1] })
  @IsIn([1, -1])
  nota!: 1 | -1;
}

export class PedirPessoaDto {
  @ApiPropertyOptional({ example: 'Quero falar com alguém sobre o reembolso.' })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  observacao?: string;
}

export class FiltrarConversasDto extends PaginationDto {
  @ApiPropertyOptional({ enum: ['comprador', 'associado', 'admin', 'tecnico'] })
  @IsOptional()
  @IsIn(['comprador', 'associado', 'admin', 'tecnico'])
  publico?: string;

  @ApiPropertyOptional({ description: 'Só as conversas com alguma resposta avaliada com 👎.' })
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  negativas?: boolean;

  @ApiPropertyOptional({ description: 'Só as que viraram chamado.' })
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  comTicket?: boolean;
}

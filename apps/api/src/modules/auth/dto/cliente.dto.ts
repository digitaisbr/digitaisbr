import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEmail, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { EhCpfOuCnpj, formatarCpfCnpj } from '../../../common/validators/cpf.validator';

/** Loja de onde a pessoa veio: volta para ela depois do link do e-mail. */
class ComLoja {
  @ApiPropertyOptional({ example: 'ana-silva' })
  @IsOptional()
  @Matches(/^[a-z0-9-]{1,80}$/, { message: 'Loja inválida.' })
  loja?: string;
}

export class CadastrarClienteDto extends ComLoja {
  @ApiProperty({ example: 'Tatiana Rocha' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(3, { message: 'Informe seu nome completo.' })
  @MaxLength(120)
  nome!: string;

  @ApiProperty({ example: 'tatiana@cliente.com' })
  @IsEmail({}, { message: 'Informe um e-mail válido.' })
  @MaxLength(200)
  email!: string;

  @ApiProperty({ example: '529.982.247-25' })
  @Transform(({ value }) => formatarCpfCnpj(value))
  @EhCpfOuCnpj()
  cpfCnpj!: string;

  @ApiProperty({ example: '(61) 99999-0000' })
  @Matches(/^\(\d{2}\) \d{4,5}-\d{4}$/, { message: 'Telefone deve estar no formato (00) 00000-0000.' })
  telefone!: string;

  @ApiProperty({ minLength: 8 })
  @IsString()
  @MinLength(8, { message: 'A senha deve ter ao menos 8 caracteres.' })
  // o bcrypt ignora o que passa de 72 bytes
  @MaxLength(72, { message: 'A senha pode ter até 72 caracteres.' })
  senha!: string;
}

export class EmailDto extends ComLoja {
  @ApiProperty({ example: 'tatiana@cliente.com' })
  @IsEmail({}, { message: 'Informe um e-mail válido.' })
  email!: string;
}

export class TokenDto {
  @ApiProperty({ description: 'Token do link recebido por e-mail' })
  @IsString()
  @MinLength(20, { message: 'Link inválido.' })
  @MaxLength(200, { message: 'Link inválido.' })
  token!: string;
}

export class RedefinirSenhaDto extends TokenDto {
  @ApiProperty({ minLength: 8 })
  @IsString()
  @MinLength(8, { message: 'A senha deve ter ao menos 8 caracteres.' })
  @MaxLength(72, { message: 'A senha pode ter até 72 caracteres.' })
  novaSenha!: string;
}

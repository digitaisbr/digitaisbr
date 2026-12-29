import {
  Body, Controller, ForbiddenException, Get, HttpCode, HttpStatus, Post, Req,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { Throttle } from '@nestjs/throttler';
import { Request } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { AuthService } from './auth.service';
import { ContasClienteService } from './contas-cliente.service';
import { AlterarSenhaDto } from './dto/alterar-senha.dto';
import { CadastrarClienteDto, EmailDto, RedefinirSenhaDto, TokenDto } from './dto/cliente.dto';
import { CodigoAcessoDto } from './dto/codigo-acesso.dto';
import { LoginDto } from './dto/login.dto';
import { RefreshDto } from './dto/refresh.dto';
import { RegistrarDto } from './dto/registrar.dto';

@ApiTags('Autenticação')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly contas: ContasClienteService,
    private readonly config: ConfigService,
  ) {}

  @Public()
  @Post('codigo-acesso')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Valida o código de acesso da plataforma (gate anterior ao login)' })
  validarCodigo(@Body() dto: CodigoAcessoDto) {
    return this.auth.validarCodigoAcesso(dto.codigo);
  }

  @Public()
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Autentica e devolve access + refresh token' })
  @ApiResponse({ status: 200, description: 'Autenticado' })
  @ApiResponse({ status: 401, description: 'Credenciais inválidas' })
  login(@Body() dto: LoginDto, @Req() req: Request) {
    return this.auth.login(dto, req.ip);
  }

  /**
   * Auto-cadastro. **Desligado por padrão.**
   *
   * Como está, cria o associado já ATIVO, com assinatura ativa e loja, e
   * devolve a sessão pronta — tudo sem cobrar nada. Enquanto o fluxo de adesão
   * (escolha do plano → termos → pagamento → confirmação) não existir, deixar
   * a rota aberta é dar associação de graça a quem souber o endereço.
   *
   * Religar exige PERMITIR_AUTO_CADASTRO=true e, antes disso, que o pagamento
   * passe a condicionar a ativação.
   */
  @Public()
  @Post('registrar')
  @ApiOperation({
    summary: 'Cria uma conta de associado (desativado até existir o fluxo de adesão)',
  })
  registrar(@Body() dto: RegistrarDto) {
    if (this.config.get<string>('PERMITIR_AUTO_CADASTRO') !== 'true') {
      throw new ForbiddenException(
        'O cadastro pelo site ainda não está disponível. Fale com a associação.',
      );
    }
    return this.auth.registrar(dto);
  }

  // ---------------------------------------------------------------- conta de quem compra

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('cliente/cadastro')
  @ApiOperation({ summary: 'Cria a conta de cliente das lojas e envia o link de confirmação' })
  cadastrarCliente(@Body() dto: CadastrarClienteDto) {
    return this.contas.cadastrar(dto);
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('confirmar-email')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Confirma o e-mail pelo link recebido' })
  confirmarEmail(@Body() dto: TokenDto) {
    return this.contas.confirmarEmail(dto.token);
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('reenviar-confirmacao')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Reenvia o link de confirmação' })
  reenviarConfirmacao(@Body() dto: EmailDto) {
    return this.contas.reenviarConfirmacao(dto);
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('esqueci-senha')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Envia o link para criar uma nova senha (qualquer conta)' })
  esqueciSenha(@Body() dto: EmailDto) {
    return this.contas.esqueciSenha(dto);
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('redefinir-senha')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Troca a senha pelo link recebido e encerra as sessões' })
  redefinirSenha(@Body() dto: RedefinirSenhaDto) {
    return this.contas.redefinirSenha(dto);
  }

  @Public()
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Renova o access token (com rotação do refresh)' })
  refresh(@Body() dto: RefreshDto) {
    return this.auth.renovar(dto.refreshToken);
  }

  @Roles(Role.CLIENTE, Role.ASSOCIADO, Role.ADMIN)
  @ApiBearerAuth()
  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Revoga todos os refresh tokens do usuário' })
  logout(@CurrentUser('id') usuarioId: string) {
    return this.auth.logout(usuarioId);
  }

  @Roles(Role.CLIENTE, Role.ASSOCIADO, Role.ADMIN)
  @ApiBearerAuth()
  @Get('perfil')
  @ApiOperation({ summary: 'Dados do usuário autenticado' })
  perfil(@CurrentUser('id') usuarioId: string) {
    return this.auth.perfil(usuarioId);
  }

  @Roles(Role.CLIENTE, Role.ASSOCIADO, Role.ADMIN)
  @ApiBearerAuth()
  @Post('alterar-senha')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Altera a senha e encerra as sessões abertas' })
  alterarSenha(@CurrentUser('id') usuarioId: string, @Body() dto: AlterarSenhaDto) {
    return this.auth.alterarSenha(usuarioId, dto);
  }
}

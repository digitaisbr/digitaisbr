import { Body, Controller, ForbiddenException, Headers, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { timingSafeEqual } from 'node:crypto';
import { Public } from '../../common/decorators/public.decorator';
import { PedidosService } from './pedidos.service';

@ApiTags('Pagamentos')
@Controller('pagamentos')
export class PagamentosController {
  constructor(
    private readonly pedidos: PedidosService,
    private readonly config: ConfigService,
  ) {}

  /**
   * Avisos do Asaas (pagamento recebido, estorno, bloqueio de split...).
   * Pública no sentido de não exigir login: a autenticação é o token que a
   * associação cadastra no webhook do Asaas e que volta no cabeçalho
   * `asaas-access-token`. Sem limite de taxa: o Asaas manda em rajadas.
   */
  @Public()
  @SkipThrottle()
  @Post('asaas/webhook')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Recebe os avisos do Asaas (exige o cabeçalho asaas-access-token)' })
  async asaas(@Headers('asaas-access-token') token: string | undefined, @Body() corpo: Record<string, unknown>) {
    const esperado = this.config.get<string>('ASAAS_WEBHOOK_TOKEN');
    if (!esperado || !token || !iguais(token, esperado)) throw new ForbiddenException('Token inválido.');
    return this.pedidos.receberEventoAsaas(corpo);
  }
}

function iguais(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

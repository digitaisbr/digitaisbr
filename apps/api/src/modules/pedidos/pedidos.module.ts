import { Logger, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { GATEWAY_PAGAMENTO, type GatewayPagamento } from './gateway/gateway-pagamento';
import { GatewaySimulado } from './gateway/gateway-simulado';
import { PedidosController } from './pedidos.controller';
import { PedidosService } from './pedidos.service';

/**
 * Escolhe o meio de pagamento por PAGAMENTO_GATEWAY. Fora de produção o
 * padrão é o simulado; em produção, sem meio real, o checkout fica desligado
 * em vez de aceitar pedidos que ninguém cobra.
 */
function escolherGateway(config: ConfigService): GatewayPagamento | null {
  const escolhido = config.get<string>('PAGAMENTO_GATEWAY');
  const producao = config.get<string>('NODE_ENV') === 'production';
  if (escolhido === 'simulado' || (!escolhido && !producao)) {
    if (producao) new Logger('Pagamentos').warn('Pagamento SIMULADO em produção: nenhum pedido é cobrado.');
    return new GatewaySimulado();
  }
  if (escolhido) new Logger('Pagamentos').error(`Meio de pagamento desconhecido: "${escolhido}".`);
  return null;
}

@Module({
  controllers: [PedidosController],
  providers: [
    PedidosService,
    { provide: GATEWAY_PAGAMENTO, inject: [ConfigService], useFactory: escolherGateway },
  ],
  exports: [PedidosService, GATEWAY_PAGAMENTO],
})
export class PedidosModule {}

import { Logger, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ComprasController } from './compras.controller';
import { GatewayAsaas } from './gateway/gateway-asaas';
import { GATEWAY_PAGAMENTO, type GatewayPagamento } from './gateway/gateway-pagamento';
import { GatewaySimulado } from './gateway/gateway-simulado';
import { PagamentosController } from './pagamentos.controller';
import { PedidosController } from './pedidos.controller';
import { PedidosService } from './pedidos.service';

/**
 * Escolhe o meio de pagamento por PAGAMENTO_GATEWAY. Fora de produção o
 * padrão é o simulado; em produção, sem meio real, o checkout fica desligado
 * em vez de aceitar pedidos que ninguém cobra. Um meio mal configurado também
 * desliga o checkout, com o motivo no log.
 */
function escolherGateway(config: ConfigService): GatewayPagamento | null {
  const log = new Logger('Pagamentos');
  const escolhido = config.get<string>('PAGAMENTO_GATEWAY');
  const producao = config.get<string>('NODE_ENV') === 'production';

  if (escolhido === 'asaas') {
    const faltando = ['ASAAS_API_URL', 'ASAAS_API_KEY', 'ASAAS_WEBHOOK_TOKEN', 'CHAVE_CIFRA'].filter((k) => !config.get(k));
    if (faltando.length) {
      log.error(`Asaas sem ${faltando.join(', ')}: checkout desligado.`);
      return null;
    }
    const url = config.get<string>('ASAAS_API_URL')!;
    if (producao && url.includes('sandbox')) log.warn('Asaas apontando para o SANDBOX em produção.');
    return new GatewayAsaas({
      url,
      chave: config.get<string>('ASAAS_API_KEY')!,
      walletId: config.get<string>('ASAAS_WALLET_ID') || undefined,
      custoPix: Number(config.get<string>('ASAAS_CUSTO_PIX') ?? '1.99'),
    });
  }
  if (escolhido === 'simulado' || (!escolhido && !producao)) {
    if (producao) log.warn('Pagamento SIMULADO em produção: nenhum pedido é cobrado.');
    return new GatewaySimulado();
  }
  if (escolhido) log.error(`Meio de pagamento desconhecido: "${escolhido}".`);
  return null;
}

@Module({
  controllers: [ComprasController, PedidosController, PagamentosController],
  providers: [
    PedidosService,
    { provide: GATEWAY_PAGAMENTO, inject: [ConfigService], useFactory: escolherGateway },
  ],
  exports: [PedidosService, GATEWAY_PAGAMENTO],
})
export class PedidosModule {}

import { Logger } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import type { Cobranca, ClienteCobranca, GatewayPagamento } from './gateway-pagamento';

/** Minutos para pagar o Pix antes de o estoque reservado voltar. */
export const MINUTOS_PARA_PAGAR = 30;

/**
 * Meio de pagamento de mentira, para testar o checkout de ponta a ponta
 * enquanto o real não é escolhido. Não movimenta dinheiro: o pagamento é
 * confirmado pelo botão "Simular pagamento" da tela do pedido.
 *
 * Nunca roda em produção — o módulo recusa o checkout lá sem meio real.
 */
export class GatewaySimulado implements GatewayPagamento {
  readonly nome = 'simulado';
  readonly simulado = true;
  private readonly logger = new Logger(GatewaySimulado.name);

  async cobrar(pedido: { ref: string; valor: number; descricao: string; cliente: ClienteCobranca }): Promise<Cobranca> {
    const ref = `SIM-${randomBytes(6).toString('hex')}`;
    this.logger.log(`Cobrança ${ref} de R$ ${pedido.valor.toFixed(2)} para ${pedido.ref}`);
    return {
      ref,
      pixCopiaECola: `00020126580014BR.GOV.BCB.PIX0136${ref}5204000053039865406${pedido.valor.toFixed(2)}5802BR6304SIMU`,
      expiraEm: new Date(Date.now() + MINUTOS_PARA_PAGAR * 60_000),
    };
  }

  async estornar(cobranca: { ref: string; valor: number }): Promise<void> {
    this.logger.log(`Estorno de R$ ${cobranca.valor.toFixed(2)} da cobrança ${cobranca.ref}`);
  }
}

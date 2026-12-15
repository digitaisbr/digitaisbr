import { Logger } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import type { Cobranca, ClienteCobranca, GatewayPagamento } from './gateway-pagamento';

/** Minutos para pagar o Pix antes de o estoque reservado voltar. */
export const MINUTOS_PARA_PAGAR = 30;

/**
 * Meio de pagamento de mentira, para testar o checkout de ponta a ponta sem
 * dinheiro. O pagamento é confirmado pelo botão "Simular pagamento" da tela
 * do pedido. Não divide no pagamento: a associação "recebe" tudo e repassa.
 *
 * Nunca roda em produção sem aviso — o módulo registra o alerta.
 */
export class GatewaySimulado implements GatewayPagamento {
  readonly nome = 'simulado';
  readonly simulado = true;
  readonly divideNoPagamento = false;
  private readonly logger = new Logger(GatewaySimulado.name);

  custoMaximo(): number {
    return 0;
  }

  async cobrar(pedido: { ref: string; valor: number; descricao: string; cliente: ClienteCobranca }): Promise<Cobranca> {
    const ref = `SIM-${randomBytes(6).toString('hex')}`;
    this.logger.log(`Cobrança ${ref} de R$ ${pedido.valor.toFixed(2)} para ${pedido.ref}`);
    return {
      ref,
      pixCopiaECola: `00020126580014BR.GOV.BCB.PIX0136${ref}5204000053039865406${pedido.valor.toFixed(2)}5802BR6304SIMU`,
      expiraEm: new Date(Date.now() + MINUTOS_PARA_PAGAR * 60_000),
    };
  }

  async estornar(cobranca: { ref: string; valor: number }): Promise<{ aguardandoAutorizacao: boolean }> {
    this.logger.log(`Estorno de R$ ${cobranca.valor.toFixed(2)} da cobrança ${cobranca.ref}`);
    return { aguardandoAutorizacao: false };
  }

  async cancelar(): Promise<void> {}

  async liberarGarantia(): Promise<void> {}
}

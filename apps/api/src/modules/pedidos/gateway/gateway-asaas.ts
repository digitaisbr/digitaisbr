import { Logger } from '@nestjs/common';
import type { Cobranca, ClienteCobranca, Conta, GatewayPagamento, Parte } from './gateway-pagamento';
import { MINUTOS_PARA_PAGAR } from './gateway-simulado';

/** Quanto esperar o Asaas antes de desistir da chamada. */
const TEMPO_LIMITE_MS = 15_000;

export class FalhaNoAsaas extends Error {
  constructor(
    mensagem: string,
    readonly status?: number,
  ) {
    super(mensagem);
  }
}

export interface ConfigAsaas {
  /** https://api-sandbox.asaas.com/v3 nos testes, https://api.asaas.com/v3 em produção. */
  url: string;
  /** Chave da conta principal, a da associação. */
  chave: string;
  /** Carteira da associação, para receber a taxa no split. Vazio = consulta na API. */
  walletId?: string;
  /** Maior tarifa do Asaas por cobrança Pix, em reais. */
  custoPix: number;
}

/**
 * O Asaas como meio de pagamento (decisão de 26/11, com o estudo do time em
 * docs/). A cobrança da loja sai da subconta do fornecedor, com a chave dela:
 * o valor da venda nunca passa pela conta da associação, que recebe só a taxa,
 * pelo split. A comissão vai pelo split para a subconta do associado. A Conta
 * Escrow da subconta do fornecedor segura a cobrança inteira, com as partes do
 * split, até a plataforma mandar liberar.
 *
 * Por ora só Pix, com o código mostrado na nossa página do pedido. Cartão,
 * parcelado e assinatura vêm pelo checkout hospedado do Asaas, depois.
 *
 * Referência: docs.asaas.com (split, Conta Escrow, estorno, webhooks).
 */
export class GatewayAsaas implements GatewayPagamento {
  readonly nome = 'asaas';
  readonly simulado = false;
  readonly divideNoPagamento = true;
  private readonly logger = new Logger(GatewayAsaas.name);
  private carteiraAssociacao?: Promise<string>;

  readonly pagarNoTeste?: (cobranca: { ref: string; emissor: Conta }) => Promise<void>;

  constructor(private readonly config: ConfigAsaas) {
    // o sandbox tem uma rota que dá a cobrança por paga; a de produção, não
    if (/sandbox/.test(config.url)) {
      this.pagarNoTeste = async (c) => {
        const chave = this.chaveDe(c.emissor);
        try {
          await this.chamar(chave, 'POST', `/sandbox/payment/${c.ref}/confirm`);
        } catch (e) {
          // o sandbox às vezes responde depois do nosso limite, ou recusa porque
          // um clique anterior já pagou: o que vale é a situação da cobrança
          const { status } = await this.chamar<{ status: string }>(chave, 'GET', `/payments/${c.ref}`);
          if (status !== 'RECEIVED' && status !== 'CONFIRMED') throw e;
        }
      };
    }
  }

  custoMaximo(): number {
    return this.config.custoPix;
  }

  async cobrar(pedido: {
    ref: string;
    valor: number;
    descricao: string;
    cliente: ClienteCobranca;
    emissor: Conta;
    partes: Parte[];
  }): Promise<Cobranca> {
    const chave = this.chaveDe(pedido.emissor);
    const cliente = await this.cliente(chave, pedido.cliente);
    const split = await Promise.all(
      pedido.partes
        .filter((p) => p.valor > 0)
        .map(async (p) => ({
          walletId: p.walletId ?? (await this.carteiraDaAssociacao()),
          // valor fixo, calculado aqui sobre o bruto: o percentual do Asaas
          // incide sobre o líquido, depois da tarifa, e daria outro número
          fixedValue: p.valor,
          description: p.descricao,
        })),
    );

    const cobranca = await this.chamar<{ id: string }>(chave, 'POST', '/payments', {
      customer: cliente,
      billingType: 'PIX',
      value: pedido.valor,
      dueDate: hojeEmBrasilia(),
      description: pedido.descricao.slice(0, 500),
      externalReference: pedido.ref,
      ...(split.length ? { split } : {}),
    });
    // sem QR Code o pedido não nasce: a cobrança não pode ficar aberta no Asaas
    const pix = await this.chamar<{ payload: string }>(chave, 'GET', `/payments/${cobranca.id}/pixQrCode`).catch(
      async (e: unknown) => {
        await this.chamar(chave, 'DELETE', `/payments/${cobranca.id}`).catch(() => undefined);
        throw e;
      },
    );
    this.logger.log(`Cobrança ${cobranca.id} de R$ ${pedido.valor.toFixed(2)} para ${pedido.ref}`);

    return {
      ref: cobranca.id,
      pixCopiaECola: pix.payload,
      // o QR Code do Asaas vale até o fim do dia; o nosso prazo é menor, para
      // o estoque reservado não ficar preso. Vencido, a cobrança é cancelada
      expiraEm: new Date(Date.now() + MINUTOS_PARA_PAGAR * 60_000),
    };
  }

  /**
   * Medido no sandbox (15/12):
   * - sem splitRefunds o Asaas tira tudo do emissor e as partes do split ficam
   *   com quem recebeu, então cada parte é devolvida explicitamente;
   * - com a garantia ativa o estorno é recusado ("saldo insuficiente"): o
   *   retido não conta como saldo. A garantia é solta e o estorno vem em
   *   seguida, desde que o emissor tenha saldo livre para o valor inteiro,
   *   que é o que o Asaas confere. Sem esse saldo, nada é solto.
   */
  async estornar(cobranca: { ref: string; valor: number; emissor: Conta }): Promise<{ aguardandoAutorizacao: boolean }> {
    const chave = this.chaveDe(cobranca.emissor);
    const pagamento = await this.chamar<{
      split?: { id: string; totalValue: number; status: string }[] | null;
      escrow?: { id: string; status: string } | null;
    }>(chave, 'GET', `/payments/${cobranca.ref}`);

    const { balance } = await this.chamar<{ balance: number }>(chave, 'GET', '/finance/balance');
    const retido = pagamento.escrow?.status === 'ACTIVE';
    // o que a garantia vai soltar para o próprio emissor entra na conta antes do estorno
    const liquidoRetido = retido ? cobranca.valor - (pagamento.split ?? []).reduce((t, s) => t + s.totalValue, 0) - this.config.custoPix : 0;
    if (balance + Math.max(liquidoRetido, 0) < cobranca.valor) {
      throw new FalhaNoAsaas(
        `A conta do vendedor tem R$ ${balance.toFixed(2)} livres e o estorno pede R$ ${cobranca.valor.toFixed(2)}. ` +
          'O Asaas só estorna com o valor inteiro disponível nessa conta.',
        400,
      );
    }
    if (retido) await this.chamar(this.config.chave, 'POST', `/escrow/${pagamento.escrow!.id}/finish`);

    const splitRefunds = (pagamento.split ?? [])
      .filter((s) => s.status === 'DONE')
      .map((s) => ({ id: s.id, value: s.totalValue }));
    const estornado = await this.chamar<{ refunds?: { status: string }[] | null }>(chave, 'POST', `/payments/${cobranca.ref}/refund`, {
      value: cobranca.valor,
      description: 'Reembolso pela DIGITAIS BR',
      ...(splitRefunds.length ? { splitRefunds } : {}),
    });
    // sem IPs autorizados na conta principal, o Asaas segura o estorno até alguém aprovar no painel
    const ultimo = estornado.refunds?.at(-1);
    return { aguardandoAutorizacao: ultimo?.status === 'AWAITING_CRITICAL_ACTION_AUTHORIZATION' };
  }

  async cancelar(cobranca: { ref: string; emissor: Conta }): Promise<void> {
    await this.chamar(this.chaveDe(cobranca.emissor), 'DELETE', `/payments/${cobranca.ref}`);
  }

  /**
   * A Conta Escrow fica na subconta que emite (o fornecedor): ela retém a
   * cobrança inteira, com as partes do split. Na subconta que só recebe pelo
   * split nada fica retido (medido no sandbox em 15/12). A garantia é lida
   * com a chave do emissor e solta com a da conta principal, a única que o
   * Asaas aceita para isso; soltar libera todas as partes de uma vez.
   */
  async liberarGarantia(cobranca: { ref: string; emissor: Conta }): Promise<void> {
    let garantia: { id?: string; status?: string } | null;
    try {
      garantia = await this.chamar(this.chaveDe(cobranca.emissor), 'GET', `/payments/${cobranca.ref}/escrow`);
    } catch (e) {
      // sem garantia (Conta Escrow desligada ou prazo do Asaas já vencido): nada a soltar
      if (e instanceof FalhaNoAsaas && e.status === 404) return;
      throw e;
    }
    if (!garantia?.id || garantia.status !== 'ACTIVE') return;
    await this.chamar(this.config.chave, 'POST', `/escrow/${garantia.id}/finish`);
  }

  // ---------------------------------------------------------------- apoio

  /** O cliente na conta que cobra: reaproveita o do mesmo CPF, para não duplicar no painel. */
  private async cliente(chave: string, c: ClienteCobranca): Promise<string> {
    const cpfCnpj = c.cpf.replace(/\D/g, '');
    const achados = await this.chamar<{ data: { id: string }[] }>(chave, 'GET', `/customers?cpfCnpj=${cpfCnpj}`);
    if (achados.data[0]) return achados.data[0].id;
    const novo = await this.chamar<{ id: string }>(chave, 'POST', '/customers', {
      name: c.nome,
      cpfCnpj,
      email: c.email,
      // quem avisa o comprador é a plataforma, pela página do pedido
      notificationDisabled: true,
    });
    return novo.id;
  }

  private carteiraDaAssociacao(): Promise<string> {
    if (this.config.walletId) return Promise.resolve(this.config.walletId);
    this.carteiraAssociacao ??= this.chamar<{ data: { id: string }[] }>(this.config.chave, 'GET', '/wallets')
      .then((r) => {
        if (!r.data[0]) throw new FalhaNoAsaas('A conta principal não tem carteira.');
        return r.data[0].id;
      })
      .catch((e) => {
        this.carteiraAssociacao = undefined; // tenta de novo na próxima cobrança
        throw e;
      });
    return this.carteiraAssociacao;
  }

  private chaveDe(conta: Conta): string {
    return conta?.chave ?? this.config.chave;
  }

  private async chamar<T = unknown>(chave: string, metodo: string, caminho: string, corpo?: unknown): Promise<T> {
    let resposta: Response;
    try {
      resposta = await fetch(`${this.config.url.replace(/\/+$/, '')}${caminho}`, {
        method: metodo,
        headers: {
          access_token: chave,
          // obrigatório para contas criadas desde 13/06/2024
          'user-agent': 'DigitaisBR/1.0 (Node.js)',
          ...(corpo === undefined ? {} : { 'content-type': 'application/json' }),
        },
        body: corpo === undefined ? undefined : JSON.stringify(corpo),
        signal: AbortSignal.timeout(TEMPO_LIMITE_MS),
      });
    } catch (e) {
      throw new FalhaNoAsaas(`Sem resposta do Asaas: ${(e as Error).message}`);
    }
    const dados = (await resposta.json().catch(() => null)) as
      | (T & { errors?: { description?: string }[] })
      | null;
    if (!resposta.ok) {
      const motivo = dados?.errors?.map((e) => e.description).filter(Boolean).join('; ');
      throw new FalhaNoAsaas(`Asaas respondeu ${resposta.status} em ${metodo} ${caminho}${motivo ? `: ${motivo}` : ''}`, resposta.status);
    }
    return dados as T;
  }
}

/** Data de hoje no fuso de Brasília, no formato do Asaas (AAAA-MM-DD). */
function hojeEmBrasilia(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
}

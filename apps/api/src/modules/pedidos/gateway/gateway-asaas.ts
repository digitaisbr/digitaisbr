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
 * pelo split. A comissão vai pelo split para a subconta do associado, onde a
 * Conta Escrow a segura até a plataforma mandar liberar.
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

  constructor(private readonly config: ConfigAsaas) {}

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
    const pix = await this.chamar<{ payload: string }>(chave, 'GET', `/payments/${cobranca.id}/pixQrCode`);
    this.logger.log(`Cobrança ${cobranca.id} de R$ ${pedido.valor.toFixed(2)} para ${pedido.ref}`);

    return {
      ref: cobranca.id,
      pixCopiaECola: pix.payload,
      // o QR Code do Asaas vale até o fim do dia; o nosso prazo é menor, para
      // o estoque reservado não ficar preso. Vencido, a cobrança é cancelada
      expiraEm: new Date(Date.now() + MINUTOS_PARA_PAGAR * 60_000),
    };
  }

  async estornar(cobranca: { ref: string; valor: number; emissor: Conta }): Promise<void> {
    // sem splitRefunds, o Asaas desfaz cada parte do split na conta de quem a recebeu
    await this.chamar(this.chaveDe(cobranca.emissor), 'POST', `/payments/${cobranca.ref}/refund`, {
      value: cobranca.valor,
      description: 'Reembolso pela DIGITAIS BR',
    });
  }

  async cancelar(cobranca: { ref: string; emissor: Conta }): Promise<void> {
    await this.chamar(this.chaveDe(cobranca.emissor), 'DELETE', `/payments/${cobranca.ref}`);
  }

  /**
   * A garantia é consultada com a chave da subconta que recebeu, como manda
   * a documentação. A mesma chave é usada para liberar — a confirmar no
   * sandbox, que a documentação não diz qual chave a liberação aceita.
   */
  async liberarGarantia(cobranca: { ref: string; recebedor: Conta }): Promise<void> {
    const chave = this.chaveDe(cobranca.recebedor);
    let garantia: { id?: string; finishDate?: string | null } | null;
    try {
      garantia = await this.chamar(chave, 'GET', `/payments/${cobranca.ref}/escrow`);
    } catch (e) {
      // sem garantia (Conta Escrow desligada ou prazo do Asaas já vencido): nada a soltar
      if (e instanceof FalhaNoAsaas && e.status === 404) return;
      throw e;
    }
    if (!garantia?.id || garantia.finishDate) return;
    await this.chamar(chave, 'POST', `/escrow/${garantia.id}/finish`);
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

/**
 * O que o checkout precisa de um meio de pagamento.
 *
 * Cada meio vira uma classe que cumpre este contrato, e a troca é uma linha
 * no módulo. O real é o Asaas (decisão de 26/11); o simulado fica para testar
 * sem dinheiro.
 */
export interface GatewayPagamento {
  readonly nome: string;
  /** Simulado: a tela do pedido oferece "Simular pagamento". */
  readonly simulado: boolean;
  /**
   * O meio divide a venda no pagamento (split): a cobrança sai da conta do
   * fornecedor e cada parte cai na conta de quem recebe. Exige conta aprovada
   * do fornecedor e do associado. Sem isso, a associação recebe tudo e repassa.
   */
  readonly divideNoPagamento: boolean;

  /**
   * O máximo que o meio pode descontar de uma cobrança deste valor. A
   * comissão e a taxa da associação têm de caber no que sobra: se passarem,
   * o meio bloqueia o split.
   */
  custoMaximo(valor: number): number;

  /** Abre a cobrança Pix do pedido. */
  cobrar(pedido: {
    ref: string;
    valor: number;
    descricao: string;
    cliente: ClienteCobranca;
    emissor: Conta;
    partes: Parte[];
  }): Promise<Cobranca>;

  /**
   * Devolve ao comprador o que ele pagou; cada parte do split volta de quem a
   * recebeu. Aguardando autorização: o meio aceitou o pedido, mas só devolve
   * depois de alguém aprovar no painel dele.
   */
  estornar(cobranca: { ref: string; valor: number; emissor: Conta }): Promise<{ aguardandoAutorizacao: boolean }>;

  /** Derruba a cobrança ainda não paga, para o Pix vencido não ser pago. */
  cancelar(cobranca: { ref: string; emissor: Conta }): Promise<void>;

  /**
   * Só em ambiente de testes do meio (sandbox): dá a cobrança por paga, para o
   * botão "Simular pagamento" da página do pedido. Ausente em produção.
   */
  pagarNoTeste?(cobranca: { ref: string; emissor: Conta }): Promise<void>;

  /** Solta a cobrança retida na conta de quem a emitiu, com todas as partes (fim da carência). */
  liberarGarantia(cobranca: { ref: string; emissor: Conta }): Promise<void>;
}

/** A conta onde a operação acontece. Nulo = a conta da associação. */
export type Conta = { chave: string } | null;

/** Uma fatia do split. Carteira nula = a conta da associação. */
export interface Parte {
  walletId: string | null;
  valor: number;
  descricao: string;
}

export interface ClienteCobranca {
  nome: string;
  email: string;
  cpf: string;
}

export interface Cobranca {
  /** Identificador da cobrança no meio de pagamento. */
  ref: string;
  pixCopiaECola: string;
  expiraEm: Date;
}

export const GATEWAY_PAGAMENTO = Symbol('GATEWAY_PAGAMENTO');

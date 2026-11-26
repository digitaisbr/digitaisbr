/**
 * O que o checkout precisa de um meio de pagamento.
 *
 * A associação ainda não escolheu o meio (a PayApp está em avaliação), e a
 * escolha não deve mexer no resto do checkout: cada meio vira uma classe que
 * cumpre este contrato, e a troca é uma linha no módulo.
 */
export interface GatewayPagamento {
  readonly nome: string;
  /** Simulado: a tela do pedido oferece "Simular pagamento". */
  readonly simulado: boolean;

  /** Abre a cobrança Pix do pedido. */
  cobrar(pedido: { ref: string; valor: number; descricao: string; cliente: ClienteCobranca }): Promise<Cobranca>;

  /** Devolve ao comprador o que ele pagou. */
  estornar(cobranca: { ref: string; valor: number }): Promise<void>;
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

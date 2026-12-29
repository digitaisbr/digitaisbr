import type { StatusVenda } from '@/api/tipos';

export type SituacaoCompra = 'AGUARDANDO_PGTO' | 'PAGA' | 'CANCELADA';

/** Situação do pedido nas palavras de quem compra. */
export const ROTULO_PEDIDO: Record<StatusVenda, string> = {
  AGUARDANDO_PGTO: 'Aguardando pagamento',
  PAGA: 'Preparando',
  ENVIADA: 'Enviado',
  ENTREGUE: 'Entregue',
  CANCELADA: 'Cancelado',
  REEMBOLSADA: 'Reembolsado',
};

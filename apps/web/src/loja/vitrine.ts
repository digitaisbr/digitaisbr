import { useApi } from '@/api/hooks';

export interface ProdutoVitrine {
  id: string;
  nome: string;
  descricao: string | null;
  preco: number;
  imagemUrl: string | null;
  checkoutUrl: string | null;
  categoria: string;
  destaque: boolean;
  /** parceria encerrada: último dia em que o produto fica na vitrine */
  disponivelAte: string | null;
  /** código de origem; passa pelo redirecionador para atribuir a venda */
  codigoAfiliado: string | null;
  /** compra pelo carrinho da plataforma; falso = no site do parceiro */
  checkoutProprio: boolean;
  /** -1 = sem limite */
  estoque: number;
}

export interface VitrinePublica {
  nome: string;
  slug: string;
  descricao: string | null;
  corPrimaria: string | null;
  bannerUrl: string | null;
  logoUrl: string | null;
  associado: { nome: string; handle: string; bio: string | null };
  produtos: ProdutoVitrine[];
}

export function useVitrine(slug: string) {
  return useApi<VitrinePublica>(['vitrine', slug], `/lojas/publica/${slug}`, undefined, { retry: false });
}

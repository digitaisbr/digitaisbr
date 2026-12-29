import { useCallback, useMemo, useSyncExternalStore } from 'react';

/** O carrinho guarda só o que a pessoa escolheu: preço e nome vêm sempre da API. */
export interface ItemCarrinho {
  produtoId: string;
  quantidade: number;
}

export const MAXIMO_POR_PRODUTO = 20;
const MAXIMO_PRODUTOS = 30;

/** Um carrinho por loja: a comissão da compra é do associado dono dela. */
const chave = (slug: string) => `dbr:carrinho:${slug}`;
const EVENTO = 'dbr:carrinho';

function ler(slug: string): string {
  try {
    return localStorage.getItem(chave(slug)) ?? '[]';
  } catch {
    return '[]';
  }
}

function interpretar(bruto: string): ItemCarrinho[] {
  try {
    const lista = JSON.parse(bruto) as unknown;
    if (!Array.isArray(lista)) return [];
    return (lista as Partial<ItemCarrinho>[]).filter(
      (i): i is ItemCarrinho =>
        typeof i?.produtoId === 'string' &&
        Number.isInteger(i.quantidade) &&
        i.quantidade! >= 1 &&
        i.quantidade! <= MAXIMO_POR_PRODUTO,
    );
  } catch {
    return [];
  }
}

function gravar(slug: string, itens: ItemCarrinho[]) {
  localStorage.setItem(chave(slug), JSON.stringify(itens));
  window.dispatchEvent(new Event(EVENTO));
}

function assinar(avisar: () => void) {
  window.addEventListener(EVENTO, avisar);
  // mudança feita em outra aba
  window.addEventListener('storage', avisar);
  return () => {
    window.removeEventListener(EVENTO, avisar);
    window.removeEventListener('storage', avisar);
  };
}

/** Quantas unidades dá para pedir. Estoque -1 = sem limite. */
export function limiteDe(p: { estoque: number }): number {
  return p.estoque === -1 ? MAXIMO_POR_PRODUTO : Math.min(p.estoque, MAXIMO_POR_PRODUTO);
}

export function useCarrinho(slug: string) {
  const bruto = useSyncExternalStore(assinar, () => ler(slug));
  const itens = useMemo(() => interpretar(bruto), [bruto]);

  /** Quantidade zero tira o produto do carrinho. */
  const definir = useCallback(
    (produtoId: string, quantidade: number) => {
      const atuais = interpretar(ler(slug));
      if (quantidade <= 0) return gravar(slug, atuais.filter((i) => i.produtoId !== produtoId));
      const q = Math.min(Math.trunc(quantidade), MAXIMO_POR_PRODUTO);
      gravar(
        slug,
        atuais.some((i) => i.produtoId === produtoId)
          ? atuais.map((i) => (i.produtoId === produtoId ? { ...i, quantidade: q } : i))
          : [...atuais, { produtoId, quantidade: q }],
      );
    },
    [slug],
  );

  /** Soma uma unidade. Falso quando já está no limite. */
  const adicionar = useCallback(
    (produtoId: string, limite: number): boolean => {
      const atuais = interpretar(ler(slug));
      const atual = atuais.find((i) => i.produtoId === produtoId)?.quantidade ?? 0;
      if (atual >= limite || (atual === 0 && atuais.length >= MAXIMO_PRODUTOS)) return false;
      definir(produtoId, atual + 1);
      return true;
    },
    [slug, definir],
  );

  const esvaziar = useCallback(() => gravar(slug, []), [slug]);

  return { itens, unidades: itens.reduce((s, i) => s + i.quantidade, 0), definir, adicionar, esvaziar };
}

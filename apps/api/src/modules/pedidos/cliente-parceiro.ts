import { createHmac } from 'node:crypto';
import { CABECALHO_ASSINATURA } from '../../common/guards/assinatura-webhook.guard';

/** Quanto esperar o sistema do parceiro antes de desistir da chamada. */
const TEMPO_LIMITE_MS = 10_000;

export const CABECALHO_MOMENTO = 'x-digitaisbr-momento';

/** O pedido pago, como o parceiro recebe. */
export interface PedidoParaParceiro {
  ref: string;
  pagoEm: string;
  produto: { sku: string; nome: string };
  quantidade: number;
  precoUnitario: number;
  desconto: number;
  total: number;
  /** O que o parceiro recebe da venda, depois da comissão e da taxa. */
  valorParceiro: number;
  cliente: { nome: string; email: string | null; cpf: string | null; telefone: string | null };
  entrega: unknown;
  /** Página onde o comprador acompanha o pedido. */
  linkComprador: string;
}

/** O que o parceiro responde sobre um pedido. */
export interface SituacaoNoParceiro {
  situacao: 'RECEBIDO' | 'ENVIADO' | 'ENTREGUE' | 'CANCELADO';
  rastreio?: string | null;
  enviadoEm?: string | null;
  entregueEm?: string | null;
  motivo?: string | null;
}

const SITUACOES = new Set(['RECEBIDO', 'ENVIADO', 'ENTREGUE', 'CANCELADO']);

export class FalhaNoParceiro extends Error {}

/**
 * O lado de ida da integração: a plataforma chama a API de pedidos do parceiro.
 *
 * Contrato único para todos os parceiros (decisão de 15/11), em vez de uma
 * integração por sistema. As chamadas vão assinadas com o mesmo segredo do
 * webhook, para o parceiro ter certeza de que vieram da plataforma:
 *
 * - `POST {pedidosUrl}` com o pedido pago; assinatura = HMAC-SHA256 do corpo.
 * - `GET {pedidosUrl}/{ref}`; assinatura = HMAC-SHA256 de `{momento}.{ref}`,
 *   com o momento (ISO) no cabeçalho, para a consulta não poder ser repetida
 *   por quem a interceptar.
 */
export const ClienteParceiro = {
  async avisar(url: string, segredo: string, pedido: PedidoParaParceiro): Promise<void> {
    const corpo = JSON.stringify(pedido);
    await chamar(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', [CABECALHO_ASSINATURA]: assinar(segredo, corpo) },
      body: corpo,
    });
  },

  async consultar(url: string, segredo: string, ref: string): Promise<SituacaoNoParceiro> {
    const momento = new Date().toISOString();
    const resposta = await chamar(`${url.replace(/\/+$/, '')}/${encodeURIComponent(ref)}`, {
      method: 'GET',
      headers: { [CABECALHO_MOMENTO]: momento, [CABECALHO_ASSINATURA]: assinar(segredo, `${momento}.${ref}`) },
    });
    const dados = (await resposta.json().catch(() => null)) as SituacaoNoParceiro | null;
    if (!dados || !SITUACOES.has(dados.situacao)) {
      throw new FalhaNoParceiro('Resposta fora do contrato: falta "situacao" (RECEBIDO, ENVIADO, ENTREGUE ou CANCELADO).');
    }
    return dados;
  },
};

function assinar(segredo: string, conteudo: string): string {
  return 'sha256=' + createHmac('sha256', segredo).update(conteudo).digest('hex');
}

async function chamar(url: string, init: RequestInit): Promise<Response> {
  let resposta: Response;
  try {
    resposta = await fetch(url, { ...init, signal: AbortSignal.timeout(TEMPO_LIMITE_MS) });
  } catch (e) {
    throw new FalhaNoParceiro(`Sem resposta do sistema do parceiro: ${(e as Error).message}`);
  }
  if (!resposta.ok) {
    const texto = await resposta.text().catch(() => '');
    throw new FalhaNoParceiro(`O sistema do parceiro respondeu ${resposta.status}${texto ? `: ${texto.slice(0, 200)}` : ''}`);
  }
  return resposta;
}

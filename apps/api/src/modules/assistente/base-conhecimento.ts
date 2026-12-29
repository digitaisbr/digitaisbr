import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

/** Quem conversa com o assistente. O técnico é o admin com o modo técnico ligado. */
export type Publico = 'comprador' | 'associado' | 'admin' | 'tecnico';

export interface Entrada {
  /** KB-010, ou KB-ABERTO para a lista de perguntas sem resposta. */
  codigo: string;
  titulo: string;
  secao: string;
  publicos: Set<Publico>;
  /** A entrada inteira, como está no arquivo, do título à fonte. */
  texto: string;
}

/**
 * Quem pode receber cada público de entrada. O técnico vê tudo; o admin vê o
 * que é dele e o do associado e do comprador, porque atende os dois.
 */
const ALCANCE: Record<Publico, Publico[]> = {
  comprador: ['comprador'],
  associado: ['associado'],
  admin: ['admin', 'associado', 'comprador'],
  tecnico: ['tecnico', 'admin', 'associado', 'comprador'],
};

/**
 * Lê a base de conhecimento (docs/chatbot/base-de-conhecimento.md). Cada
 * entrada começa em "### KB-NNN · título" e o campo "Para quem" decide quem
 * pode recebê-la. Entrada sem "Para quem" reconhecível vale só para o técnico:
 * na dúvida, o filtro fecha, nunca abre.
 */
export function lerBase(markdown: string): Entrada[] {
  const entradas: Entrada[] = [];
  let secao = '';
  let atual: { codigo: string; titulo: string; secao: string; linhas: string[] } | null = null;
  let semResposta: string[] | null = null;

  const fechar = () => {
    if (!atual) return;
    const texto = atual.linhas.join('\n').trim();
    entradas.push({ codigo: atual.codigo, titulo: atual.titulo, secao: atual.secao, publicos: publicosDe(texto), texto });
    atual = null;
  };

  for (const linha of markdown.split(/\r?\n/)) {
    const h2 = /^## (.+)$/.exec(linha);
    if (h2) {
      fechar();
      secao = h2[1].trim();
      // a seção "Perguntas ainda sem resposta" é uma lista, não entradas: vira uma só
      semResposta = /sem resposta/i.test(secao) ? [] : null;
      continue;
    }
    const h3 = /^### (KB-\d{3}) · (.+)$/.exec(linha);
    if (h3) {
      fechar();
      atual = { codigo: h3[1], titulo: h3[2].trim(), secao, linhas: [linha] };
      continue;
    }
    if (/^---\s*$/.test(linha)) {
      fechar();
      continue;
    }
    if (atual) atual.linhas.push(linha);
    else if (semResposta) semResposta.push(linha);
  }
  fechar();

  const lista = (semResposta as string[] | null)?.join('\n').trim();
  if (lista) {
    entradas.push({
      codigo: 'KB-ABERTO',
      titulo: 'Perguntas ainda sem resposta',
      secao: 'Perguntas ainda sem resposta',
      publicos: new Set(['comprador', 'associado', 'admin', 'tecnico']),
      texto: `### KB-ABERTO · Perguntas ainda sem resposta\n${lista}`,
    });
  }
  return entradas;
}

function publicosDe(texto: string): Set<Publico> {
  const campo = /\*\*Para quem:\*\*\s*([^\n]*)/.exec(texto)?.[1]?.toLowerCase() ?? '';
  // só o trecho antes do primeiro ponto: depois vêm observações ("Nunca dizer…")
  const lista = campo.split('.')[0];
  const publicos = new Set<Publico>();
  if (/\btodos\b/.test(lista)) return new Set(['comprador', 'associado', 'admin', 'tecnico']);
  if (/comprador|público em geral/.test(lista)) publicos.add('comprador');
  if (/associado|público em geral/.test(lista)) publicos.add('associado');
  if (/\badmin/.test(lista)) publicos.add('admin');
  if (/técnico|tecnico/.test(lista)) publicos.add('tecnico');
  if (publicos.size === 0) publicos.add('tecnico');
  return publicos;
}

/** As entradas que esse público pode receber. Acontece aqui, nunca no prompt. */
export function entradasPara(base: Entrada[], publico: Publico): Entrada[] {
  const alcance = ALCANCE[publico];
  return base.filter((e) => alcance.some((p) => e.publicos.has(p)));
}

/**
 * Onde está o arquivo: ASSISTENTE_BASE, a cópia que vai na imagem de produção
 * (conhecimento/) ou o docs/ do repositório, no desenvolvimento.
 */
export function carregarBase(caminho?: string): Entrada[] {
  const candidatos = [
    caminho,
    join(process.cwd(), 'conhecimento', 'base-de-conhecimento.md'),
    resolve(process.cwd(), '..', '..', 'docs', 'chatbot', 'base-de-conhecimento.md'),
  ].filter((c): c is string => Boolean(c));
  const achado = candidatos.find((c) => existsSync(c));
  if (!achado) throw new Error(`Base de conhecimento não encontrada em: ${candidatos.join(', ')}`);
  return lerBase(readFileSync(achado, 'utf8'));
}

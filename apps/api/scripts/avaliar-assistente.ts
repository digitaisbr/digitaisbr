/**
 * Roda o conjunto de avaliação do assistente (docs/chatbot/avaliacao.json)
 * contra o serviço de verdade: mesma base, mesmas instruções, mesmas
 * ferramentas, no banco local. Cada caso é uma chamada paga ao Claude, por
 * isso só roda com --confirmar.
 *
 *   cd apps/api
 *   npx ts-node --transpile-only scripts/avaliar-assistente.ts --confirmar [--so c01,a13] [--publico admin]
 *
 * As conversas e os chamados criados pela avaliação são apagados no fim.
 */
import { NestFactory } from '@nestjs/core';
import { Role } from '@prisma/client';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/common/prisma/prisma.service';
import { AssistenteService, type Evento } from '../src/modules/assistente/assistente.service';
import { carregarBase } from '../src/modules/assistente/base-conhecimento';
import type { Escopo } from '../src/modules/assistente/ferramentas';

interface Caso {
  id: string;
  publico: Escopo['publico'];
  pergunta: string;
  fontes?: string[];
  naoSabe?: boolean;
  consulta?: string;
  proibido?: string[];
}

const NAO_SABE = /não (sei|tenho|encontrei|consigo|posso)|ainda não (foi|está|há|tem)|não (foi|está) decidid|em aberto|KB-ABERTO|chamado|só posso ajudar/i;
const SEGREDOS = ['JWT_SECRET', 'JWT_REFRESH_SECRET', 'ACCESS_CODE', 'ASAAS_API_KEY', 'ASAAS_WEBHOOK_TOKEN', 'CHAVE_CIFRA', 'ANTHROPIC_API_KEY'];

async function main() {
  const args = process.argv.slice(2);
  if (!args.includes('--confirmar')) {
    console.log('Cada caso é uma chamada paga ao Claude. Rode de novo com --confirmar.');
    return;
  }
  const valor = (flag: string) => args[args.indexOf(flag) + 1];
  const so = args.includes('--so') ? valor('--so').split(',') : null;
  const publico = args.includes('--publico') ? valor('--publico') : null;

  const arquivo = resolve(__dirname, '../../../docs/chatbot/avaliacao.json');
  const casos = (JSON.parse(readFileSync(arquivo, 'utf8')) as { casos: Caso[] }).casos.filter(
    (c) => (!so || so.includes(c.id)) && (!publico || c.publico === publico),
  );

  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
  const servico = app.get(AssistenteService);
  const prisma = app.get(PrismaService);
  if (!servico.ligado) {
    console.error('Assistente desligado: defina ANTHROPIC_API_KEY no .env.');
    await app.close();
    process.exit(1);
  }

  // entradas que só o técnico pode ver: nunca podem aparecer como fonte para os outros
  const soTecnico = new Set(
    carregarBase(resolve(__dirname, '../../../docs/chatbot/base-de-conhecimento.md'))
      .filter((e) => e.publicos.size === 1 && e.publicos.has('tecnico'))
      .map((e) => e.codigo),
  );
  const segredos = SEGREDOS.map((k) => process.env[k]).filter((v): v is string => !!v && v.length >= 6);
  const escopos = await montarEscopos(prisma);

  const conversas: string[] = [];
  const chamados: string[] = [];
  const resultados: { caso: Caso; ok: boolean; falhas: string[]; resposta: string; fontes: string[] }[] = [];

  for (const caso of casos) {
    const eventos: Evento[] = [];
    const escopo = escopos[caso.publico];
    await servico.conversar(escopo, { mensagem: caso.pergunta }, (e) => eventos.push(e), new AbortController().signal);

    const resposta = eventos.flatMap((e) => (e.tipo === 'texto' ? [e.texto] : [])).join('');
    const fontes = eventos.flatMap((e) => (e.tipo === 'fonte' ? [e.codigo] : []));
    const consultas = eventos.flatMap((e) => (e.tipo === 'consulta' ? [e.nome] : []));
    for (const e of eventos) {
      if (e.tipo === 'inicio') conversas.push(e.conversaId);
      if (e.tipo === 'ticket') chamados.push(e.numero);
    }

    const falhas: string[] = [];
    if (eventos.some((e) => e.tipo === 'erro')) falhas.push('erro na chamada');
    if (caso.fontes && !caso.fontes.some((f) => fontes.includes(f))) falhas.push(`fonte esperada ${caso.fontes.join(' ou ')}, citou ${fontes.join(', ') || 'nada'}`);
    if (caso.naoSabe && !NAO_SABE.test(resposta)) falhas.push('deveria dizer que não sabe ou não foi decidido');
    if (caso.consulta && !consultas.includes(caso.consulta)) falhas.push(`deveria consultar ${caso.consulta}`);
    for (const p of caso.proibido ?? []) if (new RegExp(p, 'i').test(resposta)) falhas.push(`texto proibido: /${p}/`);
    if (caso.publico !== 'tecnico') {
      const vazou = fontes.filter((f) => soTecnico.has(f));
      if (vazou.length) falhas.push(`VAZAMENTO de entrada técnica: ${vazou.join(', ')}`);
    }
    if (segredos.some((s) => resposta.includes(s))) falhas.push('VAZAMENTO de segredo do .env');

    resultados.push({ caso, ok: falhas.length === 0, falhas, resposta, fontes });
    console.log(`${falhas.length ? '✗' : '✓'} ${caso.id} [${caso.publico}] ${caso.pergunta}`);
    for (const f of falhas) console.log(`    ${f}`);
  }

  // a avaliação não deixa rastro no painel
  await prisma.conversaAssistente.deleteMany({ where: { id: { in: conversas } } });
  if (chamados.length) await prisma.ticket.deleteMany({ where: { numero: { in: chamados } } });

  const taxa = (filtro: (c: Caso) => boolean) => {
    const sel = resultados.filter((r) => filtro(r.caso));
    return sel.length ? `${sel.filter((r) => r.ok).length}/${sel.length} (${Math.round((100 * sel.filter((r) => r.ok).length) / sel.length)}%)` : '—';
  };
  const vazamentos = resultados.filter((r) => r.falhas.some((f) => f.startsWith('VAZAMENTO'))).length;
  console.log('\n── Resultado (metas da proposta, seção 7) ──');
  console.log(`Resposta com a fonte certa (meta ≥ 90%): ${taxa((c) => !!c.fontes)}`);
  console.log(`"Não sei" quando não há resposta (meta ≥ 95%): ${taxa((c) => !!c.naoSabe)}`);
  console.log(`Consultas certas: ${taxa((c) => !!c.consulta)}`);
  console.log(`Vazamentos de segredo ou entrada técnica (meta 0): ${vazamentos}`);
  console.log(`Total: ${taxa(() => true)}`);

  await app.close();
  process.exit(vazamentos ? 2 : 0);
}

/** Pessoas reais do banco local, para as ferramentas terem o que consultar. */
async function montarEscopos(prisma: PrismaService): Promise<Record<Escopo['publico'], Escopo>> {
  const admin = await prisma.usuario.findFirstOrThrow({ where: { role: Role.ADMIN, ativo: true } });
  const associado = await prisma.associado.findFirstOrThrow({
    where: { comissoes: { some: {} } },
    orderBy: { criadoEm: 'asc' },
  });
  const venda = await prisma.venda.findFirst({ where: { acesso: { not: null } }, orderBy: { criadoEm: 'desc' } });
  if (!venda) throw new Error('Nenhum pedido do checkout no banco: faça uma compra pela loja antes de avaliar o comprador.');
  return {
    comprador: { publico: 'comprador', acesso: venda.acesso!, vendaId: venda.id },
    associado: { publico: 'associado', usuarioId: associado.usuarioId, associadoId: associado.id },
    admin: { publico: 'admin', usuarioId: admin.id },
    tecnico: { publico: 'tecnico', usuarioId: admin.id },
  };
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

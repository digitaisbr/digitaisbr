import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AdotarSugestaoDto, AtualizarNichoDto, CriarNichoDto, EncaixarSugestaoDto } from './dto/nicho.dto';

/** O que chega de um formulário: o item escolhido na lista, ou o texto de "Outro". */
export interface EntradaNicho {
  nichoId?: string | null;
  nicho?: string | null;
}

/** O que é gravado no associado. */
export interface NichoResolvido {
  nichoId: string | null;
  nicho: string | null;
}

@Injectable()
export class NichosService {
  constructor(private readonly prisma: PrismaService) {}

  // ---------------------------------------------------------------- lista

  async listar() {
    const categorias = await this.prisma.nicho.findMany({
      where: { paiId: null },
      orderBy: [{ ordem: 'asc' }, { nome: 'asc' }],
      include: {
        _count: { select: { associados: true } },
        subcategorias: {
          orderBy: [{ ordem: 'asc' }, { nome: 'asc' }],
          include: { _count: { select: { associados: true } } },
        },
      },
    });

    return categorias.map(({ _count, subcategorias, ...c }) => {
      const subs = subcategorias.map(({ _count: n, ...s }) => ({ ...s, totalAssociados: n.associados }));
      return {
        ...c,
        // quem escolheu só a categoria, sem subcategoria
        totalAssociados: _count.associados,
        // o que o filtro da categoria encontra: ela e todas as subcategorias
        totalComSubcategorias: _count.associados + subs.reduce((t, s) => t + s.totalAssociados, 0),
        subcategorias: subs,
      };
    });
  }

  async criar(dto: CriarNichoDto) {
    const nome = dto.nome.trim();
    await this.validarPai(dto.paiId);
    await this.recusarRepetido(nome, dto.paiId ?? null);
    return this.prisma.nicho.create({
      data: { nome, paiId: dto.paiId ?? null, ordem: dto.ordem ?? (await this.proximaOrdem(dto.paiId ?? null)) },
    });
  }

  async atualizar(id: string, dto: AtualizarNichoDto) {
    const atual = await this.prisma.nicho.findUniqueOrThrow({ where: { id } });
    const nome = dto.nome?.trim();
    if (nome && nome.toLowerCase() !== atual.nome.toLowerCase()) {
      await this.recusarRepetido(nome, atual.paiId, id);
    }

    return this.prisma.$transaction(async (tx) => {
      const nicho = await tx.nicho.update({
        where: { id },
        data: { ...(nome ? { nome } : {}), ...(dto.ordem !== undefined ? { ordem: dto.ordem } : {}) },
      });
      // o rótulo guardado no associado é o que telas, busca e relatórios leem
      if (nome && nome !== atual.nome) {
        await tx.associado.updateMany({ where: { nichoId: id }, data: { nicho: nome } });
      }
      return nicho;
    });
  }

  async remover(id: string) {
    const [subcategorias, associados] = await Promise.all([
      this.prisma.nicho.count({ where: { paiId: id } }),
      this.prisma.associado.count({ where: { nichoId: id } }),
    ]);
    if (subcategorias > 0) {
      throw new ConflictException(`A categoria tem ${subcategorias} subcategoria(s). Remova-as ou mova-as antes.`);
    }
    if (associados > 0) {
      throw new ConflictException(
        `${associados} associado(s) usam este nicho. Mude o nicho deles antes de remover.`,
      );
    }
    await this.prisma.nicho.delete({ where: { id } });
    return { id, removido: true };
  }

  // ---------------------------------------------------------------- sugestões

  /** Textos de "Outro" ainda sem item da lista, do mais usado ao menos usado. */
  async sugestoes() {
    const grupos = await this.prisma.associado.groupBy({
      by: ['nicho'],
      where: { nichoId: null, nicho: { not: null } },
      _count: true,
    });

    // "fitness" e "Fitness " são a mesma sugestão: agrupa sem diferenciar
    // maiúsculas e espaços, e mostra a grafia mais usada
    const porChave = new Map<string, { texto: string; total: number; maior: number }>();
    for (const g of grupos) {
      const texto = g.nicho!.trim();
      if (!texto) continue;
      const chave = texto.toLowerCase();
      const atual = porChave.get(chave);
      if (!atual) {
        porChave.set(chave, { texto, total: g._count, maior: g._count });
      } else {
        atual.total += g._count;
        if (g._count > atual.maior) Object.assign(atual, { texto, maior: g._count });
      }
    }

    return [...porChave.values()]
      .map(({ texto, total }) => ({ texto, total }))
      .sort((a, b) => b.total - a.total || a.texto.localeCompare(b.texto, 'pt-BR'));
  }

  async encaixar(dto: EncaixarSugestaoDto) {
    const nicho = await this.prisma.nicho.findUnique({ where: { id: dto.nichoId } });
    if (!nicho) throw new BadRequestException('Nicho informado não existe.');
    return this.classificar(this.prisma, dto.texto, nicho);
  }

  async adotar(dto: AdotarSugestaoDto) {
    const nome = dto.texto.trim();
    await this.validarPai(dto.paiId);
    await this.recusarRepetido(nome, dto.paiId ?? null);

    return this.prisma.$transaction(async (tx) => {
      const nicho = await tx.nicho.create({
        data: { nome, paiId: dto.paiId ?? null, ordem: await this.proximaOrdem(dto.paiId ?? null, tx) },
      });
      const r = await this.classificar(tx, dto.texto, nicho);
      return { nicho, ...r };
    });
  }

  // ---------------------------------------------------------------- uso pelos cadastros

  /**
   * Converte o que veio do formulário no que é gravado no associado.
   *
   * Com `nichoId`, vale o item da lista. Só com texto ("Outro" ou cadastro
   * antigo), procura um item de mesmo nome antes de aceitar como sugestão:
   * quem digita "fitness" cai em Fitness em vez de criar mais uma variante.
   * Devolve `undefined` quando o formulário não mexeu no nicho.
   */
  async resolver(entrada: EntradaNicho): Promise<NichoResolvido | undefined> {
    if (entrada.nichoId === undefined && entrada.nicho === undefined) return undefined;

    if (entrada.nichoId) {
      const nicho = await this.prisma.nicho.findUnique({ where: { id: entrada.nichoId } });
      if (!nicho) throw new BadRequestException('Nicho informado não existe.');
      return { nichoId: nicho.id, nicho: nicho.nome };
    }

    const texto = entrada.nicho?.trim();
    if (!texto) return { nichoId: null, nicho: null };

    // subcategoria primeiro: é a classificação mais precisa
    const igual = await this.prisma.nicho.findFirst({
      where: { nome: { equals: texto, mode: 'insensitive' } },
      orderBy: { paiId: { sort: 'desc', nulls: 'last' } },
    });
    return igual ? { nichoId: igual.id, nicho: igual.nome } : { nichoId: null, nicho: texto };
  }

  /** Filtro da lista de associados: categoria inclui as subcategorias. */
  static filtro(valor: string): Prisma.AssociadoWhereInput {
    if (valor === 'outro') return { nichoId: null, nicho: { not: null } };
    if (/^[0-9a-f-]{36}$/i.test(valor)) {
      return { OR: [{ nichoId: valor }, { nichoRef: { paiId: valor } }] };
    }
    // texto livre, como era antes da lista
    return { nicho: { equals: valor, mode: 'insensitive' } };
  }

  // ---------------------------------------------------------------- apoio

  private async classificar(
    db: Prisma.TransactionClient,
    texto: string,
    nicho: { id: string; nome: string },
  ) {
    const { count } = await db.associado.updateMany({
      where: { nichoId: null, nicho: { equals: texto.trim(), mode: 'insensitive' } },
      data: { nichoId: nicho.id, nicho: nicho.nome },
    });
    return { classificados: count };
  }

  /** A lista tem dois níveis: subcategoria só existe dentro de categoria. */
  private async validarPai(paiId?: string) {
    if (!paiId) return;
    const pai = await this.prisma.nicho.findUnique({ where: { id: paiId } });
    if (!pai) throw new BadRequestException('Categoria informada não existe.');
    if (pai.paiId) throw new BadRequestException('Subcategoria não pode ter subcategorias.');
  }

  private async recusarRepetido(nome: string, paiId: string | null, exceto?: string) {
    const existe = await this.prisma.nicho.findFirst({
      where: { paiId, nome: { equals: nome, mode: 'insensitive' }, ...(exceto ? { NOT: { id: exceto } } : {}) },
    });
    if (existe) {
      throw new ConflictException(
        paiId ? `Já existe a subcategoria "${existe.nome}" nesta categoria.` : `Já existe a categoria "${existe.nome}".`,
      );
    }
  }

  private async proximaOrdem(paiId: string | null, db: Prisma.TransactionClient = this.prisma) {
    const ultimo = await db.nicho.aggregate({ where: { paiId }, _max: { ordem: true } });
    return (ultimo._max.ordem ?? 0) + 1;
  }
}

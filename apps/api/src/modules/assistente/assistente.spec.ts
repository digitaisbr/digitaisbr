import { resolve } from 'node:path';
import { carregarBase, entradasPara, lerBase } from './base-conhecimento';
import { ErroDeFerramenta, Ferramentas, ferramentasPara, type Escopo } from './ferramentas';
import { mascarar } from './mascarar';

const base = carregarBase(resolve(__dirname, '../../../../../docs/chatbot/base-de-conhecimento.md'));
const codigos = (publico: Parameters<typeof entradasPara>[1]) => entradasPara(base, publico).map((e) => e.codigo);

describe('base de conhecimento', () => {
  it('lê todas as entradas e a lista de perguntas sem resposta', () => {
    expect(base.filter((e) => /^KB-\d{3}$/.test(e.codigo))).toHaveLength(67);
    expect(base.find((e) => e.codigo === 'KB-ABERTO')?.texto).toMatch(/45 dias/);
  });

  it('nunca entrega entrada técnica ao comprador nem ao associado', () => {
    const tecnicas = base.filter((e) => e.publicos.has('tecnico') && e.publicos.size === 1).map((e) => e.codigo);
    expect(tecnicas.length).toBeGreaterThan(15);
    for (const publico of ['comprador', 'associado', 'admin'] as const) {
      expect(codigos(publico).filter((c) => tecnicas.includes(c))).toEqual([]);
    }
    expect(codigos('tecnico')).toEqual(expect.arrayContaining(tecnicas));
  });

  it('separa o que é do comprador e o que é do associado', () => {
    expect(codigos('comprador')).toEqual(expect.arrayContaining(['KB-001', 'KB-004', 'KB-006']));
    expect(codigos('comprador')).not.toContain('KB-010');
    expect(codigos('associado')).toEqual(expect.arrayContaining(['KB-010', 'KB-011', 'KB-014']));
    expect(codigos('associado')).not.toContain('KB-024');
    expect(codigos('admin')).toEqual(expect.arrayContaining(['KB-001', 'KB-010', 'KB-024', 'KB-066']));
  });

  it('entrada sem "Para quem" reconhecível fica só com o técnico', () => {
    const [e] = lerBase('## 1. Teste\n\n### KB-900 · Sem público\n- **Causa:** nenhuma\n');
    expect([...e.publicos]).toEqual(['tecnico']);
  });

  it('a observação depois do ponto não abre o público', () => {
    const [e] = lerBase('### KB-901 · X\n- **Para quem:** técnico. A explicação também serve ao admin.\n');
    expect([...e.publicos]).toEqual(['tecnico']);
  });

  it('não contém segredos', () => {
    const tudo = base.map((e) => e.texto).join('\n');
    expect(tudo).not.toMatch(/\$aact_|access_token\s*[:=]\s*\S{10,}|Admin@\d|Assoc@\d/);
  });
});

describe('ferramentas', () => {
  const prisma = {} as never;
  const pedidos = { acompanhar: jest.fn() } as never;
  const comissoes = {} as never;
  const ferramentas = new Ferramentas(prisma, pedidos, comissoes);
  const abrir = jest.fn();

  it('cada público só recebe as próprias ferramentas', () => {
    const nomes = (p: Parameters<typeof ferramentasPara>[0]) => ferramentasPara(p).map((f) => f.name);
    expect(nomes('comprador')).toEqual(['consultar_pedido', 'abrir_ticket']);
    expect(nomes('associado')).toEqual(['minhas_comissoes', 'meu_cadastro', 'abrir_ticket']);
    expect(nomes('admin')).toContain('pedido_admin');
    expect(nomes('associado')).not.toContain('pedido_admin');
  });

  it('recusa ferramenta de outro público, mesmo que o modelo peça', async () => {
    const comprador: Escopo = { publico: 'comprador', acesso: 'x', vendaId: 'v' };
    const associado: Escopo = { publico: 'associado', usuarioId: 'u', associadoId: 'a' };
    await expect(ferramentas.executar('pedido_admin', { ref: 'CHK-10070' }, comprador, abrir)).rejects.toThrow(ErroDeFerramenta);
    await expect(ferramentas.executar('minhas_comissoes', {}, comprador, abrir)).rejects.toThrow(ErroDeFerramenta);
    await expect(ferramentas.executar('consultar_pedido', {}, associado, abrir)).rejects.toThrow(ErroDeFerramenta);
  });

  it('o comprador consulta o pedido da sessão, não o que a conversa pedir', async () => {
    const acompanhar = jest.fn().mockResolvedValue({
      ref: 'CHK-1', status: 'PAGA', produto: { nome: 'P' }, loja: null, quantidade: 1, total: 10, pix: null,
      clienteNome: 'Fulana', clienteEmail: 'f@x.com', entrega: { logradouro: 'Rua' }, reclamacoes: [],
    });
    const f = new Ferramentas(prisma, { acompanhar } as never, comissoes);
    const r = await f.executar('consultar_pedido', { acesso: 'outro' }, { publico: 'comprador', acesso: 'meu', vendaId: 'v' }, abrir);
    expect(acompanhar).toHaveBeenCalledWith('meu');
    // nome, e-mail e endereço não vão para o modelo
    expect(JSON.stringify(r)).not.toMatch(/Fulana|f@x\.com|Rua/);
  });

  it('todas as ferramentas têm esquema estrito', () => {
    for (const p of ['comprador', 'associado', 'admin', 'tecnico'] as const) {
      for (const f of ferramentasPara(p)) {
        expect(f.strict).toBe(true);
        expect(f.input_schema.additionalProperties).toBe(false);
      }
    }
  });
});

describe('mascarar', () => {
  it('tira CPF, CNPJ, e-mail, telefone e CEP', () => {
    const t = mascarar('CPF 123.456.789-09, CNPJ 12.345.678/0001-90, ana@x.com.br, (11) 98765-4321, CEP 01310-100');
    expect(t).toBe('CPF [CPF], CNPJ [CNPJ], [e-mail], [telefone], CEP [CEP]');
  });

  it('não mexe no código do pedido nem em valores', () => {
    expect(mascarar('O pedido CHK-10071 de R$ 19,98')).toBe('O pedido CHK-10071 de R$ 19,98');
  });
});

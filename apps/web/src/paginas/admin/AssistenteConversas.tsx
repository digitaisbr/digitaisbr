import { useState } from 'react';
import { Alert, Drawer, Space, Tag, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { DislikeFilled, LikeFilled } from '@ant-design/icons';
import { useApi } from '@/api/hooks';
import { dataHora } from '@/api/formato';
import { Cartoes } from '@/componentes/Cartoes';
import { Pagina } from '@/componentes/Pagina';
import { TabelaRecurso } from '@/componentes/TabelaRecurso';
import type { Paginado } from '@/api/tipos';

interface Turno {
  papel: 'usuario' | 'assistente';
  texto: string;
  fontes?: string[];
  consultas?: string[];
  avaliacao?: 1 | -1;
  erro?: boolean;
}

interface Conversa {
  id: string;
  publico: string;
  mensagens: Turno[];
  ticketId: string | null;
  perguntas: number;
  positivas: number;
  negativas: number;
  semFonte: number;
  erros: number;
  tokensEntrada: number;
  tokensCache: number;
  tokensSaida: number;
  criadoEm: string;
}

type Resposta = Paginado<Conversa> & {
  uso: { tokensEntrada: number; tokensCache: number; tokensSaida: number };
  ligado: boolean;
  modelo: string;
};

const PUBLICOS: Record<string, { rotulo: string; cor: string }> = {
  comprador: { rotulo: 'Comprador', cor: 'blue' },
  associado: { rotulo: 'Associado', cor: 'green' },
  admin: { rotulo: 'Admin', cor: 'purple' },
  tecnico: { rotulo: 'Técnico', cor: 'gold' },
};

const milhares = (n: number) => n.toLocaleString('pt-BR');

/**
 * Revisão do assistente (proposta, seções 7 e 8): as respostas com 👎, as
 * sem fonte e as que viraram chamado são as candidatas a entrada nova ou
 * corrigida na base de conhecimento. Os textos já vêm mascarados.
 */
export function AssistenteConversas() {
  const [aberta, setAberta] = useState<Conversa | null>(null);
  const resumo = useApi<Resposta>(['assistente', 'conversas', 'resumo'], '/assistente/conversas', { limit: 1 });
  const r = resumo.data;

  const colunas: ColumnsType<Conversa> = [
    { title: 'Início', dataIndex: 'criadoEm', render: (v: string) => dataHora(v) },
    {
      title: 'Público',
      dataIndex: 'publico',
      render: (v: string) => <Tag color={PUBLICOS[v]?.cor}>{PUBLICOS[v]?.rotulo ?? v}</Tag>,
    },
    {
      title: 'Primeira pergunta',
      render: (_, c) => (
        <Typography.Text ellipsis style={{ maxWidth: 360 }}>
          {c.mensagens.find((t) => t.papel === 'usuario')?.texto ?? '—'}
        </Typography.Text>
      ),
    },
    { title: 'Perguntas', dataIndex: 'perguntas', align: 'center' },
    {
      title: 'Avaliação',
      align: 'center',
      render: (_, c) => (
        <Space size={10}>
          <span style={{ color: '#389e0d' }}><LikeFilled /> {c.positivas}</span>
          <span style={{ color: c.negativas ? '#cf1322' : undefined }}><DislikeFilled /> {c.negativas}</span>
        </Space>
      ),
    },
    {
      title: 'Atenção',
      render: (_, c) => (
        <Space size={4} wrap>
          {c.semFonte > 0 && <Tag color="orange">{c.semFonte} sem fonte</Tag>}
          {c.erros > 0 && <Tag color="red">{c.erros} com erro</Tag>}
          {c.ticketId && <Tag color="blue">chamado</Tag>}
        </Space>
      ),
    },
  ];

  return (
    <Pagina
      titulo="Assistente"
      descricao="Conversas com o assistente de IA, para revisar respostas e melhorar a base de conhecimento"
    >
      {r && !r.ligado && (
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 16 }}
          message="O assistente está desligado neste ambiente"
          description="Ele liga quando ANTHROPIC_API_KEY é definida no .env da API. As conversas antigas continuam aqui."
        />
      )}
      <Cartoes
        carregando={resumo.isLoading}
        metricas={[
          { titulo: 'Conversas', valor: r?.meta.total ?? 0, detalhe: r?.ligado ? `modelo ${r.modelo}` : 'desligado' },
          { titulo: 'Tokens de entrada', valor: milhares(r?.uso.tokensEntrada ?? 0), detalhe: 'inclui a gravação do cache' },
          { titulo: 'Tokens do cache', valor: milhares(r?.uso.tokensCache ?? 0), detalhe: 'lidos do cache, bem mais baratos' },
          { titulo: 'Tokens de saída', valor: milhares(r?.uso.tokensSaida ?? 0) },
        ]}
      />

      <TabelaRecurso<Conversa>
        titulo="Conversas"
        chave={['assistente', 'conversas']}
        url="/assistente/conversas"
        colunas={colunas}
        filtros={[
          {
            campo: 'publico',
            rotulo: 'Público',
            opcoes: Object.entries(PUBLICOS).map(([valor, p]) => ({ valor, rotulo: p.rotulo })),
          },
          { campo: 'negativas', rotulo: 'Avaliação', opcoes: [{ valor: 'true', rotulo: 'Com 👎' }] },
          { campo: 'comTicket', rotulo: 'Chamado', opcoes: [{ valor: 'true', rotulo: 'Viraram chamado' }] },
        ]}
        aoClicarLinha={setAberta}
      />

      <Drawer open={!!aberta} onClose={() => setAberta(null)} width={560} title="Conversa (dados pessoais mascarados)">
        {aberta?.mensagens.map((t, i) => (
          <div key={i} style={{ marginBottom: 14 }}>
            <Typography.Text strong>{t.papel === 'usuario' ? 'Pessoa' : 'Assistente'}</Typography.Text>
            {t.avaliacao === 1 && <LikeFilled style={{ color: '#389e0d', marginLeft: 8 }} />}
            {t.avaliacao === -1 && <DislikeFilled style={{ color: '#cf1322', marginLeft: 8 }} />}
            <div style={{ whiteSpace: 'pre-wrap', marginTop: 2 }}>
              {t.erro && !t.texto ? <Typography.Text type="danger">(sem resposta: o assistente falhou)</Typography.Text> : t.texto}
            </div>
            {t.papel === 'assistente' && (
              <Space size={4} wrap style={{ marginTop: 4 }}>
                {(t.fontes ?? []).map((f) => <Tag key={f}>{f}</Tag>)}
                {!t.fontes?.length && !t.erro && <Tag color="orange">sem fonte</Tag>}
                {(t.consultas ?? []).map((c, j) => <Tag key={j} color="geekblue">{c}</Tag>)}
              </Space>
            )}
          </div>
        ))}
      </Drawer>
    </Pagina>
  );
}

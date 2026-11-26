import { useState } from 'react';
import { Link } from 'react-router-dom';
import { App, Button, Space, Tag, Typography } from 'antd';
import { DownloadOutlined, UndoOutlined } from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import { api, mensagemDeErro } from '@/api/cliente';
import { useAcao, useApi } from '@/api/hooks';
import { corDeStatus, data, moeda, percentual, rotulo } from '@/api/formato';
import { Cartoes } from '@/componentes/Cartoes';
import { Pagina } from '@/componentes/Pagina';
import { TabelaRecurso } from '@/componentes/TabelaRecurso';
import type { FiltrosBase, StatusVenda, Venda } from '@/api/tipos';
import { marca } from '@/marca';

interface Estatisticas {
  totalVendas: number;
  vendasAprovadas: number;
  receitaTotal: number;
  ticketMedio: number;
  comissoesGeradas: number;
  taxaConversao: number;
  taxaCancelamento: number;
}

export function Vendas() {
  const [recorte, setRecorte] = useState<FiltrosBase>({});
  const { message, modal } = App.useApp();
  const stats = useApi<Estatisticas>(['vendas', 'estatisticas'], '/vendas/estatisticas');

  const alterar = useAcao<{ id: string; status: StatusVenda; motivo?: string }, unknown>(
    'patch',
    (e) => `/vendas/${e.id}/status`,
    [['vendas'], ['comissoes'], ['dashboard']],
  );

  /**
   * Marcar como paga gera a comissão do associado e não tem desfazer — só o
   * reembolso, que é outro caminho. Merece a mesma confirmação do reembolso.
   */
  function confirmarPagamento(v: Venda) {
    modal.confirm({
      title: `Confirmar o pagamento da venda ${v.ref}?`,
      content: `A comissão de ${v.associado.nome} passa a contar a partir daqui. Para desfazer, só reembolsando.`,
      okText: 'Confirmar pagamento',
      cancelText: 'Cancelar',
      onOk: async () => {
        try {
          await alterar.mutateAsync({ id: v.id, status: 'PAGA' });
          message.success(`Venda ${v.ref} marcada como paga.`);
        } catch (e) {
          message.error(mensagemDeErro(e));
        }
      },
    });
  }

  function reembolsar(v: Venda) {
    modal.confirm({
      title: `Registrar o reembolso da venda ${v.ref}?`,
      content:
        'O dinheiro é devolvido ao cliente pelo parceiro, fora da plataforma. Aqui apenas fica ' +
        'registrado: a venda passa a Reembolsada e a comissão do associado é cancelada. ' +
        'Não pode ser desfeito.',
      okText: 'Registrar reembolso',
      okButtonProps: { danger: true },
      cancelText: 'Cancelar',
      onOk: async () => {
        try {
          await alterar.mutateAsync({ id: v.id, status: 'REEMBOLSADA', motivo: 'Solicitado pelo cliente' });
          message.success(`Venda ${v.ref} reembolsada.`);
        } catch (e) {
          message.error(mensagemDeErro(e));
        }
      },
    });
  }

  async function exportar() {
    try {
      // sem os filtros, exportar depois de filtrar devolvia a base inteira
      const { data: csv } = await api.get<string>('/vendas/exportar', {
        responseType: 'text',
        params: recorte,
      });
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = 'vendas.csv';
      a.click();
      URL.revokeObjectURL(url);
      message.success('CSV exportado.');
    } catch (e) {
      message.error(mensagemDeErro(e));
    }
  }

  const colunas: ColumnsType<Venda> = [
    {
      title: 'Ref',
      dataIndex: 'ref',
      sorter: true,
      render: (v: string) => <Typography.Text code>{v}</Typography.Text>,
    },
    {
      title: 'Produto',
      dataIndex: ['produto', 'nome'],
      render: (v: string, r) => (
        <div>
          <Typography.Text style={{ display: 'block' }}>{v}</Typography.Text>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {r.produto.categoria.nome}
          </Typography.Text>
        </div>
      ),
    },
    { title: 'Associado', dataIndex: ['associado', 'nome'] },
    { title: 'Cliente', dataIndex: 'clienteNome' },
    { title: 'Qtd', dataIndex: 'quantidade', align: 'center' },
    { title: 'Total', dataIndex: 'total', sorter: true, align: 'right', render: (v: number) => moeda(v) },
    {
      title: 'Comissão',
      dataIndex: 'comissao',
      align: 'right',
      render: (c: Venda['comissao']) =>
        c ? (
          <div>
            <Typography.Text style={{ display: 'block' }}>{moeda(c.valor)}</Typography.Text>
            <Typography.Text type="secondary" style={{ fontSize: 11 }}>
              {percentual(c.percentual, 0)}
            </Typography.Text>
          </div>
        ) : (
          '—'
        ),
    },
    { title: 'Data', dataIndex: 'dataVenda', sorter: true, render: (v: string) => data(v) },
    {
      title: 'Status',
      dataIndex: 'status',
      render: (v: string) => <Tag color={corDeStatus(v)}>{rotulo(v)}</Tag>,
    },
    {
      title: 'Ações',
      key: 'acoes',
      fixed: 'right',
      render: (_, v) =>
        // o checkout mexe em dinheiro recebido pela associação: envio, entrega
        // e reembolso passam pela tela de Pedidos, que estorna de verdade
        v.modelo === 'CHECKOUT' ? (
          <Link to={`/pedidos?search=${v.ref}`}>Ver em Pedidos</Link>
        ) : (
          <Space>
            {v.status === 'AGUARDANDO_PGTO' && (
              <Button
                size="small"
                type="link"
                onClick={() => confirmarPagamento(v)}
              >
                Marcar paga
              </Button>
            )}
            {v.status === 'PAGA' && (
              <Button size="small" type="link" danger icon={<UndoOutlined />} onClick={() => reembolsar(v)}>
                Registrar reembolso
              </Button>
            )}
          </Space>
        ),
    },
  ];

  const s = stats.data;

  return (
    <Pagina
      titulo="Vendas"
      descricao="Transações registradas na plataforma"
      acoes={
        <Button icon={<DownloadOutlined />} onClick={exportar}>
          Exportar CSV
        </Button>
      }
    >
      <Cartoes
        carregando={stats.isLoading}
        colunas={6}
        metricas={[
          { titulo: 'Receita total', valor: moeda(s?.receitaTotal), cor: marca.mintLeaf },
          { titulo: 'Comissões geradas', valor: moeda(s?.comissoesGeradas) },
          { titulo: 'Ticket médio', valor: moeda(s?.ticketMedio) },
          { titulo: 'Aprovadas', valor: s?.vendasAprovadas ?? 0 },
          { titulo: 'Conversão', valor: percentual(s?.taxaConversao) },
          { titulo: 'Cancelamento', valor: percentual(s?.taxaCancelamento), cor: '#d4380d' },
        ]}
      />

      <TabelaRecurso<Venda>
        aoFiltrar={setRecorte}
        titulo="Todas as vendas"
        chave={['vendas']}
        url="/vendas"
        colunas={colunas}
        placeholderBusca="Buscar por referência ou cliente…"
        filtros={[
          {
            campo: 'status',
            rotulo: 'Status',
            largura: 180,
            opcoes: [
              { valor: 'AGUARDANDO_PGTO', rotulo: 'Aguardando pgto' },
              { valor: 'PAGA', rotulo: 'Paga' },
              { valor: 'ENVIADA', rotulo: 'Enviada' },
              { valor: 'ENTREGUE', rotulo: 'Entregue' },
              { valor: 'CANCELADA', rotulo: 'Cancelada' },
              { valor: 'REEMBOLSADA', rotulo: 'Reembolsada' },
            ],
          },
        ]}
      />
    </Pagina>
  );
}

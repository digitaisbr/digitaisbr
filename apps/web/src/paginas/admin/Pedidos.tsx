import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Alert, App, Badge, Button, Card, Form, Input, InputNumber, Modal, Select, Space, Table, Tabs, Tag, Tooltip,
  Typography,
} from 'antd';
import { CarOutlined, CheckOutlined, CopyOutlined, SyncOutlined, UndoOutlined } from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import { useQueryClient } from '@tanstack/react-query';
import { api, mensagemDeErro } from '@/api/cliente';
import { useApi } from '@/api/hooks';
import { corDeStatus, data, dataHora, moeda, rotulo } from '@/api/formato';
import { Pagina } from '@/componentes/Pagina';
import { TabelaRecurso } from '@/componentes/TabelaRecurso';
import type { StatusVenda } from '@/api/tipos';

interface Pedido {
  id: string;
  ref: string;
  status: StatusVenda;
  clienteNome: string;
  clienteEmail: string;
  clienteTelefone: string | null;
  clienteCpf: string | null;
  quantidade: number;
  total: number;
  valorAssociacao: number;
  valorParceiro: number | null;
  rastreio: string | null;
  /** quando o parceiro recebeu o pedido pago; nulo com pagamento = falta avisar */
  parceiroAvisadoEm: string | null;
  parceiroConsultadoEm: string | null;
  parceiroErro: string | null;
  criadoEm: string;
  pagoEm: string | null;
  entregueEm: string | null;
  liberaEm: string | null;
  liberada: boolean;
  linkComprador: string | null;
  produto: { id: string; nome: string };
  associado: { id: string; nome: string; handle: string };
  parceiro: { id: string; nome: string; carenciaDias: number } | null;
  comissao: { valor: number; status: string } | null;
  reclamacaoAberta: { id: string; prazoEm: string } | null;
}

interface Reclamacao {
  id: string;
  motivo: 'ARREPENDIMENTO' | 'DEFEITO' | 'NAO_RECEBIDO' | 'OUTRO';
  descricao: string;
  status: 'ABERTA' | 'RESOLVIDA' | 'REEMBOLSADA' | 'RECUSADA';
  prazoEm: string;
  abertaEm: string;
  resolucao: string | null;
  vencida: boolean;
  venda: {
    id: string;
    ref: string;
    status: StatusVenda;
    total: number;
    clienteNome: string;
    clienteEmail: string | null;
    clienteTelefone: string | null;
    produto: { nome: string };
    parceiro: { id: string; nome: string; email: string | null } | null;
  };
}

interface SaldoParceiro {
  id: string;
  nome: string;
  modeloVenda: 'CHECKOUT' | 'AFILIADO';
  carenciaDias: number;
  vendasLiberadas: number;
  liberado: number;
  vendasEmCarencia: number;
  emCarencia: number;
  repassado: number;
  ultimoRepasse: string | null;
  saldo: number;
}

interface Repasse {
  id: string;
  valor: number;
  referencia: string | null;
  criadoEm: string;
  parceiro: { nome: string };
}

const MOTIVOS: Record<Reclamacao['motivo'], string> = {
  ARREPENDIMENTO: 'Arrependimento',
  DEFEITO: 'Defeito',
  NAO_RECEBIDO: 'Não recebeu',
  OUTRO: 'Outro',
};

const CHAVES = [['pedidos'], ['vendas'], ['comissoes'], ['dashboard']];

type Janela =
  | { tipo: 'envio'; pedido: Pedido }
  | { tipo: 'reembolso'; pedido: Pedido }
  | { tipo: 'reclamacao'; reclamacao: Reclamacao }
  | { tipo: 'repasse'; parceiro: SaldoParceiro };

/**
 * Pedidos do checkout da plataforma (decisão de 12/11).
 *
 * A associação cuida do dinheiro; estoque, envio e entrega são do parceiro,
 * que recebe o pedido pago pela API de pedidos dele. Aqui se acompanha o que
 * o parceiro informou, reembolsa, decide reclamações e registra repasses.
 * Envio e entrega manuais só nos produtos da própria associação.
 */
export function Pedidos() {
  const { message, modal } = App.useApp();
  const qc = useQueryClient();
  const [parametros, setParametros] = useSearchParams();
  const aba = parametros.get('aba') ?? 'pedidos';
  const [janela, setJanela] = useState<Janela | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [form] = Form.useForm();

  const reclamacoes = useApi<Reclamacao[]>(['pedidos', 'reclamacoes'], '/pedidos/reclamacoes');
  const saldos = useApi<SaldoParceiro[]>(['pedidos', 'saldos'], '/pedidos/repasses/saldos');
  const repasses = useApi<Repasse[]>(['pedidos', 'repasses'], '/pedidos/repasses');

  const abertas = (reclamacoes.data ?? []).filter((r) => r.status === 'ABERTA');
  const vencidas = abertas.filter((r) => r.vencida).length;

  async function executar(acao: () => Promise<unknown>, sucesso: string) {
    setEnviando(true);
    try {
      await acao();
      CHAVES.forEach((queryKey) => void qc.invalidateQueries({ queryKey }));
      message.success(sucesso);
      setJanela(null);
    } catch (e) {
      message.error(mensagemDeErro(e));
    } finally {
      setEnviando(false);
    }
  }

  function abrir(j: Janela) {
    form.resetFields();
    if (j.tipo === 'envio') form.setFieldsValue({ rastreio: j.pedido.rastreio ?? undefined });
    if (j.tipo === 'repasse') form.setFieldsValue({ valor: j.parceiro.saldo > 0 ? j.parceiro.saldo : undefined });
    setJanela(j);
  }

  function confirmarEntrega(p: Pedido) {
    const carencia = p.parceiro?.carenciaDias ?? 7;
    modal.confirm({
      title: `Confirmar a entrega do pedido ${p.ref}?`,
      content:
        `A carência de ${carencia} dias começa agora. Passado esse prazo, sem reclamação aberta, a ` +
        `comissão entra no saldo de ${p.associado.nome}` +
        (p.parceiro ? ` e o valor de ${p.parceiro.nome} fica disponível para repasse.` : '.'),
      okText: 'Confirmar entrega',
      cancelText: 'Cancelar',
      onOk: () => executar(() => api.patch(`/pedidos/${p.id}/entrega`), `Pedido ${p.ref} entregue.`),
    });
  }

  async function enviarJanela(v: Record<string, unknown>) {
    if (!janela) return;
    if (janela.tipo === 'envio') {
      await executar(
        () => api.patch(`/pedidos/${janela.pedido.id}/envio`, { rastreio: v.rastreio }),
        `Envio do pedido ${janela.pedido.ref} registrado.`,
      );
    } else if (janela.tipo === 'reembolso') {
      await executar(async () => {
        const { data: r } = await api.post<{ aguardandoAutorizacao?: boolean }>(
          `/pedidos/${janela.pedido.id}/reembolso`,
          { motivo: v.motivo },
        );
        if (r.aguardandoAutorizacao) {
          message.warning('O Asaas aceitou o estorno, mas só devolve o dinheiro depois da aprovação no painel dele.');
        }
      }, `Pedido ${janela.pedido.ref} reembolsado ao comprador.`);
    } else if (janela.tipo === 'reclamacao') {
      await executar(
        () => api.patch(`/pedidos/reclamacoes/${janela.reclamacao.id}`, v),
        'Reclamação encerrada.',
      );
    } else {
      await executar(
        () => api.post('/pedidos/repasses', { ...v, parceiroId: janela.parceiro.id }),
        `Repasse a ${janela.parceiro.nome} registrado.`,
      );
    }
  }

  function atualizar(p: Pedido) {
    void executar(() => api.post(`/pedidos/${p.id}/sincronizar`), `Pedido ${p.ref} consultado no parceiro.`);
  }

  function atualizarTodos() {
    void executar(async () => {
      const { data: r } = await api.post<{ consultados: number; atualizados: number; comissoesLiberadas: number }>(
        '/pedidos/sincronizar',
      );
      if (r.consultados > r.atualizados) {
        message.warning(`${r.consultados - r.atualizados} pedido(s) sem resposta do parceiro — veja o aviso em cada um.`);
      }
      if (r.comissoesLiberadas > 0) message.info(`${r.comissoesLiberadas} comissão(ões) saíram da carência e foram liberadas.`);
    }, 'Pedidos em andamento consultados nos parceiros.');
  }

  function copiarLink(link: string) {
    void navigator.clipboard.writeText(`${window.location.origin}${link}`);
    message.success('Link do comprador copiado.');
  }

  // ---------------------------------------------------------------- colunas

  const colunasPedidos: ColumnsType<Pedido> = [
    {
      title: 'Pedido',
      dataIndex: 'ref',
      render: (v: string, p) => (
        <div>
          <Space size={4}>
            <Typography.Text code>{v}</Typography.Text>
            {p.linkComprador && (
              <Tooltip title="Copiar o link que o comprador usa para acompanhar">
                <Button size="small" type="text" icon={<CopyOutlined />} onClick={() => copiarLink(p.linkComprador!)} />
              </Tooltip>
            )}
          </Space>
          <Typography.Text type="secondary" style={{ display: 'block', fontSize: 12 }}>
            {dataHora(p.criadoEm)}
          </Typography.Text>
        </div>
      ),
    },
    {
      title: 'Produto',
      dataIndex: ['produto', 'nome'],
      render: (v: string, p) => (
        <div>
          <Typography.Text style={{ display: 'block' }}>
            {p.quantidade > 1 ? `${p.quantidade}× ` : ''}
            {v}
          </Typography.Text>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {p.parceiro?.nome ?? 'Associação'} · loja de {p.associado.nome}
          </Typography.Text>
        </div>
      ),
    },
    {
      title: 'Comprador',
      dataIndex: 'clienteNome',
      render: (v: string, p) => (
        <div>
          <Typography.Text style={{ display: 'block' }}>{v}</Typography.Text>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {[p.clienteEmail, p.clienteTelefone].filter(Boolean).join(' · ')}
          </Typography.Text>
        </div>
      ),
    },
    {
      title: 'Total',
      dataIndex: 'total',
      align: 'right',
      render: (v: number, p) => (
        <Tooltip
          title={
            <div>
              <div>Comissão: {moeda(p.comissao?.valor)}</div>
              <div>Associação: {moeda(p.valorAssociacao)}</div>
              {p.valorParceiro !== null && <div>Parceiro: {moeda(p.valorParceiro)}</div>}
            </div>
          }
        >
          <Typography.Text strong style={{ borderBottom: '1px dashed' }}>
            {moeda(v)}
          </Typography.Text>
        </Tooltip>
      ),
    },
    {
      title: 'Situação',
      dataIndex: 'status',
      render: (v: StatusVenda, p) => (
        <Space direction="vertical" size={2}>
          <Tag color={corDeStatus(v)}>{rotulo(v)}</Tag>
          {p.rastreio && (
            <Typography.Text type="secondary" style={{ fontSize: 12 }} copyable>
              {p.rastreio}
            </Typography.Text>
          )}
          {p.parceiro && (p.status === 'PAGA' || p.status === 'ENVIADA') && (
            p.parceiroErro ? (
              <Tooltip title={p.parceiroErro}>
                <Tag color="orange">
                  {p.parceiroAvisadoEm ? 'Parceiro não respondeu' : 'Parceiro ainda não recebeu'}
                </Tag>
              </Tooltip>
            ) : (
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                {p.parceiroConsultadoEm
                  ? `Consultado em ${dataHora(p.parceiroConsultadoEm)}`
                  : p.parceiroAvisadoEm
                    ? `Com o parceiro desde ${dataHora(p.parceiroAvisadoEm)}`
                    : 'Aguardando o parceiro'}
              </Typography.Text>
            )
          )}
          {p.reclamacaoAberta && <Tag color="red">Reclamação aberta</Tag>}
          {v === 'ENTREGUE' &&
            !p.reclamacaoAberta &&
            (p.liberada ? (
              <Typography.Text type="success" style={{ fontSize: 12 }}>
                Liberado para repasse
              </Typography.Text>
            ) : (
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                Em carência até {data(p.liberaEm)}
              </Typography.Text>
            ))}
        </Space>
      ),
    },
    {
      title: 'Ações',
      key: 'acoes',
      fixed: 'right',
      render: (_, p) => (
        <Space direction="vertical" size={0}>
          {/* pedido de parceiro: envio e entrega vêm do sistema dele */}
          {p.parceiro && (p.status === 'PAGA' || p.status === 'ENVIADA') && (
            <Button size="small" type="link" icon={<SyncOutlined />} loading={enviando} onClick={() => atualizar(p)}>
              Atualizar
            </Button>
          )}
          {!p.parceiro && (p.status === 'PAGA' || p.status === 'ENVIADA') && (
            <>
              <Button size="small" type="link" icon={<CarOutlined />} onClick={() => abrir({ tipo: 'envio', pedido: p })}>
                {p.status === 'ENVIADA' ? 'Corrigir rastreio' : 'Informar envio'}
              </Button>
              <Button size="small" type="link" icon={<CheckOutlined />} onClick={() => confirmarEntrega(p)}>
                Confirmar entrega
              </Button>
            </>
          )}
          {(p.status === 'PAGA' || p.status === 'ENVIADA' || p.status === 'ENTREGUE') && (
            <Button
              size="small"
              type="link"
              danger
              icon={<UndoOutlined />}
              onClick={() => abrir({ tipo: 'reembolso', pedido: p })}
            >
              Reembolsar
            </Button>
          )}
        </Space>
      ),
    },
  ];

  const colunasReclamacoes: ColumnsType<Reclamacao> = [
    {
      title: 'Pedido',
      key: 'pedido',
      render: (_, r) => (
        <div>
          <Typography.Text code>{r.venda.ref}</Typography.Text>
          <Typography.Text type="secondary" style={{ display: 'block', fontSize: 12 }}>
            {r.venda.produto.nome} · {r.venda.parceiro?.nome ?? 'Associação'}
          </Typography.Text>
        </div>
      ),
    },
    {
      title: 'Comprador',
      key: 'comprador',
      render: (_, r) => (
        <div>
          <Typography.Text style={{ display: 'block' }}>{r.venda.clienteNome}</Typography.Text>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {[r.venda.clienteEmail, r.venda.clienteTelefone].filter(Boolean).join(' · ')}
          </Typography.Text>
        </div>
      ),
    },
    {
      title: 'Reclamação',
      key: 'descricao',
      render: (_, r) => (
        <div style={{ maxWidth: 340 }}>
          <Tag>{MOTIVOS[r.motivo]}</Tag>
          <Typography.Paragraph style={{ margin: '4px 0 0', fontSize: 13 }} ellipsis={{ rows: 3, expandable: true }}>
            {r.descricao}
          </Typography.Paragraph>
          {r.resolucao && (
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              Resolução: {r.resolucao}
            </Typography.Text>
          )}
        </div>
      ),
    },
    {
      title: 'Prazo do parceiro',
      dataIndex: 'prazoEm',
      render: (v: string, r) =>
        r.status !== 'ABERTA' ? (
          <Tag color={corDeStatus(r.status)}>{rotulo(r.status)}</Tag>
        ) : r.vencida ? (
          <Tooltip title="O parceiro não resolveu no prazo: a associação pode reembolsar e descontar do repasse dele.">
            <Tag color="red">Vencido em {data(v)}</Tag>
          </Tooltip>
        ) : (
          <Tag color="blue">Até {data(v)}</Tag>
        ),
    },
    {
      title: 'Ações',
      key: 'acoes',
      render: (_, r) =>
        r.status === 'ABERTA' && (
          <Button size="small" onClick={() => abrir({ tipo: 'reclamacao', reclamacao: r })}>
            Encerrar
          </Button>
        ),
    },
  ];

  const colunasSaldos: ColumnsType<SaldoParceiro> = [
    {
      title: 'Parceiro',
      dataIndex: 'nome',
      render: (v: string, p) => (
        <div>
          <Typography.Text style={{ display: 'block' }}>{v}</Typography.Text>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {p.modeloVenda === 'CHECKOUT' ? `Carência de ${p.carenciaDias} dias` : 'Vende no site próprio'}
          </Typography.Text>
        </div>
      ),
    },
    {
      title: 'Em carência',
      dataIndex: 'emCarencia',
      align: 'right',
      render: (v: number, p) => (
        <Tooltip title={`${p.vendasEmCarencia} pedido(s) pagos ainda não liberados`}>{moeda(v)}</Tooltip>
      ),
    },
    { title: 'Liberado', dataIndex: 'liberado', align: 'right', render: (v: number) => moeda(v) },
    {
      title: 'Repassado',
      dataIndex: 'repassado',
      align: 'right',
      render: (v: number, p) => (
        <Tooltip title={p.ultimoRepasse ? `Último em ${data(p.ultimoRepasse)}` : 'Nenhum repasse ainda'}>
          {moeda(v)}
        </Tooltip>
      ),
    },
    {
      title: 'A repassar',
      dataIndex: 'saldo',
      align: 'right',
      render: (v: number) =>
        v < 0 ? (
          <Tooltip title="Reembolso depois do repasse: este valor é descontado do próximo.">
            <Typography.Text type="danger" strong>
              {moeda(v)}
            </Typography.Text>
          </Tooltip>
        ) : (
          <Typography.Text strong>{moeda(v)}</Typography.Text>
        ),
    },
    {
      title: '',
      key: 'acoes',
      render: (_, p) => (
        <Button size="small" type="primary" disabled={p.saldo <= 0} onClick={() => abrir({ tipo: 'repasse', parceiro: p })}>
          Registrar repasse
        </Button>
      ),
    },
  ];

  // ---------------------------------------------------------------- janela

  const tituloJanela =
    janela?.tipo === 'envio'
      ? `Envio do pedido ${janela.pedido.ref}`
      : janela?.tipo === 'reembolso'
        ? `Reembolsar o pedido ${janela.pedido.ref}`
        : janela?.tipo === 'reclamacao'
          ? `Encerrar a reclamação do pedido ${janela.reclamacao.venda.ref}`
          : janela?.tipo === 'repasse'
            ? `Repasse a ${janela.parceiro.nome}`
            : '';

  const conteudoJanela = (() => {
    if (!janela) return null;
    if (janela.tipo === 'envio') {
      return (
        <Form.Item name="rastreio" label="Código de rastreio" rules={[{ required: true, min: 4, message: 'Informe o código.' }]}>
          <Input placeholder="BR123456789BR" autoFocus />
        </Form.Item>
      );
    }
    if (janela.tipo === 'reembolso') {
      const p = janela.pedido;
      const aposLiberacao = p.liberada;
      return (
        <>
          <Alert
            type="warning"
            showIcon
            style={{ marginBottom: 16 }}
            message={`${moeda(p.total)} voltam para ${p.clienteNome} pelo meio de pagamento.`}
            description={
              aposLiberacao
                ? 'O pedido já estava liberado: a comissão sai do saldo do associado e o valor do parceiro é descontado do próximo repasse.'
                : 'A comissão do associado e a parte do parceiro são canceladas antes de qualquer repasse.'
            }
          />
          <Form.Item name="motivo" label="Motivo" rules={[{ required: true, min: 5, message: 'Informe o motivo.' }]}>
            <Input.TextArea rows={3} placeholder="Comprador desistiu dentro dos 7 dias." autoFocus />
          </Form.Item>
        </>
      );
    }
    if (janela.tipo === 'reclamacao') {
      const r = janela.reclamacao;
      return (
        <>
          <Typography.Paragraph type="secondary">
            “{r.descricao}” — {r.venda.clienteNome}
          </Typography.Paragraph>
          <Form.Item name="status" label="Desfecho" rules={[{ required: true, message: 'Escolha o desfecho.' }]}>
            <Select
              options={[
                { value: 'RESOLVIDA', label: 'Resolvida pelo parceiro (troca, envio, explicação)' },
                { value: 'REEMBOLSADA', label: 'Reembolsar o comprador' },
                { value: 'RECUSADA', label: 'Recusar: o comprador não tem razão' },
              ]}
            />
          </Form.Item>
          <Form.Item name="resolucao" label="O que foi feito" rules={[{ required: true, min: 5, message: 'Descreva.' }]}>
            <Input.TextArea rows={3} placeholder="O parceiro enviou um produto novo; o comprador confirmou o recebimento." />
          </Form.Item>
        </>
      );
    }
    const p = janela.parceiro;
    return (
      <>
        <Typography.Paragraph type="secondary">
          Registre aqui a transferência já feita ao parceiro. Disponível: <strong>{moeda(p.saldo)}</strong>.
        </Typography.Paragraph>
        <Form.Item name="valor" label="Valor" rules={[{ required: true, message: 'Informe o valor.' }]}>
          <InputNumber min={0.01} max={p.saldo} precision={2} prefix="R$" style={{ width: 200 }} decimalSeparator="," />
        </Form.Item>
        <Form.Item name="referencia" label="Comprovante ou observação">
          <Input placeholder="Pix E2E… / TED…" />
        </Form.Item>
      </>
    );
  })();

  return (
    <Pagina titulo="Pedidos" descricao="Vendas pelo checkout: acompanhamento com os parceiros, reclamações e repasses">
      <Tabs
        activeKey={aba}
        onChange={(k) => setParametros({ aba: k })}
        items={[
          {
            key: 'pedidos',
            label: 'Pedidos',
            children: (
              <TabelaRecurso<Pedido>
                titulo="Pedidos do checkout"
                acoes={
                  <Tooltip title="A plataforma também consulta sozinha a cada 30 minutos">
                    <Button icon={<SyncOutlined />} loading={enviando} onClick={atualizarTodos}>
                      Atualizar em andamento
                    </Button>
                  </Tooltip>
                }
                chave={['pedidos', 'lista']}
                url="/pedidos"
                colunas={colunasPedidos}
                buscaInicial={parametros.get('search') ?? undefined}
                placeholderBusca="Buscar por pedido, comprador ou produto…"
                filtros={[
                  {
                    campo: 'status',
                    rotulo: 'Situação',
                    largura: 200,
                    opcoes: [
                      { valor: 'AGUARDANDO_PGTO', rotulo: 'Aguardando pagamento' },
                      { valor: 'PAGA', rotulo: 'Paga (a enviar)' },
                      { valor: 'ENVIADA', rotulo: 'Enviada' },
                      { valor: 'ENTREGUE', rotulo: 'Entregue' },
                      { valor: 'CANCELADA', rotulo: 'Cancelada' },
                      { valor: 'REEMBOLSADA', rotulo: 'Reembolsada' },
                    ],
                  },
                ]}
              />
            ),
          },
          {
            key: 'reclamacoes',
            label: (
              <Space size={6}>
                Reclamações
                <Badge count={abertas.length} size="small" color={vencidas ? '#cf1322' : '#d48806'} />
              </Space>
            ),
            children: (
              <Card>
                {vencidas > 0 && (
                  <Alert
                    type="error"
                    showIcon
                    style={{ marginBottom: 16 }}
                    message={`${vencidas} reclamação(ões) com o prazo do parceiro vencido.`}
                    description="Pela regra do marketplace, a associação pode reembolsar o comprador e descontar do repasse do parceiro."
                  />
                )}
                <Table<Reclamacao>
                  rowKey="id"
                  loading={reclamacoes.isLoading}
                  dataSource={reclamacoes.data ?? []}
                  columns={colunasReclamacoes}
                  pagination={{ pageSize: 10 }}
                  scroll={{ x: 900 }}
                  locale={{ emptyText: 'Nenhuma reclamação.' }}
                />
              </Card>
            ),
          },
          {
            key: 'repasses',
            label: 'Repasses',
            children: (
              <Space direction="vertical" size={16} style={{ width: '100%' }}>
                <Card title="A repassar aos parceiros">
                  <Typography.Paragraph type="secondary" style={{ marginTop: -8 }}>
                    Entra em “Liberado” o pedido entregue, com a carência vencida e sem reclamação aberta.
                  </Typography.Paragraph>
                  <Table<SaldoParceiro>
                    rowKey="id"
                    loading={saldos.isLoading}
                    dataSource={saldos.data ?? []}
                    columns={colunasSaldos}
                    pagination={false}
                    scroll={{ x: 800 }}
                  />
                </Card>
                <Card title="Repasses registrados">
                  <Table<Repasse>
                    rowKey="id"
                    size="small"
                    loading={repasses.isLoading}
                    dataSource={repasses.data ?? []}
                    pagination={{ pageSize: 10 }}
                    locale={{ emptyText: 'Nenhum repasse registrado.' }}
                    columns={[
                      { title: 'Data', dataIndex: 'criadoEm', render: (v: string) => dataHora(v) },
                      { title: 'Parceiro', dataIndex: ['parceiro', 'nome'] },
                      { title: 'Valor', dataIndex: 'valor', align: 'right', render: (v: number) => moeda(v) },
                      { title: 'Referência', dataIndex: 'referencia', render: (v: string | null) => v ?? '—' },
                    ]}
                  />
                </Card>
              </Space>
            ),
          },
        ]}
      />

      <Modal
        open={janela !== null}
        title={tituloJanela}
        onCancel={() => setJanela(null)}
        onOk={() => form.submit()}
        okText={janela?.tipo === 'reembolso' ? 'Reembolsar' : 'Salvar'}
        okButtonProps={{ danger: janela?.tipo === 'reembolso', loading: enviando }}
        cancelText="Cancelar"
        destroyOnHidden
      >
        <Form form={form} layout="vertical" onFinish={enviarJanela} preserve={false}>
          {conteudoJanela}
        </Form>
      </Modal>
    </Pagina>
  );
}

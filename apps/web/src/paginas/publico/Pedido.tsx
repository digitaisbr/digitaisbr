import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  Alert, App, Button, Card, Descriptions, Form, Input, Layout, List, Result, Select, Space, Steps, Tag, Typography,
} from 'antd';
import { CopyOutlined, ThunderboltOutlined } from '@ant-design/icons';
import { useQueryClient } from '@tanstack/react-query';
import { api, mensagemDeErro } from '@/api/cliente';
import { useApi } from '@/api/hooks';
import { corDeStatus, data, dataHora, moeda } from '@/api/formato';
import { Assistente } from '@/componentes/Assistente';
import { Estado } from '@/componentes/Estado';
import { Logo } from '@/componentes/Logo';
import type { StatusVenda } from '@/api/tipos';

type Motivo = 'ARREPENDIMENTO' | 'DEFEITO' | 'NAO_RECEBIDO' | 'OUTRO';

interface PedidoPublico {
  ref: string;
  status: StatusVenda;
  produto: { nome: string; imagemUrl: string | null };
  loja: { nome: string; slug: string } | null;
  quantidade: number;
  precoUnitario: number;
  desconto: number;
  total: number;
  clienteNome: string;
  clienteEmail: string | null;
  entrega: Record<string, string> | null;
  pix: string | null;
  /** pedido do carrinho: o Pix fica na página da compra */
  compra: string | null;
  pagamentoSimulado: boolean;
  meioPagamento: string | null;
  criadoEm: string;
  expiraEm: string | null;
  pagoEm: string | null;
  enviadaEm: string | null;
  rastreio: string | null;
  entregueEm: string | null;
  reembolsadaEm: string | null;
  arrependimentoAte: string | null;
  podeReclamar: boolean;
  reclamacoes: { motivo: Motivo; descricao: string; status: string; abertaEm: string; resolucao: string | null }[];
}

const MOTIVOS: { value: Motivo; label: string }[] = [
  { value: 'ARREPENDIMENTO', label: 'Desisti da compra' },
  { value: 'DEFEITO', label: 'Chegou com defeito ou diferente do anunciado' },
  { value: 'NAO_RECEBIDO', label: 'Não recebi' },
  { value: 'OUTRO', label: 'Outro problema' },
];

const ROTULO_RECLAMACAO: Record<string, string> = {
  ABERTA: 'Em análise',
  RESOLVIDA: 'Resolvida',
  REEMBOLSADA: 'Reembolsada',
  RECUSADA: 'Não procedente',
};

const ETAPAS: StatusVenda[] = ['AGUARDANDO_PGTO', 'PAGA', 'ENVIADA', 'ENTREGUE'];

/**
 * O pedido visto pelo comprador, pelo link secreto do pedido.
 *
 * Mostra o Pix enquanto não paga, o andamento depois e é por aqui que ele
 * desiste ou relata um problema. A reclamação vai para a associação, que
 * cobra o parceiro e, se ele não resolver no prazo, reembolsa.
 */
export function Pedido() {
  const { acesso = '' } = useParams();
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [form] = Form.useForm<{ motivo: Motivo; descricao: string }>();
  const [enviando, setEnviando] = useState(false);
  const [reclamando, setReclamando] = useState(false);

  const consulta = useApi<PedidoPublico>(['pedido-publico', acesso], `/pedidos/acompanhar/${acesso}`, undefined, {
    retry: false,
    // enquanto o Pix está aberto, a tela percebe o pagamento sozinha
    refetchInterval: (q) => (q.state.data?.status === 'AGUARDANDO_PGTO' ? 5000 : false),
  });
  const p = consulta.data;

  async function executar(acao: () => Promise<unknown>, sucesso: string) {
    setEnviando(true);
    try {
      await acao();
      await qc.invalidateQueries({ queryKey: ['pedido-publico', acesso] });
      message.success(sucesso);
      return true;
    } catch (e) {
      message.error(mensagemDeErro(e));
      return false;
    } finally {
      setEnviando(false);
    }
  }

  async function reclamar(v: { motivo: Motivo; descricao: string }) {
    const ok = await executar(
      () => api.post(`/pedidos/acompanhar/${acesso}/reclamacoes`, v),
      'Recebemos sua solicitação. A associação vai acompanhar com o vendedor.',
    );
    if (ok) {
      form.resetFields();
      setReclamando(false);
    }
  }

  if (consulta.isError) {
    return <Result status="404" title="Pedido não encontrado" subTitle="Confira o link que você recebeu." style={{ paddingTop: 80 }} />;
  }

  const desfeito = p?.status === 'CANCELADA' || p?.status === 'REEMBOLSADA';
  const etapa = p ? ETAPAS.indexOf(p.status) : 0;

  return (
    <Layout style={{ minHeight: '100vh', background: '#f6f7fb' }}>
      <Estado carregando={consulta.isLoading} esqueleto>
        {p && (
          <Layout.Content style={{ padding: '24px 16px 48px', maxWidth: 760, margin: '0 auto', width: '100%' }}>
            <Space direction="vertical" size={16} style={{ width: '100%' }}>
              <div>
                <Typography.Text type="secondary">Pedido {p.ref}</Typography.Text>
                <Typography.Title level={3} style={{ margin: '2px 0 0' }}>
                  {p.quantidade > 1 ? `${p.quantidade}× ` : ''}
                  {p.produto.nome}
                </Typography.Title>
                {p.loja && (
                  <Typography.Text type="secondary">
                    Comprado na <Link to={`/loja/${p.loja.slug}`}>{p.loja.nome}</Link> em {dataHora(p.criadoEm)}
                  </Typography.Text>
                )}
              </div>

              {desfeito ? (
                <Alert
                  type={p.status === 'REEMBOLSADA' ? 'info' : 'warning'}
                  showIcon
                  message={p.status === 'REEMBOLSADA' ? 'Pedido reembolsado' : 'Pedido cancelado'}
                  description={
                    p.status === 'REEMBOLSADA'
                      ? `Devolvemos ${moeda(p.total)} pelo mesmo meio de pagamento em ${data(p.reembolsadaEm)}.`
                      : 'O prazo para pagar o Pix acabou e o pedido foi cancelado. Nenhum valor foi cobrado.'
                  }
                />
              ) : (
                <Card>
                  <Steps
                    size="small"
                    current={etapa}
                    status={p.status === 'ENTREGUE' ? 'finish' : 'process'}
                    responsive
                    items={[
                      { title: 'Pagamento', description: p.pagoEm ? dataHora(p.pagoEm) : 'Aguardando o Pix' },
                      { title: 'Preparando' },
                      { title: 'Enviado', description: p.enviadaEm ? data(p.enviadaEm) : undefined },
                      { title: 'Entregue', description: p.entregueEm ? data(p.entregueEm) : undefined },
                    ]}
                  />
                  {p.rastreio && (
                    <Typography.Paragraph style={{ margin: '16px 0 0' }}>
                      Código de rastreio: <Typography.Text copyable strong>{p.rastreio}</Typography.Text>
                    </Typography.Paragraph>
                  )}
                  {p.pagamentoSimulado && (p.status === 'PAGA' || p.status === 'ENVIADA') && (
                    <Button
                      icon={<ThunderboltOutlined />}
                      loading={enviando}
                      style={{ marginTop: 16 }}
                      onClick={() =>
                        void executar(() => api.post(`/pedidos/acompanhar/${acesso}/simular-entrega`), 'Entrega simulada.')
                      }
                    >
                      Simular entrega (teste)
                    </Button>
                  )}
                </Card>
              )}

              {p.status === 'AGUARDANDO_PGTO' && p.compra && (
                <Alert
                  type="info"
                  showIcon
                  message="Falta pagar o Pix desta compra."
                  action={<Link to={`/compra/${p.compra}`}>Ir para o pagamento</Link>}
                />
              )}

              {p.status === 'AGUARDANDO_PGTO' && p.pix && (
                <Card title="Pague com Pix">
                  <Typography.Paragraph type="secondary">
                    Copie o código e pague no app do seu banco, em “Pix copia e cola”. A página se atualiza sozinha
                    quando o pagamento for confirmado.
                    {p.expiraEm && <> Válido até {dataHora(p.expiraEm)}.</>}
                  </Typography.Paragraph>
                  <Input.TextArea value={p.pix} readOnly autoSize={{ minRows: 2, maxRows: 4 }} style={{ fontFamily: 'monospace', fontSize: 12 }} />
                  <Space wrap style={{ marginTop: 12 }}>
                    <Button
                      type="primary"
                      icon={<CopyOutlined />}
                      onClick={() => {
                        void navigator.clipboard.writeText(p.pix!);
                        message.success('Código Pix copiado.');
                      }}
                    >
                      Copiar código
                    </Button>
                    {p.pagamentoSimulado && (
                      <Button
                        icon={<ThunderboltOutlined />}
                        loading={enviando}
                        onClick={() =>
                          void executar(() => api.post(`/pedidos/acompanhar/${acesso}/simular-pagamento`), 'Pagamento simulado.')
                        }
                      >
                        Simular pagamento (teste)
                      </Button>
                    )}
                  </Space>
                  {p.meioPagamento === 'asaas' && (
                    // exigência do Asaas: a marca dele aparece para quem paga
                    <Typography.Paragraph type="secondary" style={{ margin: '12px 0 0', fontSize: 12 }}>
                      Pagamento processado por <a href="https://www.asaas.com" target="_blank" rel="noreferrer">Asaas</a>.
                    </Typography.Paragraph>
                  )}
                </Card>
              )}

              <Card title="Resumo">
                <Descriptions column={1} size="small">
                  <Descriptions.Item label="Produto">
                    {p.quantidade}× {moeda(p.precoUnitario)}
                  </Descriptions.Item>
                  {p.desconto > 0 && <Descriptions.Item label="Desconto">− {moeda(p.desconto)}</Descriptions.Item>}
                  <Descriptions.Item label="Total">
                    <Typography.Text strong>{moeda(p.total)}</Typography.Text>
                  </Descriptions.Item>
                  <Descriptions.Item label="Comprador">
                    {p.clienteNome} · {p.clienteEmail}
                  </Descriptions.Item>
                  {p.entrega && (
                    <Descriptions.Item label="Entrega">
                      {[
                        [p.entrega.logradouro, p.entrega.numero].filter(Boolean).join(', '),
                        p.entrega.complemento,
                        p.entrega.bairro,
                        [p.entrega.cidade, p.entrega.uf].filter(Boolean).join('/'),
                        p.entrega.cep,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </Descriptions.Item>
                  )}
                </Descriptions>
              </Card>

              {(p.reclamacoes.length > 0 || p.podeReclamar) && (
                <Card title="Problemas com o pedido">
                  {p.reclamacoes.length > 0 && (
                    <List
                      dataSource={p.reclamacoes}
                      style={{ marginBottom: p.podeReclamar ? 16 : 0 }}
                      renderItem={(r) => (
                        <List.Item>
                          <List.Item.Meta
                            title={
                              <Space>
                                {MOTIVOS.find((m) => m.value === r.motivo)?.label}
                                <Tag color={corDeStatus(r.status)}>{ROTULO_RECLAMACAO[r.status] ?? r.status}</Tag>
                              </Space>
                            }
                            description={
                              <>
                                <div>{r.descricao}</div>
                                {r.resolucao && <div style={{ marginTop: 4 }}>Resposta: {r.resolucao}</div>}
                              </>
                            }
                          />
                        </List.Item>
                      )}
                    />
                  )}

                  {p.podeReclamar &&
                    (reclamando ? (
                      <Form form={form} layout="vertical" onFinish={reclamar} requiredMark={false}>
                        <Form.Item name="motivo" label="O que aconteceu?" rules={[{ required: true, message: 'Escolha uma opção.' }]}>
                          <Select options={MOTIVOS} placeholder="Escolha" />
                        </Form.Item>
                        <Form.Item
                          name="descricao"
                          label="Conte em poucas palavras"
                          rules={[{ required: true, min: 10, message: 'Escreva pelo menos uma frase.' }]}
                        >
                          <Input.TextArea rows={3} maxLength={2000} />
                        </Form.Item>
                        <Space>
                          <Button type="primary" htmlType="submit" loading={enviando}>
                            Enviar
                          </Button>
                          <Button onClick={() => setReclamando(false)}>Cancelar</Button>
                        </Space>
                      </Form>
                    ) : (
                      <Space direction="vertical">
                        {p.arrependimentoAte && new Date(p.arrependimentoAte) > new Date() && (
                          <Typography.Text type="secondary">
                            Você pode desistir da compra até {data(p.arrependimentoAte)}.
                          </Typography.Text>
                        )}
                        <Button onClick={() => setReclamando(true)}>Relatar um problema ou desistir</Button>
                      </Space>
                    ))}
                </Card>
              )}
            </Space>
          </Layout.Content>
        )}
      </Estado>
      <Layout.Footer style={{ textAlign: 'center', background: 'transparent' }}>
        <Logo altura={22} />
      </Layout.Footer>
      {acesso && <Assistente publico="comprador" acesso={acesso} />}
    </Layout>
  );
}

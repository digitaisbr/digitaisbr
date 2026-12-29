import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Alert, App, Button, Card, Input, Layout, Result, Space, Tag, Typography } from 'antd';
import { CopyOutlined, ThunderboltOutlined } from '@ant-design/icons';
import { api, mensagemDeErro } from '@/api/cliente';
import { corDeStatus, dataHora, moeda } from '@/api/formato';
import { useApi } from '@/api/hooks';
import type { StatusVenda } from '@/api/tipos';
import { Estado } from '@/componentes/Estado';
import { Logo } from '@/componentes/Logo';
import { ROTULO_PEDIDO, type SituacaoCompra } from '@/loja/rotulos';

interface CompraPublica {
  situacao: SituacaoCompra;
  loja: { nome: string; slug: string } | null;
  total: number;
  criadoEm: string;
  expiraEm: string | null;
  pagoEm: string | null;
  pix: string | null;
  pagamentoSimulado: boolean;
  meioPagamento: string | null;
  pedidos: {
    ref: string;
    acesso: string;
    status: StatusVenda;
    produto: { nome: string };
    quantidade: number;
    desconto: number;
    total: number;
  }[];
}

/** A compra do carrinho: um Pix para todos os pedidos e o caminho para cada um. */
export function Compra() {
  const { acesso = '' } = useParams();
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [enviando, setEnviando] = useState(false);
  const consulta = useApi<CompraPublica>(['compra', acesso], `/compras/${acesso}`, undefined, {
    retry: false,
    refetchInterval: (q) => (q.state.data?.situacao === 'AGUARDANDO_PGTO' ? 5000 : false),
  });
  const c = consulta.data;
  const desconto = c?.pedidos.reduce((s, p) => s + p.desconto, 0) ?? 0;

  async function simular() {
    setEnviando(true);
    try {
      await api.post(`/compras/${acesso}/simular-pagamento`);
      await qc.invalidateQueries({ queryKey: ['compra', acesso] });
    } catch (e) {
      message.error(mensagemDeErro(e));
    } finally {
      setEnviando(false);
    }
  }

  if (consulta.isError) {
    return <Result status="404" title="Compra não encontrada" subTitle="Confira o link." style={{ paddingTop: 80 }} />;
  }

  return (
    <Layout style={{ minHeight: '100vh', background: '#f6f7fb' }}>
      <Estado carregando={consulta.isLoading} esqueleto>
        {c && (
          <Layout.Content style={{ padding: '24px 16px 48px', maxWidth: 760, margin: '0 auto', width: '100%' }}>
            <Space direction="vertical" size={16} style={{ width: '100%' }}>
              <div>
                <Typography.Title level={3} style={{ margin: 0 }}>Sua compra</Typography.Title>
                <Typography.Text type="secondary">
                  {c.loja && <><Link to={`/loja/${c.loja.slug}`}>{c.loja.nome}</Link> · </>}
                  {dataHora(c.criadoEm)}
                </Typography.Text>
              </div>

              {c.situacao === 'PAGA' && (
                <Alert type="success" showIcon message="Pagamento confirmado" description="Acompanhe cada pedido pelos links abaixo." />
              )}
              {c.situacao === 'CANCELADA' && (
                <Alert type="warning" showIcon message="Compra cancelada" description="O prazo para pagar o Pix acabou. Nenhum valor foi cobrado." />
              )}

              {c.pix && (
                <Card title={`Pague ${moeda(c.total)} com Pix`}>
                  <Typography.Paragraph type="secondary">
                    Copie o código e pague no app do seu banco, em “Pix copia e cola”. A página se atualiza sozinha quando o
                    pagamento for confirmado.
                    {c.expiraEm && <> Válido até {dataHora(c.expiraEm)}.</>}
                  </Typography.Paragraph>
                  <Input.TextArea value={c.pix} readOnly autoSize={{ minRows: 2, maxRows: 4 }} style={{ fontFamily: 'monospace', fontSize: 12 }} />
                  <Space wrap style={{ marginTop: 12 }}>
                    <Button
                      type="primary"
                      icon={<CopyOutlined />}
                      onClick={() =>
                        void navigator.clipboard.writeText(c.pix!).then(
                          () => message.success('Código Pix copiado.'),
                          () => message.warning('Não deu para copiar. Selecione o código e copie.'),
                        )
                      }
                    >
                      Copiar código
                    </Button>
                    {c.pagamentoSimulado && (
                      <Button icon={<ThunderboltOutlined />} loading={enviando} onClick={() => void simular()}>
                        Simular pagamento (teste)
                      </Button>
                    )}
                  </Space>
                  {c.meioPagamento === 'asaas' && (
                    // exigência do Asaas: a marca dele aparece para quem paga
                    <Typography.Paragraph type="secondary" style={{ margin: '12px 0 0', fontSize: 12 }}>
                      Pagamento processado por <a href="https://www.asaas.com" target="_blank" rel="noreferrer">Asaas</a>.
                    </Typography.Paragraph>
                  )}
                </Card>
              )}

              <Card title={c.pedidos.length === 1 ? 'Pedido' : `${c.pedidos.length} pedidos`}>
                {c.pedidos.map((p) => (
                  <div key={p.ref} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '10px 0', borderBottom: '1px solid #eef0f4' }}>
                    <div>
                      <Typography.Text strong>{p.quantidade}× {p.produto.nome}</Typography.Text>
                      <div>
                        <Link to={`/pedido/${p.acesso}`}>{p.ref}</Link>{' '}
                        <Tag color={corDeStatus(p.status)}>{ROTULO_PEDIDO[p.status]}</Tag>
                      </div>
                    </div>
                    <Typography.Text style={{ whiteSpace: 'nowrap' }}>{moeda(p.total)}</Typography.Text>
                  </div>
                ))}
                <div style={{ textAlign: 'right', marginTop: 12 }}>
                  {desconto > 0 && <div><Typography.Text type="secondary">Desconto do cupom: − {moeda(desconto)}</Typography.Text></div>}
                  <Typography.Text strong style={{ fontSize: 18 }}>Total {moeda(c.total)}</Typography.Text>
                </div>
              </Card>
              <Link to="/minhas-compras">Ver minhas compras</Link>
            </Space>
          </Layout.Content>
        )}
      </Estado>
      <Layout.Footer style={{ textAlign: 'center', background: 'transparent' }}>
        <Logo altura={22} />
      </Layout.Footer>
    </Layout>
  );
}

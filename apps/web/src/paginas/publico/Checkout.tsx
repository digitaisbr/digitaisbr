import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  Alert, App, Button, Card, Col, Divider, Form, Input, InputNumber, Layout, Result, Row, Space, Typography,
} from 'antd';
import { ArrowLeftOutlined, LockOutlined, ShoppingCartOutlined } from '@ant-design/icons';
import { api, mensagemDeErro } from '@/api/cliente';
import { REGRAS_CPF_CNPJ } from '@/api/documento';
import { useApi } from '@/api/hooks';
import { moeda } from '@/api/formato';
import { CampoMascarado } from '@/componentes/CampoMascarado';
import { CamposEndereco } from '@/componentes/CamposEndereco';
import { Estado } from '@/componentes/Estado';
import { Logo } from '@/componentes/Logo';
import { marca } from '@/marca';

interface LojaPublica {
  nome: string;
  slug: string;
  corPrimaria: string | null;
  associado: { nome: string };
  produtos: {
    id: string;
    nome: string;
    descricao: string | null;
    preco: number;
    imagemUrl: string | null;
    categoria: string;
    checkoutProprio: boolean;
    estoque: number;
  }[];
}

interface Formulario {
  quantidade: number;
  cupom?: string;
  clienteNome: string;
  clienteEmail: string;
  clienteCpf: string;
  clienteTelefone: string;
  cep?: string;
  logradouro?: string;
  numero?: string;
  complemento?: string;
  bairro?: string;
  cidade?: string;
  uf?: string;
}

/**
 * Compra de um produto na loja do associado, pelo checkout da plataforma.
 *
 * Sem conta: o comprador informa os dados, paga o Pix e acompanha tudo pelo
 * link do pedido. O endereço é opcional porque boa parte do catálogo é
 * digital (cursos, assinaturas, serviços).
 */
export function Checkout() {
  const { slug = '', produtoId = '' } = useParams();
  const navigate = useNavigate();
  const { message } = App.useApp();
  const [form] = Form.useForm<Formulario>();
  const [enviando, setEnviando] = useState(false);
  const quantidade = Form.useWatch('quantidade', form) ?? 1;

  const consulta = useApi<LojaPublica>(['vitrine', slug], `/lojas/publica/${slug}`, undefined, { retry: false });
  const loja = consulta.data;
  const produto = loja?.produtos.find((p) => p.id === produtoId);
  const cor = loja?.corPrimaria ?? marca.digitalBlue;
  const maximo = produto && produto.estoque !== -1 ? Math.min(produto.estoque, 20) : 20;

  async function comprar(v: Formulario) {
    const temEndereco = Boolean(v.cep || v.logradouro);
    setEnviando(true);
    try {
      const { data } = await api.post<{ acesso: string }>('/pedidos', {
        loja: slug,
        produtoId,
        quantidade: v.quantidade,
        cupom: v.cupom?.trim() || undefined,
        clienteNome: v.clienteNome,
        clienteEmail: v.clienteEmail,
        clienteCpf: v.clienteCpf,
        clienteTelefone: v.clienteTelefone,
        entrega: temEndereco
          ? {
              cep: v.cep,
              logradouro: v.logradouro,
              numero: v.numero,
              complemento: v.complemento || undefined,
              bairro: v.bairro,
              cidade: v.cidade,
              uf: v.uf,
            }
          : undefined,
      });
      navigate(`/pedido/${data.acesso}`);
    } catch (e) {
      message.error(mensagemDeErro(e));
    } finally {
      setEnviando(false);
    }
  }

  if (consulta.isError || (loja && (!produto || !produto.checkoutProprio))) {
    return (
      <Result
        status="404"
        title="Produto indisponível"
        subTitle="Este produto não está à venda nesta loja agora."
        extra={<Link to={`/loja/${slug}`}>Voltar para a loja</Link>}
        style={{ paddingTop: 80 }}
      />
    );
  }

  return (
    <Layout style={{ minHeight: '100vh', background: '#f6f7fb' }}>
      <Estado carregando={consulta.isLoading} esqueleto>
        {loja && produto && (
          <Layout.Content style={{ padding: '24px 16px 48px', maxWidth: 1040, margin: '0 auto', width: '100%' }}>
            <Space style={{ marginBottom: 16 }}>
              <Link to={`/loja/${slug}`}>
                <ArrowLeftOutlined /> {loja.nome}
              </Link>
            </Space>

            <Form form={form} layout="vertical" initialValues={{ quantidade: 1 }} onFinish={comprar} requiredMark={false}>
              <Row gutter={[20, 20]}>
                <Col xs={24} lg={15}>
                  <Card title="Seus dados" style={{ marginBottom: 20 }}>
                    <Row gutter={12}>
                      <Col xs={24} md={12}>
                        <Form.Item name="clienteNome" label="Nome completo" rules={[{ required: true, min: 3, message: 'Informe seu nome.' }]}>
                          <Input autoComplete="name" />
                        </Form.Item>
                      </Col>
                      <Col xs={24} md={12}>
                        <Form.Item
                          name="clienteEmail"
                          label="E-mail"
                          rules={[{ required: true, type: 'email', message: 'Informe um e-mail válido.' }]}
                          extra="O link para acompanhar o pedido vai para cá."
                        >
                          <Input autoComplete="email" />
                        </Form.Item>
                      </Col>
                      <Col xs={24} md={12}>
                        <Form.Item name="clienteCpf" label="CPF" rules={REGRAS_CPF_CNPJ}>
                          <CampoMascarado formato="cpfCnpj" placeholder="000.000.000-00" />
                        </Form.Item>
                      </Col>
                      <Col xs={24} md={12}>
                        <Form.Item
                          name="clienteTelefone"
                          label="Celular"
                          rules={[
                            { required: true, message: 'Informe o celular.' },
                            { pattern: /^\(\d{2}\) \d{4,5}-\d{4}$/, message: 'Informe DDD e número.' },
                          ]}
                        >
                          <CampoMascarado formato="telefone" placeholder="(00) 00000-0000" />
                        </Form.Item>
                      </Col>
                    </Row>
                  </Card>

                  <Card title="Endereço de entrega">
                    <Typography.Paragraph type="secondary" style={{ marginTop: -8 }}>
                      Deixe em branco se o produto for digital.
                    </Typography.Paragraph>
                    <CamposEndereco form={form} />
                  </Card>
                </Col>

                <Col xs={24} lg={9}>
                  <Card
                    style={{ position: 'sticky', top: 16 }}
                    cover={
                      <div
                        style={{
                          height: 140,
                          background: produto.imagemUrl
                            ? `url(${produto.imagemUrl}) center/cover`
                            : `linear-gradient(135deg, ${cor}22, ${cor}44)`,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        {!produto.imagemUrl && <ShoppingCartOutlined style={{ fontSize: 38, color: cor }} />}
                      </div>
                    }
                  >
                    <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                      {produto.categoria}
                    </Typography.Text>
                    <Typography.Title level={5} style={{ margin: '2px 0 4px' }}>
                      {produto.nome}
                    </Typography.Title>
                    <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                      Vendido pela loja de {loja.associado.nome}
                    </Typography.Text>

                    <Divider style={{ margin: '16px 0' }} />

                    <Space align="start" style={{ width: '100%', justifyContent: 'space-between' }}>
                      <Form.Item name="quantidade" label="Quantidade" style={{ marginBottom: 12 }}>
                        <InputNumber min={1} max={maximo} style={{ width: 90 }} />
                      </Form.Item>
                      <Form.Item name="cupom" label="Cupom" style={{ marginBottom: 12 }} normalize={(v?: string) => v?.toUpperCase()}>
                        <Input placeholder="Opcional" style={{ width: 140 }} />
                      </Form.Item>
                    </Space>

                    <Space style={{ width: '100%', justifyContent: 'space-between' }}>
                      <Typography.Text>Total</Typography.Text>
                      <Typography.Title level={3} style={{ margin: 0, color: cor }}>
                        {moeda(produto.preco * quantidade)}
                      </Typography.Title>
                    </Space>
                    <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                      O desconto do cupom aparece no pedido.
                    </Typography.Text>

                    <Button
                      type="primary"
                      htmlType="submit"
                      size="large"
                      block
                      loading={enviando}
                      icon={<LockOutlined />}
                      style={{ marginTop: 16, background: cor }}
                    >
                      Pagar com Pix
                    </Button>
                    <Alert
                      type="info"
                      style={{ marginTop: 12, fontSize: 12 }}
                      message="Você tem 7 dias depois de receber para desistir da compra, como garante o Código de Defesa do Consumidor."
                    />
                  </Card>
                </Col>
              </Row>
            </Form>
          </Layout.Content>
        )}
      </Estado>
      <Layout.Footer style={{ textAlign: 'center', background: 'transparent' }}>
        <Logo altura={22} />
      </Layout.Footer>
    </Layout>
  );
}

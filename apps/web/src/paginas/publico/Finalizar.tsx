import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Alert, App, Button, Card, Col, Divider, Form, Input, Row, Typography } from 'antd';
import { ArrowLeftOutlined, LockOutlined } from '@ant-design/icons';
import { api, mensagemDeErro } from '@/api/cliente';
import { REGRAS_CPF_CNPJ } from '@/api/documento';
import { moeda } from '@/api/formato';
import { useApi } from '@/api/hooks';
import { useAuth } from '@/auth/AuthContext';
import { CampoMascarado } from '@/componentes/CampoMascarado';
import { CamposEndereco } from '@/componentes/CamposEndereco';
import { useCarrinho } from '@/loja/carrinho';
import { PaginaLoja } from '@/loja/PaginaLoja';
import type { VitrinePublica } from '@/loja/vitrine';
import { marca } from '@/marca';

interface Perfil {
  nome: string;
  email: string;
  cpfCnpj: string | null;
  telefone: string | null;
}

interface Formulario {
  clienteNome: string;
  clienteCpf: string;
  clienteTelefone: string;
  cupom?: string;
  cep?: string;
  logradouro?: string;
  numero?: string;
  complemento?: string;
  bairro?: string;
  cidade?: string;
  uf?: string;
}

const OBRIGATORIOS_ENTREGA = ['cep', 'logradouro', 'numero', 'bairro', 'cidade', 'uf'] as const;

/** Última etapa: confere os dados e gera um Pix só para o carrinho inteiro. */
export function Finalizar() {
  const { slug = '' } = useParams();
  const { autenticado } = useAuth();
  if (!autenticado) return <Navigate to={`/entrar?loja=${encodeURIComponent(slug)}`} replace />;
  return <PaginaLoja slug={slug}>{(loja) => <Conteudo loja={loja} />}</PaginaLoja>;
}

function Conteudo({ loja }: { loja: VitrinePublica }) {
  const navegar = useNavigate();
  const qc = useQueryClient();
  const { message } = App.useApp();
  const { usuario } = useAuth();
  const { itens, esvaziar } = useCarrinho(loja.slug);
  const [form] = Form.useForm<Formulario>();
  const [enviando, setEnviando] = useState(false);
  const perfil = useApi<Perfil>(['perfil-compra', usuario?.id], '/auth/perfil');
  const cor = loja.corPrimaria ?? marca.digitalBlue;

  useEffect(() => {
    if (!perfil.data || form.isFieldsTouched()) return;
    form.setFieldsValue({
      clienteNome: perfil.data.nome,
      clienteCpf: perfil.data.cpfCnpj ?? undefined,
      clienteTelefone: perfil.data.telefone ?? undefined,
    });
  }, [perfil.data, form]);

  const linhas = itens.map((i) => ({ ...i, produto: loja.produtos.find((p) => p.id === i.produtoId && p.checkoutProprio) }));
  const total = linhas.reduce((s, l) => s + (l.produto?.preco ?? 0) * l.quantidade, 0);

  // vazio ou com produto que saiu da loja: o carrinho explica e resolve
  if (!enviando && (itens.length === 0 || linhas.some((l) => !l.produto))) {
    return <Navigate to={`/loja/${loja.slug}/carrinho`} replace />;
  }

  async function pagar(v: Formulario) {
    const temEndereco = OBRIGATORIOS_ENTREGA.some((c) => v[c]?.trim()) || Boolean(v.complemento?.trim());
    if (temEndereco) {
      const faltando = OBRIGATORIOS_ENTREGA.filter((c) => !v[c]?.trim());
      if (faltando.length) {
        form.setFields(faltando.map((name) => ({ name, errors: ['Preencha.'] })));
        form.scrollToField(faltando[0], { block: 'center' });
        return;
      }
    }
    setEnviando(true);
    try {
      const { data } = await api.post<{ acesso: string }>('/compras', {
        loja: loja.slug,
        itens,
        cupom: v.cupom?.trim() || undefined,
        clienteNome: v.clienteNome,
        clienteCpf: v.clienteCpf,
        clienteTelefone: v.clienteTelefone,
        entrega: temEndereco
          ? {
              cep: v.cep, logradouro: v.logradouro, numero: v.numero, complemento: v.complemento || undefined,
              bairro: v.bairro, cidade: v.cidade, uf: v.uf,
            }
          : undefined,
      });
      navegar(`/compra/${data.acesso}`, { replace: true });
      esvaziar();
    } catch (e) {
      message.error(mensagemDeErro(e));
      // preço ou estoque pode ter mudado: mostra o estado atual
      void qc.invalidateQueries({ queryKey: ['vitrine', loja.slug] });
      setEnviando(false);
    }
  }

  return (
    <>
      <Link to={`/loja/${loja.slug}/carrinho`} style={{ display: 'inline-block', marginBottom: 16 }}>
        <ArrowLeftOutlined /> Voltar ao carrinho
      </Link>
      <Form form={form} layout="vertical" onFinish={pagar} requiredMark={false} scrollToFirstError>
        <Row gutter={[20, 20]}>
          <Col xs={24} lg={15}>
            <Card title="Seus dados" style={{ marginBottom: 20 }}>
              <Typography.Paragraph type="secondary">Comprando com a conta {usuario?.email}.</Typography.Paragraph>
              <Row gutter={12}>
                <Col xs={24}>
                  <Form.Item name="clienteNome" label="Nome completo" rules={[{ required: true, min: 3, message: 'Informe seu nome.' }]}>
                    <Input autoComplete="name" maxLength={120} />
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
                Deixe em branco se todos os produtos forem digitais.
              </Typography.Paragraph>
              <CamposEndereco form={form} />
            </Card>
          </Col>

          <Col xs={24} lg={9}>
            <Card title="Resumo da compra" style={{ position: 'sticky', top: 80 }}>
              {linhas.map((l) => l.produto && (
                <div key={l.produtoId} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, marginBottom: 8 }}>
                  <Typography.Text>{l.quantidade}× {l.produto.nome}</Typography.Text>
                  <Typography.Text style={{ whiteSpace: 'nowrap' }}>{moeda(l.produto.preco * l.quantidade)}</Typography.Text>
                </div>
              ))}
              <Divider style={{ margin: '16px 0' }} />
              <Form.Item name="cupom" label="Cupom" normalize={(v?: string) => v?.toUpperCase()}>
                <Input placeholder="Opcional" />
              </Form.Item>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                <Typography.Text>Total</Typography.Text>
                <Typography.Title level={3} style={{ margin: 0, color: cor }}>{moeda(total)}</Typography.Title>
              </div>
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                O desconto do cupom aparece na tela do Pix, antes de pagar.
              </Typography.Text>
              <Button
                type="primary" htmlType="submit" size="large" block loading={enviando} icon={<LockOutlined />}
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
    </>
  );
}

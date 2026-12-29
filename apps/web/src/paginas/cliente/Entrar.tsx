import { useState } from 'react';
import { isAxiosError } from 'axios';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { Alert, App, Button, Divider, Form, Input, Tag, Typography } from 'antd';
import { LockOutlined, MailOutlined } from '@ant-design/icons';
import { api, mensagemDeErro } from '@/api/cliente';
import { useAuth } from '@/auth/AuthContext';
import { CartaoConta, REGRAS_EMAIL, useLojaDeOrigem } from './base';

/** O atalho da conta de cliente do seed. Mesma regra dos atalhos de Login.tsx. */
const DEMO =
  import.meta.env.DEV || import.meta.env.VITE_DEMO === '1'
    ? { email: 'cliente@email.com', senha: 'Cliente@2026' }
    : null;

/** Login de quem compra. Com carrinho em andamento, segue direto para finalizar. */
export function Entrar() {
  const { entrar, autenticado } = useAuth();
  const { loja, com } = useLojaDeOrigem();
  const navegar = useNavigate();
  const { message } = App.useApp();
  const [form] = Form.useForm<{ email: string; senha: string }>();
  const [erro, setErro] = useState<string | null>(null);
  const [semConfirmar, setSemConfirmar] = useState(false);
  const [enviando, setEnviando] = useState(false);
  // com o carrinho vazio, a finalização devolve para o carrinho
  const destino = loja ? `/loja/${loja}/finalizar` : '/minhas-compras';

  if (autenticado) return <Navigate to={destino} replace />;

  async function autenticar(v: { email: string; senha: string }) {
    setEnviando(true);
    setErro(null);
    setSemConfirmar(false);
    try {
      await entrar(v.email.trim(), v.senha);
      navegar(destino, { replace: true });
    } catch (e) {
      setErro(mensagemDeErro(e, 'Não foi possível entrar.'));
      setSemConfirmar(isAxiosError(e) && e.response?.status === 403);
    } finally {
      setEnviando(false);
    }
  }

  async function reenviar() {
    try {
      const { data } = await api.post<{ mensagem: string }>('/auth/reenviar-confirmacao', {
        email: form.getFieldValue('email'),
        loja,
      });
      message.success(data.mensagem);
    } catch (e) {
      message.error(mensagemDeErro(e));
    }
  }

  return (
    <CartaoConta titulo="Entrar" subtitulo={loja ? 'Entre para finalizar sua compra' : 'Acompanhe suas compras'}>
      {erro && (
        <Alert
          type={semConfirmar ? 'warning' : 'error'}
          showIcon
          message={erro}
          style={{ marginBottom: 18 }}
          description={
            semConfirmar && (
              <Button type="link" style={{ padding: 0 }} onClick={() => void reenviar()}>
                Reenviar o link de confirmação
              </Button>
            )
          }
        />
      )}
      <Form form={form} layout="vertical" onFinish={autenticar} requiredMark={false}>
        <Form.Item name="email" label="E-mail" rules={REGRAS_EMAIL}>
          <Input size="large" prefix={<MailOutlined />} autoComplete="email" autoFocus />
        </Form.Item>
        <Form.Item name="senha" label="Senha" rules={[{ required: true, message: 'Informe a senha.' }]} style={{ marginBottom: 8 }}>
          <Input.Password size="large" prefix={<LockOutlined />} autoComplete="current-password" />
        </Form.Item>
        <div style={{ textAlign: 'right', marginBottom: 16 }}>
          <Link to={com('/esqueci-senha')}>Esqueci minha senha</Link>
        </div>
        <Button type="primary" size="large" htmlType="submit" block loading={enviando}>
          Entrar
        </Button>
      </Form>
      {DEMO && (
        <Button block style={{ marginTop: 12 }} onClick={() => form.setFieldsValue(DEMO)}>
          <Tag color="green" style={{ margin: 0 }}>Cliente</Tag>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>{DEMO.email}</Typography.Text>
        </Button>
      )}
      <Divider plain>Primeira compra?</Divider>
      <Button size="large" block onClick={() => navegar(com('/cadastro'))}>
        Novo cadastro
      </Button>
      {loja && (
        <div style={{ textAlign: 'center', marginTop: 16 }}>
          <Link to={`/loja/${loja}/carrinho`}>Voltar ao carrinho</Link>
        </div>
      )}
    </CartaoConta>
  );
}

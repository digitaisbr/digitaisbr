import { Link, Navigate, useNavigate } from 'react-router-dom';
import { Button, Card, Empty, Layout, Space, Tag, Typography } from 'antd';
import { corDeStatus, dataHora, moeda } from '@/api/formato';
import { useApi } from '@/api/hooks';
import type { StatusVenda } from '@/api/tipos';
import { useAuth } from '@/auth/AuthContext';
import { Estado } from '@/componentes/Estado';
import { ROTULO_PEDIDO, type SituacaoCompra } from '@/loja/rotulos';

interface CompraResumo {
  acesso: string;
  situacao: SituacaoCompra;
  loja: { nome: string; slug: string } | null;
  total: number;
  criadoEm: string;
  pedidos: { ref: string; acesso: string; status: StatusVenda; quantidade: number; produto: { nome: string } }[];
}

export function MinhasCompras() {
  const { usuario, sair } = useAuth();
  const navegar = useNavigate();
  const consulta = useApi<CompraResumo[]>(['minhas-compras', usuario?.id], '/compras', undefined, {
    enabled: Boolean(usuario),
    staleTime: 0,
  });
  if (!usuario) return <Navigate to="/entrar" replace />;

  return (
    <Layout style={{ minHeight: '100vh', background: '#f6f7fb' }}>
      <Layout.Content style={{ padding: '24px 16px 48px', maxWidth: 760, margin: '0 auto', width: '100%' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 16 }}>
          <div>
            <Typography.Title level={3} style={{ margin: 0 }}>Minhas compras</Typography.Title>
            <Typography.Text type="secondary">{usuario.email}</Typography.Text>
          </div>
          <Button onClick={() => void sair().then(() => navegar('/entrar'))}>Sair</Button>
        </div>
        <Estado carregando={consulta.isLoading} erro={consulta.error} esqueleto>
          <Space direction="vertical" size={12} style={{ width: '100%' }}>
            {consulta.data?.length === 0 && (
              <Card><Empty description="Você ainda não fez nenhuma compra." /></Card>
            )}
            {consulta.data?.map((c) => (
              <Card
                key={c.acesso}
                size="small"
                title={c.loja ? <Link to={`/loja/${c.loja.slug}`}>{c.loja.nome}</Link> : 'Loja encerrada'}
                extra={<Link to={`/compra/${c.acesso}`}>{c.situacao === 'AGUARDANDO_PGTO' ? 'Pagar' : 'Detalhes'}</Link>}
              >
                <Typography.Text type="secondary">{dataHora(c.criadoEm)} · {moeda(c.total)}</Typography.Text>
                {c.pedidos.map((p) => (
                  <div key={p.ref} style={{ marginTop: 6 }}>
                    {p.quantidade}× <Link to={`/pedido/${p.acesso}`}>{p.produto.nome}</Link>{' '}
                    <Tag color={corDeStatus(p.status)}>{ROTULO_PEDIDO[p.status]}</Tag>
                  </div>
                ))}
              </Card>
            ))}
          </Space>
        </Estado>
      </Layout.Content>
    </Layout>
  );
}

import { Link, useNavigate } from 'react-router-dom';
import { Badge, Button, Dropdown, Layout, Space, Typography } from 'antd';
import { ShoppingCartOutlined, UserOutlined } from '@ant-design/icons';
import { useAuth } from '@/auth/AuthContext';
import { useCarrinho } from './carrinho';

/** Barra das telas da loja: nome, conta e o carrinho com a contagem. */
export function TopoLoja({ slug, nome }: { slug: string; nome: string }) {
  const { usuario, sair } = useAuth();
  const { unidades } = useCarrinho(slug);
  const navegar = useNavigate();

  return (
    <Layout.Header
      style={{
        position: 'sticky', top: 0, zIndex: 10, display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        gap: 12, padding: '0 16px', borderBottom: '1px solid #eef0f4',
      }}
    >
      <Link to={`/loja/${slug}`} style={{ minWidth: 0, display: 'flex' }}>
        <Typography.Text strong ellipsis style={{ fontSize: 16 }}>
          {nome}
        </Typography.Text>
      </Link>
      <Space size={8}>
        {usuario ? (
          <Dropdown
            trigger={['click']}
            menu={{
              items: [
                { key: 'compras', label: 'Minhas compras', onClick: () => navegar('/minhas-compras') },
                { key: 'sair', label: 'Sair', onClick: () => void sair() },
              ],
            }}
          >
            <Button type="text" icon={<UserOutlined />}>
              {usuario.nome.split(' ')[0]}
            </Button>
          </Dropdown>
        ) : (
          <Link to={`/entrar?loja=${slug}`}>
            <Button type="text" icon={<UserOutlined />}>
              Entrar
            </Button>
          </Link>
        )}
        <Badge count={unidades} size="small" offset={[-4, 4]}>
          <Button
            type="text"
            icon={<ShoppingCartOutlined style={{ fontSize: 22 }} />}
            aria-label={`Carrinho, ${unidades} ${unidades === 1 ? 'item' : 'itens'}`}
            onClick={() => navegar(`/loja/${slug}/carrinho`)}
          />
        </Badge>
      </Space>
    </Layout.Header>
  );
}

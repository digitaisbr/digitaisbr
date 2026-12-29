import { Link, useNavigate, useParams } from 'react-router-dom';
import { Alert, Button, Card, Col, Divider, Empty, InputNumber, Row, Space, Typography } from 'antd';
import { DeleteOutlined, MinusOutlined, PlusOutlined, ShoppingCartOutlined } from '@ant-design/icons';
import { moeda } from '@/api/formato';
import { useAuth } from '@/auth/AuthContext';
import { limiteDe, useCarrinho } from '@/loja/carrinho';
import { PaginaLoja } from '@/loja/PaginaLoja';
import type { VitrinePublica } from '@/loja/vitrine';
import { marca } from '@/marca';

export function Carrinho() {
  const { slug = '' } = useParams();
  return <PaginaLoja slug={slug}>{(loja) => <Conteudo loja={loja} />}</PaginaLoja>;
}

function Conteudo({ loja }: { loja: VitrinePublica }) {
  const navegar = useNavigate();
  const { autenticado } = useAuth();
  const { itens, definir } = useCarrinho(loja.slug);
  const cor = loja.corPrimaria ?? marca.digitalBlue;
  const voltar = `/loja/${loja.slug}`;

  const linhas = itens.map((i) => ({ ...i, produto: loja.produtos.find((p) => p.id === i.produtoId && p.checkoutProprio) }));
  const subtotal = linhas.reduce((s, l) => s + (l.produto?.preco ?? 0) * l.quantidade, 0);
  const unidades = linhas.reduce((s, l) => s + (l.produto ? l.quantidade : 0), 0);
  const indisponiveis = linhas.filter((l) => !l.produto);
  const acimaDoEstoque = linhas.filter((l) => l.produto && l.quantidade > limiteDe(l.produto));
  const impedido = indisponiveis.length > 0 || acimaDoEstoque.length > 0;

  if (itens.length === 0) {
    return (
      <Card>
        <Empty image={<ShoppingCartOutlined style={{ fontSize: 64, color: cor }} />} description="Seu carrinho está vazio.">
          <Link to={voltar}>
            <Button type="primary" size="large">Continuar comprando</Button>
          </Link>
        </Empty>
      </Card>
    );
  }

  return (
    <Row gutter={[20, 20]}>
      <Col xs={24} lg={16}>
        <Card title="Carrinho de compras">
          {indisponiveis.length > 0 && (
            <Alert
              type="warning"
              showIcon
              style={{ marginBottom: 16 }}
              message={`${indisponiveis.length === 1 ? 'Um produto não está' : `${indisponiveis.length} produtos não estão`} mais à venda nesta loja.`}
              action={
                <Button size="small" onClick={() => indisponiveis.forEach((l) => definir(l.produtoId, 0))}>
                  Retirar
                </Button>
              }
            />
          )}
          {linhas.map(({ produto: p, produtoId, quantidade }) =>
            p ? (
              <div key={produtoId} style={{ display: 'flex', gap: 16, padding: '16px 0', borderBottom: '1px solid #eef0f4' }}>
                <div
                  style={{
                    width: 84, height: 84, flexShrink: 0, borderRadius: 10, display: 'flex', alignItems: 'center', justifyContent: 'center',
                    background: p.imagemUrl ? `url(${p.imagemUrl}) center/cover` : `linear-gradient(135deg, ${cor}22, ${cor}44)`,
                  }}
                >
                  {!p.imagemUrl && <ShoppingCartOutlined style={{ fontSize: 26, color: cor }} />}
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                    <Typography.Text strong>{p.nome}</Typography.Text>
                    <Typography.Text strong style={{ whiteSpace: 'nowrap' }}>{moeda(p.preco * quantidade)}</Typography.Text>
                  </div>
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                    {p.categoria} · {moeda(p.preco)} cada
                  </Typography.Text>
                  <Space wrap style={{ display: 'flex', marginTop: 10 }}>
                    <Space.Compact>
                      <Button
                        icon={quantidade === 1 ? <DeleteOutlined /> : <MinusOutlined />}
                        aria-label={quantidade === 1 ? `Excluir ${p.nome}` : `Diminuir ${p.nome}`}
                        onClick={() => definir(p.id, quantidade - 1)}
                      />
                      <InputNumber
                        min={0}
                        max={limiteDe(p)}
                        precision={0}
                        controls={false}
                        value={quantidade}
                        // apagar o número para digitar outro não pode excluir o produto; zero, sim
                        onChange={(v) => v !== null && definir(p.id, v)}
                        aria-label={`Quantidade de ${p.nome}`}
                        style={{ width: 56, textAlign: 'center' }}
                      />
                      <Button
                        icon={<PlusOutlined />}
                        aria-label={`Aumentar ${p.nome}`}
                        disabled={quantidade >= limiteDe(p)}
                        onClick={() => definir(p.id, quantidade + 1)}
                      />
                    </Space.Compact>
                    <Button type="link" size="small" onClick={() => definir(p.id, 0)}>
                      Excluir
                    </Button>
                  </Space>
                  {quantidade > limiteDe(p) && (
                    <Typography.Text type="danger" style={{ fontSize: 12 }}>
                      Só {limiteDe(p)} em estoque. Diminua a quantidade.
                    </Typography.Text>
                  )}
                </div>
              </div>
            ) : (
              <div key={produtoId} style={{ display: 'flex', justifyContent: 'space-between', padding: '16px 0', borderBottom: '1px solid #eef0f4' }}>
                <Typography.Text type="secondary">Produto indisponível</Typography.Text>
                <Button type="link" size="small" onClick={() => definir(produtoId, 0)}>
                  Excluir
                </Button>
              </div>
            ),
          )}
        </Card>
      </Col>

      <Col xs={24} lg={8}>
        <Card style={{ position: 'sticky', top: 80 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
            <Typography.Text>
              Subtotal ({unidades} {unidades === 1 ? 'item' : 'itens'})
            </Typography.Text>
            <Typography.Title level={3} style={{ margin: 0, color: cor }}>{moeda(subtotal)}</Typography.Title>
          </div>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            Cupom de desconto na próxima etapa.
          </Typography.Text>
          <Divider style={{ margin: '16px 0' }} />
          <Button
            type="primary"
            size="large"
            block
            disabled={impedido}
            style={impedido ? undefined : { background: cor }}
            onClick={() => navegar(autenticado ? `/loja/${loja.slug}/finalizar` : `/entrar?loja=${loja.slug}`)}
          >
            Finalizar a compra
          </Button>
          <Button size="large" block style={{ marginTop: 10 }} onClick={() => navegar(voltar)}>
            Continuar comprando
          </Button>
        </Card>
      </Col>
    </Row>
  );
}

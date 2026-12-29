import type { ReactNode } from 'react';
import { Layout, Result } from 'antd';
import { Estado } from '@/componentes/Estado';
import { Logo } from '@/componentes/Logo';
import { TopoLoja } from './TopoLoja';
import { useVitrine, type VitrinePublica } from './vitrine';

/** Moldura do carrinho e da finalização: carrega a loja e trata a indisponível. */
export function PaginaLoja({ slug, children }: { slug: string; children: (loja: VitrinePublica) => ReactNode }) {
  const consulta = useVitrine(slug);
  const loja = consulta.data;

  if (consulta.isError) {
    return (
      <Result
        status="404"
        title="Loja indisponível"
        subTitle="Esta loja não existe ou está temporariamente fora do ar."
        style={{ paddingTop: 80 }}
      />
    );
  }
  return (
    <Layout style={{ minHeight: '100vh', background: '#f6f7fb' }}>
      <Estado carregando={consulta.isLoading} esqueleto>
        {loja && (
          <>
            <TopoLoja slug={loja.slug} nome={loja.nome} />
            <Layout.Content style={{ padding: '24px 16px 48px', maxWidth: 1040, margin: '0 auto', width: '100%' }}>
              {children(loja)}
            </Layout.Content>
          </>
        )}
      </Estado>
      <Layout.Footer style={{ textAlign: 'center', background: 'transparent' }}>
        <Logo altura={22} />
      </Layout.Footer>
    </Layout>
  );
}

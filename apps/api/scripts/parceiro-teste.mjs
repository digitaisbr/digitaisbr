// Parceiro de teste no contrato da DigitaisBR: recebe pedidos pagos e informa a situação. Usado pela demonstração (scripts/demo-asaas.ts).
import { createServer } from 'node:http';
import { createHmac, timingSafeEqual } from 'node:crypto';
const SEGREDO = process.env.SEGREDO ?? 'segredo-demo-asaas', PORTA = Number(process.env.PORTA ?? 4010);
const pedidos = new Map(); // ref -> { pedido, situacao }
const assina = (c) => 'sha256=' + createHmac('sha256', SEGREDO).update(c).digest('hex');
const confere = (rec, c) => { const e = Buffer.from(assina(c)); const r = Buffer.from(String(rec ?? '')); return e.length === r.length && timingSafeEqual(e, r); };
createServer((req, res) => {
  let corpo = '';
  req.on('data', (c) => (corpo += c)).on('end', () => {
    const responde = (st, o) => { res.writeHead(st, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
    const u = new URL(req.url, 'http://x');
    if (req.method === 'POST' && u.pathname === '/pedidos') {
      if (!confere(req.headers['x-digitaisbr-assinatura'], corpo)) return responde(401, { erro: 'assinatura inválida' });
      const p = JSON.parse(corpo); pedidos.set(p.ref, { pedido: p, situacao: { situacao: 'RECEBIDO' } });
      console.log('RECEBIDO', p.ref, 'valorParceiro', p.valorParceiro, 'cliente', p.cliente.nome, 'link', p.linkComprador);
      return responde(201, { ok: true });
    }
    const m = u.pathname.match(/^\/pedidos\/([^/]+)$/);
    if (req.method === 'GET' && m) {
      const ref = decodeURIComponent(m[1]);
      if (!confere(req.headers['x-digitaisbr-assinatura'], `${req.headers['x-digitaisbr-momento']}.${ref}`)) return responde(401, { erro: 'assinatura inválida' });
      const r = pedidos.get(ref); console.log('CONSULTA', ref, r?.situacao.situacao);
      return r ? responde(200, r.situacao) : responde(404, { erro: 'pedido desconhecido' });
    }
    // controle do teste (não faz parte do contrato)
    const t = u.pathname.match(/^\/teste\/([^/]+)$/);
    if (req.method === 'PUT' && t) { const r = pedidos.get(decodeURIComponent(t[1])); if (!r) return responde(404, {}); r.situacao = JSON.parse(corpo); return responde(200, r.situacao); }
    responde(404, {});
  });
}).listen(PORTA, () => console.log('parceiro de teste na porta', PORTA));

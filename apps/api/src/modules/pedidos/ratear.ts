/**
 * Divide o desconto do cupom entre os itens, na proporção do valor de cada um.
 * Arredonda o acumulado, e não cada parte: a soma fecha sempre no centavo.
 */
export function ratearDesconto(brutos: number[], desconto: number): number[] {
  const centavos = brutos.map((b) => Math.round(b * 100));
  const total = centavos.reduce((s, c) => s + c, 0);
  const descontar = Math.min(Math.round(desconto * 100), total);
  let acumulado = 0;
  let distribuido = 0;
  return centavos.map((c) => {
    acumulado += c;
    const ate = total ? Math.round((descontar * acumulado) / total) : 0;
    const parte = ate - distribuido;
    distribuido = ate;
    return parte / 100;
  });
}

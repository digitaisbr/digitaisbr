import { ratearDesconto } from './ratear';

describe('ratearDesconto', () => {
  const soma = (l: number[]) => Number(l.reduce((s, v) => s + v, 0).toFixed(2));

  it('fecha no centavo quando a divisão não é exata', () => {
    const r = ratearDesconto([10, 10, 10], 10);
    expect(soma(r)).toBe(10);
    expect(Math.max(...r) - Math.min(...r)).toBeLessThanOrEqual(0.011);
  });

  it('segue a proporção do valor', () => {
    expect(ratearDesconto([300, 100], 40)).toEqual([30, 10]);
  });

  it('nunca desconta mais que o item, nem com cupom de 100% ou maior que a compra', () => {
    const brutos = [89.9, 0.01, 199.9];
    expect(ratearDesconto(brutos, 999)).toEqual(brutos);
  });

  it('sem cupom, não desconta nada', () => {
    expect(ratearDesconto([89.9, 10], 0)).toEqual([0, 0]);
  });
});

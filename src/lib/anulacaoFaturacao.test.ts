import { describe, it, expect, vi } from 'vitest';
import {
  anularCobrancas,
  faturaDeHoje,
  textoMotivoAnulacao,
  viaDoMotivo,
} from './anulacaoFaturacao';

function deps(opts: { fornecedor?: any; localFalha?: string } = {}) {
  const ordem: string[] = [];
  return {
    ordem,
    anularNoFornecedor: vi.fn(async (id: string) => {
      ordem.push(`fornecedor:${id}`);
      return opts.fornecedor ?? { ok: true, numero: '4 67/10' };
    }),
    anularLocal: vi.fn(async (id: string) => {
      ordem.push(`local:${id}`);
      if (opts.localFalha) throw new Error(opts.localFalha);
    }),
  };
}

describe('motivos da anulação', () => {
  it('dados errados e aluguer que não aconteceu anulam; valor, duplicado e cancelado creditam', () => {
    expect(viaDoMotivo('dados_errados')).toBe('anular');
    expect(viaDoMotivo('nao_aconteceu')).toBe('anular');
    expect(viaDoMotivo('valor_errado')).toBe('nota_credito');
    expect(viaDoMotivo('cancelado_depois')).toBe('nota_credito');
  });

  it('o texto leva o detalhe quando há', () => {
    expect(textoMotivoAnulacao('nao_aconteceu')).toBe('O aluguer não chegou a acontecer');
    expect(textoMotivoAnulacao('nao_aconteceu', '  cliente desistiu ')).toBe(
      'O aluguer não chegou a acontecer: cliente desistiu'
    );
  });

  it('só a fatura de hoje (dia de Lisboa) se anula na KeyInvoice', () => {
    const agora = new Date('2026-12-23T15:00:00Z');
    expect(faturaDeHoje('2026-12-23', agora)).toBe(true);
    expect(faturaDeHoje('2026-12-22', agora)).toBe(false);
    expect(faturaDeHoje('2026-12-23T09:30:00+00:00', agora)).toBe(true);
    expect(faturaDeHoje('2026-06-23', agora)).toBe(false);
    expect(faturaDeHoje(null, agora)).toBe(false);
    expect(faturaDeHoje('lixo', agora)).toBe(false);
    // 23:30 UTC no verão já é o dia seguinte em Lisboa.
    expect(faturaDeHoje('2026-07-01T23:30:00Z', new Date('2026-07-02T08:00:00Z'))).toBe(true);
  });
});

describe('anularCobrancas', () => {
  const escolhaAnular = { motivo: 'dados_errados' as const, texto: 'NIF errado' };
  const escolhaNc = { motivo: 'valor_errado' as const, texto: 'Valor errado' };

  it('anular: primeiro na KeyInvoice, depois no WeGest', async () => {
    const d = deps();
    const r = await anularCobrancas([{ id: 'c1', ref: '4 67/10', fiscal: true }], escolhaAnular, d);
    expect(d.ordem).toEqual(['fornecedor:c1', 'local:c1']);
    expect(d.anularNoFornecedor).toHaveBeenCalledWith('c1', 'NIF errado');
    expect(r).toEqual([{ id: 'c1', ref: '4 67/10', estado: 'anulada', noFornecedor: 'anulada' }]);
  });

  it('fatura de outro dia: segue por nota de crédito, com o aviso da KeyInvoice', async () => {
    const aviso =
      'A KeyInvoice só anula faturas do próprio dia: a fatura 4 67/10 (de 04/12/2026) corrige-se por nota de crédito.';
    const d = deps({ fornecedor: { ok: false, soNotaCredito: true, error: aviso } });
    const r = await anularCobrancas([{ id: 'c1', ref: '4 67/10', fiscal: true }], escolhaAnular, d);
    expect(d.ordem).toEqual(['fornecedor:c1', 'local:c1']);
    expect(r).toEqual([{ id: 'c1', ref: '4 67/10', estado: 'por_creditar', aviso }]);
  });

  it('KeyInvoice recusa: nada muda no WeGest e o erro dela chega ao ecrã', async () => {
    const d = deps({
      fornecedor: { ok: false, error: 'A fatura 4 67/10 já tem nota de crédito (7 68/4)…' },
    });
    const r = await anularCobrancas([{ id: 'c1', ref: '4 67/10', fiscal: true }], escolhaAnular, d);
    expect(d.anularLocal).not.toHaveBeenCalled();
    expect(r[0]).toMatchObject({ estado: 'erro', erro: expect.stringContaining('7 68/4') });
  });

  it('anulada na KeyInvoice mas não no WeGest: diz isso e que repetir é seguro', async () => {
    const d = deps({ localFalha: 'sem rede' });
    const r = await anularCobrancas([{ id: 'c1', ref: '4 67/10', fiscal: true }], escolhaAnular, d);
    expect(r[0]).toMatchObject({ estado: 'erro' });
    expect((r[0] as any).erro).toContain('ficou anulada na KeyInvoice');
    expect((r[0] as any).erro).toContain('sem rede');
  });

  it('nota de crédito: anula só no WeGest e devolve-a para a nota de crédito', async () => {
    const d = deps();
    const r = await anularCobrancas([{ id: 'c1', ref: '4 67/10', fiscal: true }], escolhaNc, d);
    expect(d.anularNoFornecedor).not.toHaveBeenCalled();
    expect(d.ordem).toEqual(['local:c1']);
    expect(r[0]).toMatchObject({ estado: 'por_creditar' });
  });

  it('sem documento fiscal: só no WeGest, mesmo sem motivo', async () => {
    const d = deps();
    const r = await anularCobrancas([{ id: 'c1', ref: null, fiscal: false }], null, d);
    expect(d.anularNoFornecedor).not.toHaveBeenCalled();
    expect(r[0]).toMatchObject({ estado: 'anulada', noFornecedor: 'sem_documento' });
  });

  it('com documento fiscal e sem motivo: não anula', async () => {
    const d = deps();
    const r = await anularCobrancas([{ id: 'c1', ref: '4 67/10', fiscal: true }], null, d);
    expect(d.anularLocal).not.toHaveBeenCalled();
    expect(r[0]).toMatchObject({ estado: 'erro' });
  });

  it('uma recusa não trava as outras', async () => {
    const d = deps();
    d.anularNoFornecedor
      .mockResolvedValueOnce({ ok: false, error: 'recusou' })
      .mockResolvedValueOnce({ ok: true, jaAnulada: true });
    const r = await anularCobrancas(
      [
        { id: 'c1', ref: '4 67/1', fiscal: true },
        { id: 'c2', ref: '4 67/2', fiscal: true },
      ],
      escolhaAnular,
      d
    );
    expect(r.map((x) => x.estado)).toEqual(['erro', 'anulada']);
    expect(r[1]).toMatchObject({ noFornecedor: 'ja_anulada' });
    expect(d.anularLocal).toHaveBeenCalledTimes(1);
    expect(d.anularLocal).toHaveBeenCalledWith('c2');
  });
});

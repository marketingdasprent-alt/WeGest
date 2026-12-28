import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { FaturacaoToolbarSection } from './FaturacaoToolbarSection';

function props(over: Partial<Parameters<typeof FaturacaoToolbarSection>[0]> = {}) {
  const d = new Date('2026-11-18T12:00:00');
  return {
    estacoes: [{ id: 'e1', nome: 'Leiria' }],
    estacaoId: 'todas',
    onEstacaoChange: vi.fn(),
    metodo: 'todos',
    onMetodoChange: vi.fn(),
    pesquisa: '',
    onPesquisaChange: vi.fn(),
    docTipo: 'todos',
    docTipoOptions: [{ value: 'fatura', label: 'Fatura', count: 3 }],
    onDocTipoChange: vi.fn(),
    utilizador: 'todos',
    utilizadores: ['Marcia Gil'],
    onUtilizadorChange: vi.fn(),
    periodo: 'semana' as const,
    onPeriodoChange: vi.fn(),
    weekStart: d,
    weekEnd: d,
    selectedWeek: d,
    isCurrentWeek: false,
    onPreviousWeek: vi.fn(),
    onNextWeek: vi.fn(),
    onWeekDayClick: vi.fn(),
    onWeekShortcut: vi.fn(),
    getWeekLabel: () => '16/11 - 22/11/2026',
    weekShortcuts: [],
    weekStartsOn: 1 as const,
    hasFilters: false,
    onLimparFiltros: vi.fn(),
    totalCount: 40,
    TODAS: 'todas',
    TODOS: 'todos',
    ...over,
  };
}

describe('FaturacaoToolbarSection', () => {
  it('mostra a pesquisa e os filtros novos', () => {
    const p = props();
    render(<FaturacaoToolbarSection {...p} />);
    fireEvent.change(screen.getByLabelText('Pesquisar na faturação'), {
      target: { value: '768/48' },
    });
    expect(p.onPesquisaChange).toHaveBeenCalledWith('768/48');
    expect(screen.getByText('Documento:')).toBeTruthy();
    expect(screen.getByText('Utilizador:')).toBeTruthy();
    expect(screen.getByText('Estação:')).toBeTruthy();
    expect(screen.getByText('Método:')).toBeTruthy();
    expect(screen.getByLabelText('Período')).toBeTruthy();
    expect(screen.getByText('16/11 - 22/11/2026')).toBeTruthy();
  });

  it('em "Todas as datas" esconde a navegação por semana', () => {
    render(<FaturacaoToolbarSection {...props({ periodo: 'tudo', hasFilters: true })} />);
    expect(screen.queryByLabelText('Período anterior')).toBeNull();
    expect(screen.getByText(/Limpar filtros/)).toBeTruthy();
  });

  it('muda o período pelos botões', () => {
    const p = props();
    render(<FaturacaoToolbarSection {...p} />);
    fireEvent.click(screen.getByRole('button', { name: 'Mês' }));
    expect(p.onPeriodoChange).toHaveBeenCalledWith('mes');
  });

  it('limpa a pesquisa pelo X', () => {
    const p = props({ pesquisa: 'kaua' });
    render(<FaturacaoToolbarSection {...p} />);
    fireEvent.click(screen.getByLabelText('Limpar pesquisa'));
    expect(p.onPesquisaChange).toHaveBeenCalledWith('');
  });
});

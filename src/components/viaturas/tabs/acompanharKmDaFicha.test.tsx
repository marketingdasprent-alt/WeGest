import { act, renderHook } from '@testing-library/react';
import { useForm } from 'react-hook-form';
import { describe, expect, it } from 'vitest';

import { acompanharKmDaFicha } from './viaturaFormValues';
import type { ViaturaFormData } from './viaturaTabDados.types';

function formulario() {
  const { result } = renderHook(() => {
    const form = useForm<ViaturaFormData>({ defaultValues: { km_atual: '194220' } });
    form.register('km_atual');
    void form.formState.isDirty;
    return form;
  });
  return result;
}

describe('acompanharKmDaFicha', () => {
  it('traz o km corrigido para o formulário, sem o deixar por guardar', () => {
    const form = formulario();
    act(() => acompanharKmDaFicha(form.current, '124581'));
    expect(form.current.getValues('km_atual')).toBe('124581');
    expect(form.current.formState.isDirty).toBe(false);
  });

  it('não apaga o que o utilizador já escreveu', () => {
    const form = formulario();
    act(() => form.current.setValue('km_atual', '130000', { shouldDirty: true }));
    act(() => acompanharKmDaFicha(form.current, '124581'));
    expect(form.current.getValues('km_atual')).toBe('130000');
  });
});

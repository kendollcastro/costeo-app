import { describe, expect, it } from 'vitest';
import { isoDate, toInboxDoc } from './parse.ts';

const row = (change: Record<string, unknown> = {}) => ({
  Fecha: '27/12/2026', Tipo: 'FacturaElectronica', Proveedor: ' Prov Demo S.A. ', 'Cédula proveedor': '3101000001', Clave: '5'.repeat(50),
  'Condición': 'Crédito', 'Plazo (días)': '10', Moneda: 'CRC', Total: 274229.505, Receptor: '3102000000', ...change,
});

describe('facturas del correo', () => {
  it('convierte una fila de la hoja', () => {
    expect(toInboxDoc(row(), '3102000000')).toEqual({
      key: '5'.repeat(50), type: 'factura', date: '2026-12-27', tax_id: '3101000001', vendor: 'Prov Demo S.A.', on_credit: true, days: 10, currency: 'CRC', total: 274229.51,
    });
  });

  it('descarta lo que no sirve o es de otra empresa', () => {
    expect(toInboxDoc(row({ Clave: '123' }), '')).toBeNull();
    expect(toInboxDoc(row({ Total: '' }), '')).toBeNull();
    expect(toInboxDoc(row({ Moneda: 'EUR' }), '')).toBeNull();
    expect(toInboxDoc(row({ Fecha: '31/02/2026' }), '')).toBeNull();
    expect(toInboxDoc(row({ Receptor: '999' }), '3102000000')).toBeNull();
    expect(toInboxDoc(row({ Receptor: '' }), '3102000000')).not.toBeNull();
  });

  it('entiende tiquetes, notas de crédito y fechas ISO', () => {
    expect(toInboxDoc(row({ Tipo: 'NotaCreditoElectronica' }), '')?.type).toBe('nota_credito');
    expect(toInboxDoc(row({ Tipo: 'TiqueteElectronico', 'Condición': 'Contado', 'Plazo (días)': '' }), '')).toMatchObject({ type: 'tiquete', on_credit: false, days: 0 });
    expect(isoDate('2026-12-27T06:00:00.000Z')).toBe('2026-12-27');
  });
});

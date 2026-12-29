import { describe, expect, it } from 'vitest';
import { day, money, printable } from './build';
import { parseInvoice } from './xml';

const KEY = '5'.repeat(50);
const XML = `<?xml version="1.0" encoding="utf-8"?><FacturaElectronica xmlns="https://ejemplo"><Clave>${KEY}</Clave>
<NumeroConsecutivo>00100001010000000042</NumeroConsecutivo><FechaEmision>2026-12-03T10:15:00-06:00</FechaEmision>
<Emisor><Nombre>Verduras &amp; M&#225;s Ficticias</Nombre><Identificacion><Tipo>02</Tipo><Numero>3101000000</Numero></Identificacion></Emisor>
<Receptor><Nombre><![CDATA[Restaurante Demo]]></Nombre><Identificacion><Numero>3102000000</Numero></Identificacion></Receptor>
<CondicionVenta>02</CondicionVenta><DetalleServicio>
<LineaDetalle><Cantidad>2.500</Cantidad><UnidadMedida>kg</UnidadMedida><Detalle>Tomate</Detalle><PrecioUnitario>1000</PrecioUnitario><SubTotal>2500</SubTotal><MontoTotalLinea>2525</MontoTotalLinea></LineaDetalle>
<LineaDetalle><Cantidad>1</Cantidad><Detalle>Cebolla</Detalle><PrecioUnitario>500</PrecioUnitario><SubTotal>500</SubTotal></LineaDetalle></DetalleServicio>
<ResumenFactura><CodigoTipoMoneda><CodigoMoneda>CRC</CodigoMoneda></CodigoTipoMoneda><TotalImpuesto>25</TotalImpuesto><TotalComprobante>3025.00</TotalComprobante></ResumenFactura></FacturaElectronica>`;

describe('factura desde el XML', () => {
  it('lee emisor, receptor, líneas y total', () => {
    const invoice = parseInvoice(XML)!;
    expect(invoice).toMatchObject({
      kind: 'Factura electrónica', key: KEY, number: '00100001010000000042', date: '2026-12-03', seller: 'Verduras & Más Ficticias',
      sellerId: '3101000000', buyer: 'Restaurante Demo', condition: 'Crédito', currency: 'CRC', tax: 25, total: 3025,
    });
    expect(invoice.lines).toEqual([
      { detail: 'Tomate', quantity: '2.5', unit: 'kg', price: 1000, total: 2525 }, { detail: 'Cebolla', quantity: '1', unit: '', price: 500, total: 500 },
    ]);
  });
  it('acepta etiquetas con prefijo', () => {
    expect(parseInvoice(XML.replace(/<(\/?)([A-Z])/g, '<$1fe:$2'))?.total).toBe(3025);
  });
  it('la respuesta de Hacienda no es una factura', () => {
    expect(parseInvoice(`<MensajeHacienda><Clave>${KEY}</Clave></MensajeHacienda>`)).toBeNull();
    expect(parseInvoice('hola')).toBeNull();
  });
});

describe('texto del documento', () => {
  it('no rompe el PDF con ₡ ni emojis', () => {
    expect(printable('₡1.000 ñandú 🐟 “ok” 中')).toBe('CRC 1.000 ñandú  “ok” ');
  });
  it('formatos', () => {
    expect(money(1234567.5, 'CRC')).toBe('CRC 1.234.567,50');
    expect(money(-3, 'USD')).toBe('-USD 3,00');
    expect(day('2026-12-03')).toBe('03/12/2026');
    expect(day('')).toBe('—');
  });
});

import type React from 'react';
import { formatCurrency } from '../../utils/currency';
import type { DiagnosticReport, RecipeAnalysis } from '../../services/diagnostics';

interface Props {
    report: DiagnosticReport;
    currency: 'usd' | 'crc';
}

const themeBlue = '#2563EB';
const borderGray = '#D1D5DB';

const fmtDate = (iso: string): string => {
    try {
        return new Date(iso).toLocaleDateString('es-CR', { year: 'numeric', month: 'long', day: 'numeric' });
    } catch {
        return iso;
    }
};

const statusLabel: Record<RecipeAnalysis['status'], string> = {
    star: 'ESTRELLA',
    plowhorse: 'CABALLO DE TIRO',
    puzzle: 'INCÓGNITA',
    dog: 'PERRO',
};

const statusColor: Record<RecipeAnalysis['status'], string> = {
    star: '#059669',
    plowhorse: '#2563EB',
    puzzle: '#D97706',
    dog: '#DC2626',
};

const RecipeRow: React.FC<{ r: RecipeAnalysis; index: number }> = ({ r, index }) => (
    <tr style={{ backgroundColor: index % 2 === 0 ? '#F9FAFB' : 'white' }}>
        <td style={{ padding: 6, border: `1px solid ${borderGray}` }}>{r.name}</td>
        <td style={{ padding: 6, border: `1px solid ${borderGray}`, textAlign: 'center' }}>
            <span style={{ color: statusColor[r.status], fontWeight: 'bold' }}>{statusLabel[r.status]}</span>
        </td>
        <td style={{ padding: 6, border: `1px solid ${borderGray}`, textAlign: 'center' }}>{r.source === 'real' ? 'REAL' : 'EST.'}</td>
        <td style={{ padding: 6, border: `1px solid ${borderGray}`, textAlign: 'right' }}>{r.foodCost}%</td>
        <td style={{ padding: 6, border: `1px solid ${borderGray}`, textAlign: 'right' }}>{formatCurrency(r.costPerPortion)}</td>
        <td style={{ padding: 6, border: `1px solid ${borderGray}`, textAlign: 'right' }}>{formatCurrency(r.pricePerPortion)}</td>
        <td style={{ padding: 6, border: `1px solid ${borderGray}`, textAlign: 'right' }}>{formatCurrency(r.marginPerPortion)}</td>
        <td style={{ padding: 6, border: `1px solid ${borderGray}`, textAlign: 'right' }}>{r.monthlySales}</td>
        <td style={{ padding: 6, border: `1px solid ${borderGray}`, textAlign: 'right' }}>{formatCurrency(r.monthlyProfit)}</td>
    </tr>
);

const DiagnosticPrintView: React.FC<Props> = ({ report, currency }) => {
    const healthScore = report.avgFoodCost > 0 && report.avgFoodCost <= 35 ? 'SALUDABLE' : report.avgFoodCost <= 40 ? 'EN OBSERVACIÓN' : 'CRÍTICO';
    const healthColor = report.avgFoodCost <= 35 ? '#059669' : report.avgFoodCost <= 40 ? '#D97706' : '#DC2626';

    return (
        <div className="print-only" style={{ fontFamily: 'Arial, sans-serif', color: '#000', padding: 20, maxWidth: '210mm', margin: '0 auto' }}>
            {/* Header */}
            <div style={{ backgroundColor: themeBlue, color: 'white', textAlign: 'center', padding: '16px 0', fontSize: 22, fontWeight: 'bold', marginBottom: 16 }}>
                DIAGNÓSTICO DE RENTABILIDAD
            </div>

            {/* Client + meta */}
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12, marginBottom: 20 }}>
                <tbody>
                    <tr>
                        <td style={{ padding: 6, background: themeBlue, color: 'white', fontWeight: 'bold', width: '25%' }}>RESTAURANTE</td>
                        <td style={{ padding: 6, border: `1px solid ${themeBlue}` }}>{report.clientName}</td>
                        <td style={{ padding: 6, background: themeBlue, color: 'white', fontWeight: 'bold', width: '20%' }}>FECHA</td>
                        <td style={{ padding: 6, border: `1px solid ${themeBlue}` }}>{fmtDate(report.generatedAt)}</td>
                    </tr>
                    <tr>
                        <td style={{ padding: 6, background: themeBlue, color: 'white', fontWeight: 'bold' }}>MONEDA</td>
                        <td style={{ padding: 6, border: `1px solid ${themeBlue}` }}>{currency === 'crc' ? 'CRC — Costa Rica' : 'USD'}</td>
                        <td style={{ padding: 6, background: themeBlue, color: 'white', fontWeight: 'bold' }}>HERRAMIENTA</td>
                        <td style={{ padding: 6, border: `1px solid ${themeBlue}` }}>SiwaFood</td>
                    </tr>
                </tbody>
            </table>

            {/* Health summary */}
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12, marginBottom: 20 }}>
                <tbody>
                    <tr>
                        <td style={{ padding: 8, background: '#EFF6FF', border: `1px solid ${borderGray}`, fontWeight: 'bold', textAlign: 'center' }}>
                            ESTADO DE SALUD: <span style={{ color: healthColor }}>{healthScore}</span>
                        </td>
                        <td style={{ padding: 8, background: '#EFF6FF', border: `1px solid ${borderGray}`, textAlign: 'center' }}>
                            FOOD COST PROMEDIO: <b>{report.avgFoodCost}%</b>
                        </td>
                        <td style={{ padding: 8, background: '#EFF6FF', border: `1px solid ${borderGray}`, textAlign: 'center' }}>
                            MARGEN PROMEDIO: <b>{report.avgMargin}%</b>
                        </td>
                    </tr>
                </tbody>
            </table>

            {/* KPI row */}
            <div style={{ display: 'flex', gap: 16, marginBottom: 20 }}>
                {[
                    { label: 'INGREDIENTES', value: String(report.ingredientCount) },
                    { label: 'RECETAS EN MENÚ', value: String(report.recipeCount) },
                    { label: 'ALERTAS DE STOCK BAJO', value: String(report.lowStockCount) },
                    { label: 'VALOR DE INVENTARIO', value: formatCurrency(report.inventoryValue) },
                ].map(kpi => (
                    <div key={kpi.label} style={{ flex: 1, border: `1px solid ${borderGray}`, borderRadius: 10, padding: '12px 8px', textAlign: 'center' }}>
                        <div style={{ fontSize: 18, fontWeight: 'bold', color: themeBlue }}>{kpi.value}</div>
                        <div style={{ fontSize: 10, color: '#6B7280', marginTop: 4 }}>{kpi.label}</div>
                    </div>
                ))}
            </div>

            {/* Best / worst */}
            {(report.bestRecipe || report.worstRecipe) && (
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12, marginBottom: 20 }}>
                    <tbody>
                        {report.bestRecipe && (
                            <tr>
                                <td style={{ padding: 6, background: '#059669', color: 'white', fontWeight: 'bold', width: '30%' }}>PLATO MÁS RENTABLE</td>
                                <td style={{ padding: 6, border: `1px solid ${borderGray}` }}>{report.bestRecipe.name}</td>
                                <td style={{ padding: 6, border: `1px solid ${borderGray}`, textAlign: 'right' }}>
                                    {formatCurrency(report.bestRecipe.monthlyProfit)}/mes
                                </td>
                            </tr>
                        )}
                        {report.worstRecipe && (
                            <tr>
                                <td style={{ padding: 6, background: '#DC2626', color: 'white', fontWeight: 'bold', width: '30%' }}>PLATO MENOS RENTABLE</td>
                                <td style={{ padding: 6, border: `1px solid ${borderGray}` }}>{report.worstRecipe.name}</td>
                                <td style={{ padding: 6, border: `1px solid ${borderGray}`, textAlign: 'right' }}>
                                    {formatCurrency(report.worstRecipe.monthlyProfit)}/mes
                                </td>
                            </tr>
                        )}
                    </tbody>
                </table>
            )}

            {/* Low stock */}
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12, marginBottom: 20 }}>
                <tbody>
                    <tr>
                        <td colSpan={3} style={{ background: themeBlue, color: 'white', padding: 8, fontWeight: 'bold' }}>
                            ALERTAS DE STOCK BAJO ({report.lowStockCount})
                        </td>
                    </tr>
                </tbody>
                {report.lowStockItems.length > 0 && (
                    <>
                        <thead>
                            <tr style={{ background: '#EFF6FF' }}>
                                <th style={{ padding: 6, border: `1px solid ${borderGray}`, textAlign: 'left' }}>Ingrediente</th>
                                <th style={{ padding: 6, border: `1px solid ${borderGray}`, textAlign: 'right' }}>Stock actual</th>
                                <th style={{ padding: 6, border: `1px solid ${borderGray}`, textAlign: 'right' }}>Stock mínimo</th>
                            </tr>
                        </thead>
                        <tbody>
                            {report.lowStockItems.slice(0, 10).map((item, i) => (
                                <tr key={i} style={{ backgroundColor: i % 2 === 0 ? '#F9FAFB' : 'white' }}>
                                    <td style={{ padding: 6, border: `1px solid ${borderGray}` }}>{item.name}</td>
                                    <td style={{ padding: 6, border: `1px solid ${borderGray}`, textAlign: 'right' }}>{item.stock}</td>
                                    <td style={{ padding: 6, border: `1px solid ${borderGray}`, textAlign: 'right' }}>{item.min_stock}</td>
                                </tr>
                            ))}
                        </tbody>
                    </>
                )}
            </table>

            {/* Recipe matrix */}
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 11, marginBottom: 20 }}>
                <tbody>
                    <tr>
                        <td colSpan={9} style={{ background: themeBlue, color: 'white', padding: 8, fontWeight: 'bold' }}>
                            MATRIZ DE RENTABILIDAD DEL MENÚ ({report.recipes.length})
                        </td>
                    </tr>
                </tbody>
                <thead>
                    <tr style={{ background: '#EFF6FF' }}>
                        <th style={{ padding: 6, border: `1px solid ${borderGray}`, textAlign: 'left' }}>Plato</th>
                        <th style={{ padding: 6, border: `1px solid ${borderGray}`, textAlign: 'left' }}>Categoría</th>
                        <th style={{ padding: 6, border: `1px solid ${borderGray}`, textAlign: 'center' }}>Fuente</th>
                        <th style={{ padding: 6, border: `1px solid ${borderGray}`, textAlign: 'right' }}>Food cost</th>
                        <th style={{ padding: 6, border: `1px solid ${borderGray}`, textAlign: 'right' }}>Costo</th>
                        <th style={{ padding: 6, border: `1px solid ${borderGray}`, textAlign: 'right' }}>Precio</th>
                        <th style={{ padding: 6, border: `1px solid ${borderGray}`, textAlign: 'right' }}>Margen</th>
                        <th style={{ padding: 6, border: `1px solid ${borderGray}`, textAlign: 'right' }}>Ventas/mes</th>
                        <th style={{ padding: 6, border: `1px solid ${borderGray}`, textAlign: 'right' }}>Utilidad/mes</th>
                    </tr>
                </thead>
                <tbody>
                    {report.recipes.map((r, i) => <RecipeRow key={r.id} r={r} index={i} />)}
                </tbody>
            </table>

            <div style={{ fontSize: 10, color: '#6B7280', textAlign: 'center', marginTop: 24 }}>
                Reporte generado con SiwaFood — Analítica de costos para restaurantes
            </div>
        </div>
    );
};

export default DiagnosticPrintView;

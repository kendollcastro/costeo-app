import type React from 'react';
import type { Ingredient } from '../../types';
import { formatCurrency } from '../../utils/currency';

interface RecipeFormValues {
    name?: string;
    tax_percent?: number;
    instructions?: string[];
    description?: string;
    image_url?: string;
    allergens?: string[];
    items?: {
        ingredient_id?: string;
        quantity?: number;
        unit?: string;
    }[];
}

interface RecipeStats {
    suggestedGrossPrice: number;
    suggestedNetPrice: number;
    costPerPortion: number;
    actualMargin: number;
    targetPercent: number;
    batchCost: number;
}

interface Props {
    recipe: RecipeFormValues;
    ingredients: Ingredient[];
    stats: RecipeStats;
}

const RecipePrintView: React.FC<Props> = ({ recipe, ingredients, stats }) => {
    // Enrich items with ingredient data
    const items = (recipe.items || []).map((item) => {
        const ing = ingredients.find(i => i.id === item.ingredient_id);
        const cost = ing ? (ing.price * (item.quantity || 0)) / (ing.yield_percent / 100) : 0;
        return { ...item, ingredient: ing, cost, unitPrice: ing?.price || 0 };
    });

    const themeBlue = '#2c4a7c';
    const borderGray = '#ccc';

    const profitShare = stats.suggestedNetPrice ? ((stats.suggestedNetPrice - stats.costPerPortion) / stats.suggestedNetPrice) * 100 : 0;
    const costShare = 100 - profitShare;

    return (
        <div className="print-only" style={{ fontFamily: 'Arial, sans-serif', color: '#000', padding: 20, maxWidth: '210mm', margin: '0 auto' }}>

            {/* 1. Header Title */}
            <div style={{ backgroundColor: themeBlue, color: 'white', textAlign: 'center', padding: '12px 0', fontSize: 24, fontWeight: 'bold', marginBottom: 20 }}>
                {recipe.name || 'NOMBRE DE LA RECETA'}
            </div>

            {/* 2. Top Section: Financials & Chart */}
            <div style={{ display: 'flex', gap: 20, marginBottom: 20, height: 180 }}>
                {/* Financial Table */}
                <div style={{ flex: 1 }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                        <tbody>
                            <tr>
                                <td style={{ background: themeBlue, color: 'white', padding: '6px', fontWeight: 'bold', width: '60%' }}>PRECIO DE VENTA AL PÚBLICO</td>
                                <td style={{ border: `1px solid ${themeBlue}`, textAlign: 'right', padding: '6px' }}>{formatCurrency(stats.suggestedGrossPrice)}</td>
                            </tr>
                            <tr>
                                <td style={{ background: themeBlue, color: 'white', padding: '6px', fontWeight: 'bold' }}>IMPUESTOS %</td>
                                <td style={{ border: `1px solid ${themeBlue}`, textAlign: 'right', padding: '6px' }}>{recipe.tax_percent || 13}%</td>
                            </tr>
                            <tr style={{ height: 10 }}></tr>
                            <tr>
                                <td style={{ background: themeBlue, color: 'white', padding: '6px', fontWeight: 'bold' }}>PRECIO DE VENTA NETO</td>
                                <td style={{ border: `1px solid ${themeBlue}`, textAlign: 'right', padding: '6px' }}>{formatCurrency(stats.suggestedNetPrice)}</td>
                            </tr>
                            <tr style={{ height: 10 }}></tr>
                            <tr>
                                <td style={{ background: themeBlue, color: 'white', padding: '6px', fontWeight: 'bold' }}>COSTO TOTAL DE LA RECETA</td>
                                <td style={{ border: `1px solid ${themeBlue}`, textAlign: 'right', padding: '6px' }}>{formatCurrency(stats.costPerPortion)}</td>
                            </tr>
                            <tr>
                                <td style={{ background: themeBlue, color: 'white', padding: '6px', fontWeight: 'bold' }}>% COSTO DE LA RECETA</td>
                                <td style={{ border: `1px solid ${themeBlue}`, textAlign: 'right', padding: '6px' }}>{stats.targetPercent}%</td>
                            </tr>
                            <tr>
                                <td style={{ background: themeBlue, color: 'white', padding: '6px', fontWeight: 'bold' }}>MARGEN DE BENEFICIO NETO</td>
                                <td style={{ border: `1px solid ${themeBlue}`, textAlign: 'right', padding: '6px' }}>{formatCurrency(stats.actualMargin)}</td>
                            </tr>
                        </tbody>
                    </table>
                </div>

                {/* Pie Chart */}
                <div style={{ flex: 1, border: '1px solid #ccc', borderRadius: 12, display: 'flex', alignItems: 'center', justifyContent: 'center', position: 'relative' }}>
                    <div style={{
                        width: 120,
                        height: 120,
                        borderRadius: '50%',
                        background: `conic-gradient(#ffe4d1 0% ${costShare}%, #6b86b5 ${costShare}% 100%)`
                    }}></div>
                    {/* Legend */}
                    <div style={{ position: 'absolute', right: 20, top: '50%', transform: 'translateY(-50%)', fontSize: 10 }}>
                        <div style={{ display: 'flex', alignItems: 'center', marginBottom: 4 }}>
                            <div style={{ width: 10, height: 10, background: '#ffe4d1', marginRight: 4 }}></div>
                            <span>Costo ({Math.round(costShare)}%)</span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center' }}>
                            <div style={{ width: 10, height: 10, background: '#6b86b5', marginRight: 4 }}></div>
                            <span>Margen ({Math.round(profitShare)}%)</span>
                        </div>
                    </div>
                </div>
            </div>

            {/* 3. Ingredients Table */}
            <div style={{ marginBottom: 20 }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                    <thead>
                        <tr style={{ background: themeBlue, color: 'white' }}>
                            <th style={{ padding: '8px', textAlign: 'left', border: `1px solid ${themeBlue}` }}>Nombre del producto</th>
                            <th style={{ padding: '8px', textAlign: 'center', border: `1px solid ${themeBlue}` }}>Cantidad ({recipe.items?.[0]?.unit || 'g'})</th>
                            <th style={{ padding: '8px', textAlign: 'right', border: `1px solid ${themeBlue}` }}>Coste Unit</th>
                            <th style={{ padding: '8px', textAlign: 'right', border: `1px solid ${themeBlue}` }}>Coste Total</th>
                        </tr>
                    </thead>
                    <tbody>
                        {items.map((item, idx: number) => (
                            <tr key={idx} style={{ backgroundColor: idx % 2 === 0 ? '#eef2f9' : 'white' }}>
                                <td style={{ padding: '6px', border: `1px solid ${borderGray}` }}>{item.ingredient?.name || '-'}</td>
                                <td style={{ padding: '6px', textAlign: 'center', border: `1px solid ${borderGray}` }}>{item.quantity}</td>
                                <td style={{ padding: '6px', textAlign: 'right', border: `1px solid ${borderGray}` }}>{formatCurrency(item.unitPrice)}</td>
                                <td style={{ padding: '6px', textAlign: 'right', border: `1px solid ${borderGray}` }}>{formatCurrency(item.cost)}</td>
                            </tr>
                        ))}
                    </tbody>
                    <tfoot>
                        <tr style={{ background: themeBlue, color: 'white' }}>
                            <td colSpan={3} style={{ padding: '8px', textAlign: 'right', fontWeight: 'bold' }}>COSTE TOTAL RECETA (BATCH)</td>
                            <td style={{ padding: '8px', textAlign: 'right', fontWeight: 'bold' }}>{formatCurrency(stats.batchCost)}</td>
                        </tr>
                    </tfoot>
                </table>
            </div>

            {/* 4. Preparation & Image */}
            <div style={{ border: '1px solid #ccc', padding: 10, display: 'flex', gap: 20 }}>
                {/* Preparation Text */}
                <div style={{ flex: 1, fontSize: 12 }}>
                    <div style={{ fontWeight: 'bold', textDecoration: 'underline', marginBottom: 8 }}>Preparación:</div>
                    <div style={{ whiteSpace: 'pre-wrap', lineHeight: 1.5 }}>
                        {recipe.instructions && recipe.instructions.length > 0
                            ? recipe.instructions.map((step: string) => `- ${step}\n`).join('')
                            : recipe.description || 'No instructions provided.'}
                    </div>
                </div>

                {/* Image & Allergens */}
                <div style={{ width: 300, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                    <div style={{
                        width: '100%',
                        height: 200,
                        backgroundColor: '#eee',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        overflow: 'hidden',
                        marginBottom: 10
                    }}>
                        {/* Placeholder or Recipe Image if available */}
                        <img
                            src={recipe.image_url || "https://images.unsplash.com/photo-1540189549336-e6e99c3679fe?ixlib=rb-1.2.1&auto=format&fit=crop&w=600&q=80"}
                            alt="Dish"
                            style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                        />
                    </div>
                    <div style={{ fontSize: 12, fontWeight: 'bold' }}>
                        Alérgenos: <span style={{ fontWeight: 'normal' }}>{(recipe.allergens || []).join(', ') || 'Ninguno'}</span>
                    </div>
                </div>
            </div>

        </div>
    );
};

export default RecipePrintView;

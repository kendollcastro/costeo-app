import React from 'react';
import { Button, Tag, Typography } from 'antd';
import { MoreOutlined } from '@ant-design/icons';
import { useLanguage } from '../../contexts/LanguageContext';
import { formatQtyNumber, qtyState } from '../../domain/conteo/qty';
import type { CountProduct } from '../../types';

const { Text } = Typography;

export interface ProductRowProps {
    product: CountProduct;
    qty: number | null;
    /** Comentario de ESTE conteo (stock_count_notes). */
    note: string;
    language: 'en' | 'es';
    /** Pantalla angosta (celular): la fila se apila. */
    narrow?: boolean;
    onMinus: () => void;
    onPlus: () => void;
    onOpenPad: () => void;
    onNoHay: () => void;
    onOptions: () => void;
}

const ProductRowBase: React.FC<ProductRowProps> = ({
    product, qty, note, language, narrow, onMinus, onPlus, onOpenPad, onNoHay, onOptions,
}) => {
    const { t } = useLanguage();
    const state = qtyState(qty, product.min_qty, product.max_qty);
    const hasRange = product.min_qty !== null || product.max_qty !== null;
    const color = state === 'low' ? '#C81E1E' : state === 'high' ? '#A84B00' : state === 'empty' ? '#697386' : '#111827';
    const borderColor = state === 'low' ? '#C81E1E' : state === 'high' ? '#A84B00' : state === 'normal' ? '#0F7A43' : '#E3E7ED';

    const range = hasRange
        ? `${t('stock.row.min')} ${product.min_qty === null ? '—' : formatQtyNumber(product.min_qty, language)} · ${t('stock.row.max')} ${product.max_qty === null ? '—' : formatQtyNumber(product.max_qty, language)}`
        : '';

    return (
        <div
            style={{
                background: '#fff', border: '1px solid #E3E7ED', borderLeft: `4px solid ${borderColor}`,
                borderRadius: 12, padding: '10px 12px 10px 11px', marginBottom: 8,
                display: 'grid', gridTemplateColumns: narrow ? '1fr' : 'minmax(0,1fr) auto', gap: '6px 14px', alignItems: 'center',
            }}
        >
            <div>
                <div style={{ fontSize: 18, fontWeight: 600 }}>{product.name}</div>
                <div style={{ color: '#5B6472', fontSize: 14 }}>
                    {product.count_unit}
                    {product.note ? ` · ${product.note}` : ''}
                    {range && (
                        <div>
                            {range}
                            {state === 'low' && <Tag style={{ fontSize: 14, fontWeight: 600, margin: '0 0 0 6px', color: '#C81E1E', background: '#FDECEC', borderColor: '#FDECEC' }}>{t('stock.row.needOrder')}</Tag>}
                            {state === 'high' && <Tag style={{ fontSize: 14, fontWeight: 600, margin: '0 0 0 6px', color: '#A84B00', background: '#FFF3E2', borderColor: '#FFF3E2' }}>{t('stock.row.overMax')}</Tag>}
                        </div>
                    )}
                </div>
            </div>

            <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap', justifyContent: narrow ? 'flex-start' : 'flex-end' }}>
                <div style={{ display: 'flex', gap: 6 }}>
                    <Button
                        style={{ width: 56, minHeight: 56, fontSize: 26, padding: 0 }}
                        aria-label={`- ${product.name}`}
                        onClick={onMinus}
                        disabled={qty === null || qty <= 0}
                    >
                        −
                    </Button>
                    <Button
                        style={{ width: 104, minHeight: 56, padding: 0, fontSize: qty === null ? 16 : 24, fontWeight: qty === null ? 500 : 700, color, fontVariantNumeric: 'tabular-nums' }}
                        aria-label={`${product.name}: ${qty === null ? t('stock.uncounted') : formatQtyNumber(qty, language)}`}
                        onClick={onOpenPad}
                    >
                        {qty === null ? t('stock.uncounted') : formatQtyNumber(qty, language)}
                    </Button>
                    <Button
                        style={{ width: 56, minHeight: 56, fontSize: 26, padding: 0 }}
                        aria-label={`+ ${product.name}`}
                        onClick={onPlus}
                    >
                        +
                    </Button>
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                    <Button style={{ minHeight: 56 }} onClick={onNoHay}>{t('stock.noItem')}</Button>
                    <Button
                        style={{ width: 52, minHeight: 56, padding: 0, fontSize: 22 }}
                        aria-label={`${t('stock.row.options')} ${product.name}`}
                        onClick={onOptions}
                    >
                        <MoreOutlined />
                    </Button>
                </div>
            </div>

            {note && (
                <div style={{ gridColumn: '1 / -1', background: '#FFF3E2', color: '#7A3B00', borderRadius: 8, padding: '6px 10px', fontSize: 15 }}>
                    <Text style={{ fontSize: 15, color: '#7A3B00' }}>{note}</Text>
                </div>
            )}
        </div>
    );
};

const ProductRow = React.memo(ProductRowBase);
export default ProductRow;

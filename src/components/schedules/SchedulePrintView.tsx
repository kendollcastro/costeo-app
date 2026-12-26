import React from 'react';
import type { Employee } from '../../types';
import { useLanguage } from '../../contexts/LanguageContext';
import { isEmptyShift, isFixedShiftState, sumShiftHours } from '../../domain/personal/hours';
import { SHIFT_BAND_COLORS, SHIFT_BAND_LEGEND, shiftBand } from '../../domain/personal/shiftBands';
import { addDays, formatDayName, parseISODate, weekDates } from '../../domain/personal/week';
import { areaLabel, employeeDisplayName } from '../../utils/personal';
import type { TranslationKey } from '../../i18n/translations';

interface Props {
    clientName: string;
    area: string;
    weekStart: string;
    employees: Employee[];
    entries: Record<string, string>;
    madeBy: string;
    approvedBy?: string;
    publishedAt?: string | null;
}

const DARK_GREEN = '#1F3A2E';
const GREEN = '#3E6B57';
const LINE = '1px solid #9CA3AF';

const cell: React.CSSProperties = { border: LINE, padding: '9px 4px', textAlign: 'center' };
const headCell: React.CSSProperties = { ...cell, background: GREEN, color: '#FFFFFF', fontWeight: 700, padding: '8px 4px' };
const dateCell: React.CSSProperties = { ...cell, background: '#DCE9F5', padding: '4px' };

const dayMonth = (isoDate: string): string => {
    const date = parseISODate(isoDate);
    return `${String(date.getDate()).padStart(2, '0')}/${String(date.getMonth() + 1).padStart(2, '0')}`;
};

/** Horario impreso con los mismos colores y leyenda que la hoja de Origen. */
const SchedulePrintView: React.FC<Props> = ({
    clientName,
    area,
    weekStart,
    employees,
    entries,
    madeBy,
    approvedBy = '',
    publishedAt,
}) => {
    const { t, language } = useLanguage();
    const locale = language === 'en' ? 'en-US' : 'es-CR';
    const days = weekDates(weekStart);

    const shiftText = (rawLabel: string): string => {
        if (isEmptyShift(rawLabel)) return '';
        if (!isFixedShiftState(rawLabel)) return rawLabel;
        const state = rawLabel.trim().toUpperCase();
        if (state === 'LIBRE') return t('schedules.libre').toUpperCase();
        return t(`schedules.state.${state.toLowerCase()}` as TranslationKey);
    };

    return (
        <div className="print-only schedule-print" style={{ fontFamily: 'Arial, sans-serif', color: '#000' }}>
            <div
                style={{
                    background: DARK_GREEN,
                    color: '#FFFFFF',
                    textAlign: 'center',
                    fontSize: 22,
                    fontWeight: 700,
                    padding: '10px 8px',
                    textTransform: 'uppercase',
                }}
            >
                {t('schedules.print.title')} {areaLabel(area, t)} · {clientName}
            </div>
            <div style={{ color: GREEN, textAlign: 'center', fontSize: 15, fontWeight: 700, margin: '8px 0 12px' }}>
                {t('schedules.week')}: {dayMonth(weekStart)} – {dayMonth(addDays(weekStart, 6))}
            </div>

            <table style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed', fontSize: 14 }}>
                <colgroup>
                    <col style={{ width: '16%' }} />
                    {days.map(day => <col key={day} />)}
                    <col style={{ width: '8%' }} />
                </colgroup>
                <thead>
                    <tr style={{ textTransform: 'uppercase', fontSize: 12 }}>
                        <th style={headCell}>{t('schedules.employee')}</th>
                        {days.map(day => <th key={day} style={headCell}>{formatDayName(day, locale)}</th>)}
                        <th style={headCell}>{t('schedules.hours')}</th>
                    </tr>
                    <tr style={{ fontSize: 12 }}>
                        <td style={dateCell} />
                        {days.map(day => <td key={day} style={dateCell}>{dayMonth(day)}</td>)}
                        <td style={dateCell} />
                    </tr>
                </thead>
                <tbody>
                    {employees.map(employee => (
                        <tr key={employee.id} style={{ breakInside: 'avoid' }}>
                            <td style={{ ...cell, textAlign: 'left', paddingLeft: 10, fontWeight: 700 }}>
                                {employeeDisplayName(employee)}
                            </td>
                            {days.map(day => {
                                const rawLabel = entries[`${employee.id}|${day}`] ?? '';
                                return (
                                    <td key={day} style={{ ...cell, background: SHIFT_BAND_COLORS[shiftBand(rawLabel, area)] }}>
                                        {shiftText(rawLabel)}
                                    </td>
                                );
                            })}
                            <td style={{ ...cell, background: '#F3F3F3', fontWeight: 700 }}>
                                {sumShiftHours(days.map(day => entries[`${employee.id}|${day}`]), area)}
                            </td>
                        </tr>
                    ))}
                    {employees.length === 0 && (
                        <tr>
                            <td colSpan={9} style={{ ...cell, padding: 12 }}>{t('schedules.empty')}</td>
                        </tr>
                    )}
                </tbody>
            </table>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 14, fontSize: 11 }}>
                {SHIFT_BAND_LEGEND.map(band => (
                    <span key={band} style={{ background: SHIFT_BAND_COLORS[band], border: LINE, padding: '4px 10px' }}>
                        {t(`schedules.print.band.${band}` as TranslationKey)}
                    </span>
                ))}
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 24, fontSize: 13, marginTop: 28 }}>
                <div>{t('schedules.print.madeBy')}: {madeBy || '____________________'}</div>
                <div>{t('schedules.print.approvedBy')}: {approvedBy || '____________________'}</div>
            </div>
            {publishedAt && (
                <div style={{ fontSize: 10, marginTop: 10, color: '#4B5563' }}>
                    {t('schedules.publishedAt')}: {publishedAt}
                </div>
            )}
        </div>
    );
};

export default SchedulePrintView;

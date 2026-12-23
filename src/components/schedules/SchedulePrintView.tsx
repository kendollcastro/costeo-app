import React from 'react';
import type { Employee } from '../../types';
import { useLanguage } from '../../contexts/LanguageContext';
import { isLibre, LIBRE } from '../../domain/personal/constants';
import { formatDayShort, formatWeekRange, weekDates } from '../../domain/personal/week';
import { areaLabel, employeeDisplayName } from '../../utils/personal';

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

    return (
        <div
            className="print-only"
            style={{
                fontFamily: 'Arial, sans-serif',
                color: '#000',
                padding: 20,
                maxWidth: '297mm',
                margin: '0 auto',
            }}
        >
            <div style={{ textAlign: 'center', marginBottom: 16 }}>
                <div style={{ fontSize: 22, fontWeight: 700 }}>{clientName}</div>
                <div style={{ fontSize: 16, fontWeight: 600, marginTop: 4 }}>
                    {t('schedules.print.title')} · {areaLabel(area, t)}
                </div>
                <div style={{ fontSize: 13, marginTop: 4 }}>
                    {t('schedules.week')}: {formatWeekRange(weekStart, locale)}
                </div>
            </div>

            <div
                style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    gap: 24,
                    fontSize: 13,
                    marginBottom: 12,
                }}
            >
                <div>
                    {t('schedules.print.madeBy')}: {madeBy || '____________________'}
                </div>
                <div>
                    {t('schedules.print.approvedBy')}: {approvedBy || '____________________'}
                </div>
            </div>

            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                <thead>
                    <tr>
                        <th
                            style={{
                                border: '1px solid #000',
                                padding: '6px 8px',
                                textAlign: 'left',
                                width: 190,
                            }}
                        >
                            {t('schedules.employee')}
                        </th>
                        {days.map(day => (
                            <th
                                key={day}
                                style={{
                                    border: '1px solid #000',
                                    padding: '6px 4px',
                                    textAlign: 'center',
                                }}
                            >
                                {formatDayShort(day, locale)}
                            </th>
                        ))}
                    </tr>
                </thead>
                <tbody>
                    {employees.map(employee => (
                        <tr key={employee.id}>
                            <td style={{ border: '1px solid #000', padding: '6px 8px' }}>
                                <div style={{ fontWeight: 600 }}>{employeeDisplayName(employee)}</div>
                                {employee.position && (
                                    <div style={{ fontSize: 10, color: '#333' }}>{employee.position}</div>
                                )}
                            </td>
                            {days.map(day => {
                                const label = entries[`${employee.id}|${day}`] || LIBRE;
                                return (
                                    <td
                                        key={day}
                                        style={{
                                            border: '1px solid #000',
                                            padding: '6px 4px',
                                            textAlign: 'center',
                                            color: isLibre(label) ? '#555' : '#000',
                                            fontWeight: isLibre(label) ? 400 : 600,
                                        }}
                                    >
                                        {isLibre(label) ? t('schedules.libre') : label}
                                    </td>
                                );
                            })}
                        </tr>
                    ))}
                    {employees.length === 0 && (
                        <tr>
                            <td
                                colSpan={8}
                                style={{ border: '1px solid #000', padding: 12, textAlign: 'center' }}
                            >
                                {t('schedules.empty')}
                            </td>
                        </tr>
                    )}
                </tbody>
            </table>

            {publishedAt && (
                <div style={{ fontSize: 11, marginTop: 10, color: '#333' }}>
                    {t('schedules.publishedAt')}: {publishedAt}
                </div>
            )}
        </div>
    );
};

export default SchedulePrintView;

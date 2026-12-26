import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
    Button,
    Card,
    Empty,
    Input,
    Space,
    Table,
    Typography,
    message,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import {
    FileDoneOutlined,
    PrinterOutlined,
    ReloadOutlined,
} from '@ant-design/icons';
import { useClient } from '../contexts/ClientContext';
import { useLanguage } from '../contexts/LanguageContext';
import type { Employee, EmployeeSalary, PayrollConfig } from '../types';
import { getEmployees, getSalaries } from '../services/personal';
import { getPayrollConfigs } from '../services/payroll';
import { resolvePayrollConfigAt } from '../domain/planilla/config';
import { calcularCcssMensual } from '../domain/planilla/ccss';
import { resolveSalaryAt } from '../domain/personal/salary';
import {
    employeeDisplayName,
    formatDateLabel,
    formatMoney,
} from '../utils/personal';
import { formatRatePercent, formatTranslation } from '../utils/planilla';
import { round2 } from '../utils/currency';

const { Title, Text } = Typography;

interface CcssRow {
    employee: Employee;
    name: string;
    reported_monthly: number;
    employee_amount: number;
    employer_amount: number;
}

const cell: React.CSSProperties = {
    border: '1px solid #000',
    padding: '4px 6px',
    fontSize: 12,
};
const numCell: React.CSSProperties = { ...cell, textAlign: 'right', whiteSpace: 'nowrap' };

const defaultMonth = (): string => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
};

const CcssReport: React.FC = () => {
    const { activeClient } = useClient();
    const { t, language } = useLanguage();

    const clientId = activeClient?.id ?? '';
    const currency = activeClient?.currency ?? 'crc';

    const [month, setMonth] = useState<string>(defaultMonth);
    const [employees, setEmployees] = useState<Employee[]>([]);
    const [salariesByEmployee, setSalariesByEmployee] = useState<Record<string, EmployeeSalary[]>>({});
    const [configs, setConfigs] = useState<PayrollConfig[]>([]);
    const [loading, setLoading] = useState(true);

    const load = useCallback(async (options?: { silent?: boolean }) => {
        if (!clientId) {
            setLoading(false);
            return;
        }
        if (!options?.silent) setLoading(true);
        try {
            const [configRows, employeeRows] = await Promise.all([
                getPayrollConfigs(clientId),
                getEmployees(clientId),
            ]);
            const salaryPairs = await Promise.all(
                employeeRows.map(async employee => {
                    const rows = await getSalaries(employee.id);
                    return [employee.id, rows] as const;
                })
            );
            const salaryMap: Record<string, EmployeeSalary[]> = {};
            for (const [employeeId, rows] of salaryPairs) {
                salaryMap[employeeId] = rows;
            }
            setConfigs(configRows);
            setEmployees(employeeRows);
            setSalariesByEmployee(salaryMap);
        } catch (error) {
            console.error(error);
            message.error(t('ccss.loadFail'));
        } finally {
            setLoading(false);
        }
    }, [clientId, t]);

    useEffect(() => {
        void load();
    }, [load]);

    const monthStart = `${month || defaultMonth()}-01`;

    const config = useMemo(
        () => resolvePayrollConfigAt(configs, monthStart),
        [configs, monthStart]
    );

    const rows = useMemo<CcssRow[]>(() => {
        const eligible: Array<{ employee: Employee; name: string; salary: EmployeeSalary }> = [];
        for (const employee of employees) {
            if (employee.pay_type === 'professional') continue;
            const salary = resolveSalaryAt(salariesByEmployee[employee.id] ?? [], monthStart);
            if (!salary || salary.ccss_reported_monthly <= 0) continue;
            eligible.push({ employee, name: employeeDisplayName(employee), salary });
        }
        const summary = calcularCcssMensual(
            eligible.map(item => ({
                employee_id: item.employee.id,
                name: item.name,
                reported_monthly: item.salary.ccss_reported_monthly,
            })),
            {
                ccss_employee_rate: config.ccss_employee_rate,
                ccss_employer_rate: config.ccss_employer_rate,
            }
        );
        const employeeById = new Map(eligible.map(item => [item.employee.id, item.employee]));
        return summary.lineas
            .map(line => {
                const employee = employeeById.get(line.employee_id);
                if (!employee) return null;
                return {
                    employee,
                    name: line.name ?? employeeDisplayName(employee),
                    reported_monthly: line.reported_monthly,
                    employee_amount: line.employee_amount,
                    employer_amount: line.employer_amount,
                };
            })
            .filter((row): row is CcssRow => Boolean(row))
            .sort((a, b) => a.name.localeCompare(b.name));
    }, [employees, salariesByEmployee, monthStart, config]);

    const totals = useMemo(() => rows.reduce(
        (acc, row) => ({
            reported: round2(acc.reported + row.reported_monthly),
            employee: round2(acc.employee + row.employee_amount),
            employer: round2(acc.employer + row.employer_amount),
        }),
        { reported: 0, employee: 0, employer: 0 }
    ), [rows]);

    const employeeRate = formatRatePercent(config.ccss_employee_rate, language);
    const employerRate = formatRatePercent(config.ccss_employer_rate, language);
    const money = (value: number): string => formatMoney(value, currency, language);

    const columns: ColumnsType<CcssRow> = [
        {
            title: t('ccss.col.employee'),
            key: 'employee',
            render: (_, row) => (
                <div>
                    <Text strong>{row.name}</Text>
                    <div>
                        <Text type="secondary" style={{ fontSize: 13 }}>
                            {row.employee.position || '—'}
                        </Text>
                    </div>
                </div>
            ),
        },
        {
            title: t('ccss.col.reported'),
            dataIndex: 'reported_monthly',
            key: 'reported_monthly',
            align: 'right',
            width: 170,
            render: (value: number) => (
                <span style={{ fontVariantNumeric: 'tabular-nums' }}>{money(value)}</span>
            ),
        },
        {
            title: formatTranslation(t('ccss.col.employeeAmount'), { rate: employeeRate }),
            dataIndex: 'employee_amount',
            key: 'employee_amount',
            align: 'right',
            width: 170,
            render: (value: number) => (
                <span style={{ fontVariantNumeric: 'tabular-nums' }}>{money(value)}</span>
            ),
        },
        {
            title: formatTranslation(t('ccss.col.employerAmount'), { rate: employerRate }),
            dataIndex: 'employer_amount',
            key: 'employer_amount',
            align: 'right',
            width: 170,
            render: (value: number) => (
                <span style={{ fontVariantNumeric: 'tabular-nums' }}>{money(value)}</span>
            ),
        },
    ];

    return (
        <div data-testid="ccss-page">
            <div
                style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'flex-start',
                    gap: 16,
                    flexWrap: 'wrap',
                    marginBottom: 16,
                }}
            >
                <div>
                    <Title level={2} style={{ margin: 0 }}>
                        <FileDoneOutlined style={{ marginRight: 8 }} />
                        {t('ccss.title')}
                    </Title>
                    <Text type="secondary">{t('ccss.subtitle')}</Text>
                </div>
                <Space wrap>
                    <div>
                        <Text type="secondary" style={{ display: 'block', fontSize: 13 }}>
                            {t('ccss.month')}
                        </Text>
                        <Input
                            type="month"
                            value={month}
                            onChange={event => setMonth(event.target.value)}
                            style={{ width: 170 }}
                            aria-label={t('ccss.month')}
                        />
                    </div>
                    <Button
                        icon={<ReloadOutlined />}
                        onClick={() => void load()}
                        loading={loading}
                        style={{ marginTop: 18 }}
                    >
                        {t('payslips.refresh')}
                    </Button>
                    <Button
                        icon={<PrinterOutlined />}
                        disabled={rows.length === 0}
                        onClick={() => window.print()}
                        style={{ marginTop: 18 }}
                        data-testid="ccss-print"
                    >
                        {t('ccss.print')}
                    </Button>
                </Space>
            </div>

            <Card
                variant="borderless"
                style={{ borderRadius: 16, boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}
            >
                <Text type="secondary" style={{ display: 'block', marginBottom: 12 }}>
                    {formatTranslation(t('ccss.rates'), {
                        employee: employeeRate,
                        employer: employerRate,
                    })}
                </Text>
                <Table<CcssRow>
                    rowKey={row => row.employee.id}
                    size="small"
                    loading={loading}
                    columns={columns}
                    dataSource={rows}
                    pagination={false}
                    scroll={{ x: 700 }}
                    locale={{
                        emptyText: (
                            <Empty
                                image={Empty.PRESENTED_IMAGE_SIMPLE}
                                description={t('ccss.empty')}
                            />
                        ),
                    }}
                    summary={() => (rows.length > 0 ? (
                        <Table.Summary.Row>
                            <Table.Summary.Cell index={0}>
                                <Text strong>{t('ccss.totals')}</Text>
                            </Table.Summary.Cell>
                            <Table.Summary.Cell index={1} align="right">
                                <Text strong style={{ fontVariantNumeric: 'tabular-nums' }}>
                                    {money(totals.reported)}
                                </Text>
                            </Table.Summary.Cell>
                            <Table.Summary.Cell index={2} align="right">
                                <Text strong style={{ fontVariantNumeric: 'tabular-nums' }}>
                                    {money(totals.employee)}
                                </Text>
                            </Table.Summary.Cell>
                            <Table.Summary.Cell index={3} align="right">
                                <Text strong style={{ fontVariantNumeric: 'tabular-nums' }}>
                                    {money(totals.employer)}
                                </Text>
                            </Table.Summary.Cell>
                        </Table.Summary.Row>
                    ) : null)}
                />
                <Text type="secondary" style={{ display: 'block', fontSize: 13, marginTop: 12 }}>
                    {t('ccss.note')}
                </Text>
            </Card>

            {createPortal(
                <div id="print-area">
                    {rows.length > 0 && (
                        <div
                            style={{
                                fontFamily: 'Arial, sans-serif',
                                color: '#000',
                                padding: 20,
                                maxWidth: '190mm',
                                margin: '0 auto',
                            }}
                        >
                            <div style={{ textAlign: 'center', marginBottom: 14 }}>
                                <div style={{ fontSize: 20, fontWeight: 700 }}>
                                    {activeClient?.name || ''}
                                </div>
                                <div style={{ fontSize: 15, fontWeight: 600, marginTop: 4 }}>
                                    {t('ccss.printTitle')}
                                </div>
                                <div style={{ fontSize: 13, marginTop: 4 }}>
                                    {formatDateLabel(monthStart, language)} ·{' '}
                                    {formatTranslation(t('ccss.rates'), {
                                        employee: employeeRate,
                                        employer: employerRate,
                                    })}
                                </div>
                            </div>
                            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                                <thead>
                                    <tr>
                                        <th style={cell}>{t('ccss.col.employee')}</th>
                                        <th style={cell}>{t('ccss.col.reported')}</th>
                                        <th style={cell}>
                                            {formatTranslation(t('ccss.col.employeeAmount'), { rate: employeeRate })}
                                        </th>
                                        <th style={cell}>
                                            {formatTranslation(t('ccss.col.employerAmount'), { rate: employerRate })}
                                        </th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {rows.map(row => (
                                        <tr key={row.employee.id}>
                                            <td style={cell}>{row.name}</td>
                                            <td style={numCell}>{money(row.reported_monthly)}</td>
                                            <td style={numCell}>{money(row.employee_amount)}</td>
                                            <td style={numCell}>{money(row.employer_amount)}</td>
                                        </tr>
                                    ))}
                                </tbody>
                                <tfoot>
                                    <tr>
                                        <td style={{ ...cell, fontWeight: 700 }}>{t('ccss.totals')}</td>
                                        <td style={{ ...numCell, fontWeight: 700 }}>{money(totals.reported)}</td>
                                        <td style={{ ...numCell, fontWeight: 700 }}>{money(totals.employee)}</td>
                                        <td style={{ ...numCell, fontWeight: 700 }}>{money(totals.employer)}</td>
                                    </tr>
                                </tfoot>
                            </table>
                            <div style={{ fontSize: 12, marginTop: 12 }}>{t('ccss.note')}</div>
                        </div>
                    )}
                </div>,
                document.body
            )}
        </div>
    );
};

export default CcssReport;

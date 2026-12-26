import React, { useMemo, useState } from 'react';
import {
    Alert,
    Checkbox,
    Divider,
    Input,
    Modal,
    Space,
    Typography,
} from 'antd';
import { InputNumber } from '../common/NumberField';
import { useLanguage } from '../../contexts/LanguageContext';
import type { Advance, Employee, PayrollLine, PersonalAccount } from '../../types';
import { employeeDisplayName, formatDateLabel, formatMoney } from '../../utils/personal';
import { round2 } from '../../utils/currency';

const { Text } = Typography;

interface Props {
    open: boolean;
    line: PayrollLine | null;
    employee?: Employee | null;
    pendingAccounts: PersonalAccount[];
    pendingAdvances: Advance[];
    locked: boolean;
    currency: 'crc' | 'usd';
    onCancel: () => void;
    onApply: (updated: PayrollLine) => void;
}

const PayrollLineModal: React.FC<Props> = ({
    open,
    line,
    employee,
    pendingAccounts,
    pendingAdvances,
    locked,
    currency,
    onCancel,
    onApply,
}) => {
    const { t, language } = useLanguage();
    const [daysWorked, setDaysWorked] = useState(() => line?.days_worked ?? 15);
    const [unpaidDays, setUnpaidDays] = useState(() => line?.unpaid_days ?? 0);
    const [holidaysWorked, setHolidaysWorked] = useState(() => line?.holidays_worked ?? 0);
    const [regularHours, setRegularHours] = useState(() => line?.regular_hours ?? 0);
    const [overtimeHours, setOvertimeHours] = useState(() => line?.overtime_hours ?? 0);
    const [otherIncome, setOtherIncome] = useState(() => (
        line && line.days_worked > 0
            ? Math.max(0, round2(line.gross - line.regular_pay - line.holiday_pay - line.overtime_pay))
            : 0
    ));
    const [otherDeductions, setOtherDeductions] = useState(() => line?.other_deductions ?? 0);
    const [accountsAmount, setAccountsAmount] = useState(() => line?.personal_accounts ?? 0);
    const [accountIds, setAccountIds] = useState<string[]>(() => line?.personal_account_ids ?? []);
    const [advancesAmount, setAdvancesAmount] = useState(() => line?.advances ?? 0);
    const [advanceIds, setAdvanceIds] = useState<string[]>(() => line?.advance_ids ?? []);
    const [notes, setNotes] = useState(() => line?.notes ?? '');

    const isHourly = employee?.pay_type === 'hourly';
    const isProfessional = employee?.pay_type === 'professional';

    const accountOptions = useMemo(
        () => pendingAccounts.filter(account =>
            account.estado === 'pendiente'
            && account.employee_id === line?.employee_id
        ),
        [pendingAccounts, line?.employee_id]
    );
    const advanceOptions = useMemo(
        () => pendingAdvances.filter(advance =>
            advance.estado === 'pendiente'
            && advance.employee_id === line?.employee_id
        ),
        [pendingAdvances, line?.employee_id]
    );

    const toggleAccount = (id: string, checked: boolean): void => {
        const nextIds = checked
            ? [...accountIds.filter(item => item !== id), id]
            : accountIds.filter(item => item !== id);
        setAccountIds(nextIds);
        const total = accountOptions
            .filter(account => nextIds.includes(account.id))
            .reduce((sum, account) => sum + account.monto, 0);
        setAccountsAmount(round2(total));
    };

    const toggleAdvance = (id: string, checked: boolean): void => {
        const nextIds = checked
            ? [...advanceIds.filter(item => item !== id), id]
            : advanceIds.filter(item => item !== id);
        setAdvanceIds(nextIds);
        const total = advanceOptions
            .filter(advance => nextIds.includes(advance.id))
            .reduce((sum, advance) => sum + advance.monto, 0);
        setAdvancesAmount(round2(total));
    };

    const handleApply = (): void => {
        if (!line) return;
        onApply({
            ...line,
            days_worked: Number(daysWorked) || 0,
            unpaid_days: Number(unpaidDays) || 0,
            holidays_worked: Number(holidaysWorked) || 0,
            regular_hours: Number(regularHours) || 0,
            overtime_hours: Number(overtimeHours) || 0,
            other_income: Number(otherIncome) || 0,
            other_deductions: Number(otherDeductions) || 0,
            personal_accounts: Number(accountsAmount) || 0,
            personal_account_ids: accountIds,
            advances: Number(advancesAmount) || 0,
            advance_ids: advanceIds,
            notes: notes.trim() || null,
        });
    };

    return (
        <Modal
            maskClosable={false}
            open={open}
            title={`${t('payroll.editTitle')}${employee ? ` · ${employeeDisplayName(employee)}` : ''}`}
            onCancel={onCancel}
            onOk={handleApply}
            okText={t('payroll.saveLine')}
            cancelText={t('payroll.cancel')}
            okButtonProps={{ disabled: locked }}
            width={680}
            destroyOnHidden
        >
            <Text type="secondary" style={{ display: 'block', marginBottom: 12 }}>
                {t('payroll.editHint')}
            </Text>
            {locked && <Alert type="info" showIcon message={t('payroll.lockedHint')} style={{ marginBottom: 12 }} />}

            <Space wrap size={[16, 12]}>
                <div>
                    <Text type="secondary" style={{ display: 'block', fontSize: 13 }}>
                        {t('payroll.days.worked')}
                    </Text>
                    <InputNumber
                        min={0}
                        max={31}
                        value={daysWorked}
                        disabled={locked}
                        onChange={value => setDaysWorked(Number(value ?? 0))}
                        style={{ width: 110 }}
                    />
                </div>
                {!isHourly && !isProfessional && (
                    <div>
                        <Text type="secondary" style={{ display: 'block', fontSize: 13 }}>
                            {t('payroll.days.unpaid')}
                        </Text>
                        <InputNumber
                            min={0}
                            max={31}
                            value={unpaidDays}
                            disabled={locked}
                            onChange={value => setUnpaidDays(Number(value ?? 0))}
                            style={{ width: 110 }}
                        />
                    </div>
                )}
                <div>
                    <Text type="secondary" style={{ display: 'block', fontSize: 13 }}>
                        {t('payroll.days.holidays')}
                    </Text>
                    <InputNumber
                        min={0}
                        max={31}
                        value={holidaysWorked}
                        disabled={locked}
                        onChange={value => setHolidaysWorked(Number(value ?? 0))}
                        style={{ width: 110 }}
                    />
                </div>
                <div>
                    <Text type="secondary" style={{ display: 'block', fontSize: 13 }}>
                        {t('payroll.hours.regular')}
                    </Text>
                    <InputNumber
                        min={0}
                        max={400}
                        step={0.5}
                        value={regularHours}
                        disabled={locked || (!isHourly && employee?.pay_type !== 'monthly' && employee?.pay_type !== 'half_time')}
                        onChange={value => setRegularHours(Number(value ?? 0))}
                        style={{ width: 120 }}
                    />
                </div>
                <div>
                    <Text type="secondary" style={{ display: 'block', fontSize: 13 }}>
                        {t('payroll.hours.overtime')}
                    </Text>
                    <InputNumber
                        min={0}
                        max={400}
                        step={0.5}
                        value={overtimeHours}
                        disabled={locked}
                        onChange={value => setOvertimeHours(Number(value ?? 0))}
                        style={{ width: 120 }}
                    />
                </div>
                {!isProfessional && (
                    <div>
                        <Text type="secondary" style={{ display: 'block', fontSize: 13 }}>
                            {t('payroll.otherIncome')}
                        </Text>
                        <InputNumber
                            min={0}
                            step={1000}
                            value={otherIncome}
                            disabled={locked}
                            onChange={value => setOtherIncome(Number(value ?? 0))}
                            style={{ width: 130 }}
                        />
                    </div>
                )}
                <div>
                    <Text type="secondary" style={{ display: 'block', fontSize: 13 }}>
                        {t('payroll.otherDeductions')}
                    </Text>
                    <InputNumber
                        min={0}
                        step={1000}
                        value={otherDeductions}
                        disabled={locked}
                        onChange={value => setOtherDeductions(Number(value ?? 0))}
                        style={{ width: 130 }}
                    />
                </div>
            </Space>

            <Divider titlePlacement="start" style={{ margin: '16px 0 10px' }}>
                {t('payroll.accountsPicker')}
            </Divider>
            {accountOptions.length === 0 ? (
                <Text type="secondary">{t('payroll.noPendingAccounts')}</Text>
            ) : (
                <Space direction="vertical" style={{ width: '100%' }}>
                    {accountOptions.map(account => (
                        <Checkbox
                            key={account.id}
                            checked={accountIds.includes(account.id)}
                            disabled={locked}
                            onChange={event => toggleAccount(account.id, event.target.checked)}
                        >
                            {formatDateLabel(account.fecha, language)} · {account.descripcion || '—'} ·{' '}
                            {formatMoney(account.monto, currency, language)}
                        </Checkbox>
                    ))}
                </Space>
            )}
            <div style={{ marginTop: 10 }}>
                <Text type="secondary" style={{ display: 'block', fontSize: 13 }}>
                    {t('payroll.col.accounts')}
                </Text>
                <InputNumber
                    min={0}
                    step={1000}
                    value={accountsAmount}
                    disabled={locked}
                    onChange={value => setAccountsAmount(Number(value ?? 0))}
                    style={{ width: 150 }}
                />
            </div>

            <Divider titlePlacement="start" style={{ margin: '16px 0 10px' }}>
                {t('payroll.advancesPicker')}
            </Divider>
            {advanceOptions.length === 0 ? (
                <Text type="secondary">{t('payroll.noPendingAdvances')}</Text>
            ) : (
                <Space direction="vertical" style={{ width: '100%' }}>
                    {advanceOptions.map(advance => (
                        <Checkbox
                            key={advance.id}
                            checked={advanceIds.includes(advance.id)}
                            disabled={locked}
                            onChange={event => toggleAdvance(advance.id, event.target.checked)}
                        >
                            {formatDateLabel(advance.fecha, language)} · {advance.descripcion || '—'} ·{' '}
                            {formatMoney(advance.monto, currency, language)}
                        </Checkbox>
                    ))}
                </Space>
            )}
            <div style={{ marginTop: 10 }}>
                <Text type="secondary" style={{ display: 'block', fontSize: 13 }}>
                    {t('payroll.col.advances')}
                </Text>
                <InputNumber
                    min={0}
                    step={1000}
                    value={advancesAmount}
                    disabled={locked}
                    onChange={value => setAdvancesAmount(Number(value ?? 0))}
                    style={{ width: 150 }}
                />
            </div>

            <Divider titlePlacement="start" style={{ margin: '16px 0 10px' }}>
                {t('payroll.notes')}
            </Divider>
            <Input.TextArea
                rows={2}
                value={notes}
                disabled={locked}
                onChange={event => setNotes(event.target.value)}
                placeholder={t('payroll.notes')}
            />
        </Modal>
    );
};

export default PayrollLineModal;

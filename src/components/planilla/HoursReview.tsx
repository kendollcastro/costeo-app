import React, { useState } from 'react';
import { Button, Input, Modal, Space, Tag, Typography, message } from 'antd';
import { CheckCircleOutlined, ClockCircleOutlined, DeleteOutlined, PlusOutlined, SyncOutlined } from '@ant-design/icons';
import { Link } from 'react-router-dom';
import { useLanguage } from '../../contexts/LanguageContext';
import type { TranslationKey } from '../../i18n/translations';
import type { Employee } from '../../types';
import { horaDeMarca, marcasSugeridas, type Jornada, type JornadaEstado, type RevisionJornadas } from '../../domain/planilla/jornadas';
import { addManualClockMarks, deleteManualClockMark, MANUAL_MARK_SOURCE } from '../../services/personal';
import { employeeDisplayName, formatDateLabel } from '../../utils/personal';
import { formatTranslation } from '../../utils/planilla';
import { TONE, cardStyle } from '../comisiones/tones';

const { Text, Title } = Typography;

export interface PersonaRevision { employee: Employee; revision: RevisionJornadas }

const REASON: Partial<Record<JornadaEstado, TranslationKey>> = {
    incomplete: 'payroll.hours.incomplete',
    short: 'payroll.hours.short',
    missing: 'payroll.hours.missing',
};

interface Props {
    people: PersonaRevision[];
    clientId: string;
    canFixMarks: boolean;
    /** Vuelve a leer las marcas después de corregir una. */
    onChanged: () => Promise<void>;
    /** Pasa horas, extras y feriados a la planilla ya creada. */
    onApply?: () => void;
}

const HoursReview: React.FC<Props> = ({ people, clientId, canFixMarks, onChanged, onApply }) => {
    const { t, language } = useLanguage();
    const [fixing, setFixing] = useState<{ employeeId: string; day: string } | null>(null);
    const [times, setTimes] = useState<string[]>([]);
    const [saving, setSaving] = useState(false);

    const pending = people.filter(item => item.revision.porRevisar.length > 0);
    const count = pending.reduce((sum, item) => sum + item.revision.porRevisar.length, 0);
    const waiting = [...new Set(people.flatMap(item => item.revision.esperandoReloj.map(day => day.day)))].sort();
    const withHours = people.filter(({ employee, revision }) => revision.extra > 0 || (employee.pay_type === 'hourly' && revision.horas > 0));
    const current = fixing ? people.find(item => item.employee.id === fixing.employeeId) : undefined;
    const jornada = current?.revision.jornadas.find(item => item.day === fixing?.day);
    const dayLabel = (day: string): string => formatDateLabel(day, language);
    const valid = times.filter(time => /^\d{2}:\d{2}$/.test(time));

    const open = (employee: Employee, item: Jornada): void => {
        setFixing({ employeeId: employee.id, day: item.day });
        const suggested = marcasSugeridas(item, employee.area ?? '');
        setTimes(suggested.length > 0 ? suggested : ['']);
    };

    const run = async (action: () => Promise<void>): Promise<boolean> => {
        setSaving(true);
        try {
            await action();
            await onChanged();
            return true;
        } catch (error) {
            console.error(error);
            message.error(t('payroll.hours.fail'));
            return false;
        } finally {
            setSaving(false);
        }
    };

    const save = async (): Promise<void> => {
        if (!current || !jornada || saving) return;
        const done = await run(() => addManualClockMarks(clientId, current.employee, jornada.day, [...new Set(valid)]));
        if (done) { message.success(t('payroll.hours.saved')); setFixing(null); }
    };

    const tone = count > 0 ? TONE.warn : TONE.paid;
    return (
        <section style={{ ...cardStyle(tone.color), marginBottom: 16 }} data-testid="hours-review">
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
                <div style={{ flex: 1, minWidth: 220 }}>
                    <Title level={4} style={{ margin: 0, color: tone.color }}>
                        {count > 0 ? <ClockCircleOutlined /> : <CheckCircleOutlined />}{' '}
                        {count > 0
                            ? formatTranslation(t(count === 1 ? 'payroll.hours.pendingOne' : 'payroll.hours.pending'), { count })
                            : t('payroll.hours.ready')}
                    </Title>
                    <Text type="secondary">{t('payroll.hours.hint')}</Text>
                </div>
                {onApply && (
                    <Button size="large" icon={<SyncOutlined />} onClick={onApply} data-testid="hours-apply">
                        {t('payroll.hours.apply')}
                    </Button>
                )}
            </div>

            {waiting.length > 0 && (
                <div style={{ marginTop: 12, padding: '10px 12px', borderRadius: 10, ...TONE.money }} data-testid="hours-waiting">
                    {formatTranslation(t('payroll.hours.waiting'), { days: waiting.map(dayLabel).join(', ') })}{' '}
                    <Link to="/reloj">{t('payroll.hours.upload')}</Link>
                </div>
            )}

            {pending.map(({ employee, revision }) => (
                <div key={employee.id} style={{ marginTop: 14 }}>
                    <Text strong style={{ fontSize: 16 }}>{employeeDisplayName(employee)}</Text>
                    {revision.porRevisar.map(item => (
                        <div
                            key={item.day}
                            style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap', padding: '8px 0', borderTop: '1px solid #E3E7ED', marginTop: 6 }}
                        >
                            <div style={{ flex: 1, minWidth: 200 }}>
                                <Text strong>{dayLabel(item.day)}</Text>
                                {item.shift && <Tag style={{ marginInlineStart: 8 }}>{t('payroll.hours.shift')} {item.shift}</Tag>}
                                <div style={{ color: TONE.warn.color }}>
                                    {t(REASON[item.estado] ?? 'payroll.hours.incomplete')}
                                    {item.marks.length > 0 && ` · ${item.marks.map(mark => horaDeMarca(mark.marked_at)).join(' – ')}`}
                                </div>
                            </div>
                            {canFixMarks && (
                                <Button size="large" onClick={() => open(employee, item)} aria-label={`${t('payroll.hours.fix')} ${employeeDisplayName(employee)} ${dayLabel(item.day)}`}>
                                    {t('payroll.hours.fix')}
                                </Button>
                            )}
                        </div>
                    ))}
                </div>
            ))}

            {withHours.length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 14 }}>
                    {withHours.map(({ employee, revision }) => (
                        <div key={employee.id} style={{ padding: '8px 12px', borderRadius: 10, ...TONE.muted }}>
                            <Text strong>{employeeDisplayName(employee)}</Text>
                            <div>
                                {employee.pay_type === 'hourly' && `${revision.horas.toLocaleString('es-CR')} h`}
                                {employee.pay_type === 'hourly' && revision.extra > 0 && ' · '}
                                {revision.extra > 0 && formatTranslation(t('payroll.hours.extraShort'), { hours: revision.extra.toLocaleString('es-CR') })}
                            </div>
                        </div>
                    ))}
                </div>
            )}

            <Modal
                open={Boolean(current && jornada)}
                maskClosable={false}
                title={current && jornada ? `${employeeDisplayName(current.employee)} · ${dayLabel(jornada.day)}` : ''}
                onCancel={() => setFixing(null)}
                onOk={() => void save()}
                okText={t('payroll.hours.save')}
                cancelText={t('payroll.cancel')}
                okButtonProps={{ size: 'large', loading: saving, disabled: valid.length === 0 }}
                cancelButtonProps={{ size: 'large' }}
                destroyOnHidden
            >
                {jornada && (
                    <Space direction="vertical" size={14} style={{ width: '100%' }}>
                        <Text>{t('payroll.hours.shift')}: <Text strong>{jornada.shift || '—'}</Text></Text>
                        <div>
                            <Text type="secondary">{t('payroll.hours.present')}</Text>
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 6 }}>
                                {jornada.marks.length === 0 && <Text>{t('payroll.hours.none')}</Text>}
                                {jornada.marks.map(mark => (
                                    <Tag key={mark.id} style={{ fontSize: 16, padding: '6px 10px' }} color={mark.source_file === MANUAL_MARK_SOURCE ? 'blue' : undefined}>
                                        {horaDeMarca(mark.marked_at)}
                                        {mark.source_file === MANUAL_MARK_SOURCE && (
                                            <Button
                                                type="text" danger size="small" icon={<DeleteOutlined />} disabled={saving}
                                                aria-label={`${t('payroll.hours.remove')} ${horaDeMarca(mark.marked_at)}`}
                                                onClick={() => void run(() => deleteManualClockMark(mark.id))}
                                            />
                                        )}
                                    </Tag>
                                ))}
                            </div>
                        </div>
                        <div>
                            <Text type="secondary">{t('payroll.hours.add')}</Text>
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 6 }}>
                                {times.map((time, index) => (
                                    <Space.Compact key={index}>
                                        <Input
                                            type="time" size="large" value={time} style={{ width: 140 }}
                                            aria-label={`${t('payroll.hours.time')} ${index + 1}`}
                                            onChange={event => setTimes(prev => prev.map((item, i) => (i === index ? event.target.value : item)))}
                                        />
                                        <Button size="large" icon={<DeleteOutlined />} aria-label={`${t('payroll.hours.remove')} ${index + 1}`} onClick={() => setTimes(prev => prev.filter((_, i) => i !== index))} />
                                    </Space.Compact>
                                ))}
                                <Button size="large" icon={<PlusOutlined />} disabled={times.length >= 4} onClick={() => setTimes(prev => [...prev, ''])}>
                                    {t('payroll.hours.another')}
                                </Button>
                            </div>
                        </div>
                        <Text type="secondary">{t('payroll.hours.suggested')}</Text>
                        <Text type="secondary">{t('payroll.hours.off')} <Link to="/horarios">{t('payroll.hours.schedules')}</Link></Text>
                    </Space>
                )}
            </Modal>
        </section>
    );
};

export default HoursReview;

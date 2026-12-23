import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Button, Card, Empty, Input, Space, Tag, Typography, message } from 'antd';
import {
    CalendarOutlined,
    LeftOutlined,
    RightOutlined,
} from '@ant-design/icons';
import { useClient } from '../contexts/ClientContext';
import { useAuth } from '../contexts/AuthContext';
import { useLanguage } from '../contexts/LanguageContext';
import { getMyEmployee } from '../services/personal';
import { getPublishedEmployeeEntries, type PublishedEntry } from '../services/schedules';
import { isLibre } from '../domain/personal/constants';
import {
    currentWeekStart,
    formatDayName,
    formatWeekRange,
    nextWeekStart,
    previousWeekStart,
    startOfWeekMonday,
    toISODate,
    weekDates,
} from '../domain/personal/week';
import { employeeDisplayName, formatDateLabel } from '../utils/personal';
import type { Employee } from '../types';

const { Title, Text } = Typography;

const MySchedule: React.FC = () => {
    const { activeClient } = useClient();
    const { session } = useAuth();
    const { t, language } = useLanguage();
    const locale = language === 'en' ? 'en-US' : 'es-CR';

    const clientId = activeClient?.id ?? '';
    const userId = session?.user.id;

    const [employee, setEmployee] = useState<Employee | null>(null);
    const [employeeLoading, setEmployeeLoading] = useState(true);
    const [weekStart, setWeekStart] = useState<string>(() => currentWeekStart());
    const [entries, setEntries] = useState<PublishedEntry[]>([]);
    const [loading, setLoading] = useState(false);

    useEffect(() => {
        if (!clientId || !userId) {
            setEmployee(null);
            setEmployeeLoading(false);
            return;
        }
        let active = true;
        setEmployeeLoading(true);
        getMyEmployee(clientId, userId)
            .then(result => {
                if (active) setEmployee(result);
            })
            .catch(error => {
                console.error(error);
                if (active) setEmployee(null);
            })
            .finally(() => {
                if (active) setEmployeeLoading(false);
            });
        return () => {
            active = false;
        };
    }, [clientId, userId]);

    const loadEntries = useCallback(async () => {
        if (!clientId || !employee) return;
        setLoading(true);
        try {
            const days = weekDates(weekStart);
            const data = await getPublishedEmployeeEntries(
                clientId,
                employee.id,
                days[0],
                days[6]
            );
            setEntries(data);
        } catch (error) {
            console.error(error);
            message.error(t('mySchedule.loadFail'));
        } finally {
            setLoading(false);
        }
    }, [clientId, employee, weekStart, t]);

    useEffect(() => {
        loadEntries();
    }, [loadEntries]);

    const days = useMemo(() => weekDates(weekStart), [weekStart]);
    const today = toISODate(new Date());

    const hasEntries = entries.length > 0;
    const entryByDay = useMemo(() => {
        const map: Record<string, string> = {};
        entries.forEach(entry => {
            map[entry.day] = entry.shift_label;
        });
        return map;
    }, [entries]);

    if (!employeeLoading && !employee) {
        return (
            <div>
                <Title level={2} style={{ margin: 0 }}>
                    <CalendarOutlined style={{ marginRight: 8 }} />
                    {t('mySchedule.title')}
                </Title>
                <Text type="secondary">{t('mySchedule.subtitle')}</Text>
                <Card
                    variant="borderless"
                    style={{ borderRadius: 16, marginTop: 16 }}
                >
                    <Empty
                        image={Empty.PRESENTED_IMAGE_SIMPLE}
                        description={
                            <div>
                                <Text strong style={{ display: 'block' }}>
                                    {t('mySchedule.noEmployee')}
                                </Text>
                                <Text type="secondary">{t('mySchedule.noEmployeeHint')}</Text>
                            </div>
                        }
                    />
                </Card>
            </div>
        );
    }

    return (
        <div style={{ maxWidth: 620, margin: '0 auto' }}>
            <Title level={2} style={{ margin: 0 }}>
                <CalendarOutlined style={{ marginRight: 8 }} />
                {t('mySchedule.title')}
            </Title>
            <Text type="secondary">
                {employee ? employeeDisplayName(employee) : ''} · {t('mySchedule.subtitle')}
            </Text>

            <Card
                variant="borderless"
                style={{
                    borderRadius: 16,
                    marginTop: 16,
                    boxShadow: '0 1px 3px rgba(0,0,0,0.05)',
                }}
                loading={employeeLoading}
                styles={{ body: { padding: 16 } }}
            >
                <div
                    style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: 8,
                        flexWrap: 'wrap',
                        marginBottom: 12,
                    }}
                >
                    <Button
                        icon={<LeftOutlined />}
                        aria-label={t('schedules.prevWeek')}
                        onClick={() => setWeekStart(previousWeekStart(weekStart))}
                    />
                    <div style={{ textAlign: 'center', flex: 1 }}>
                        <Text strong style={{ display: 'block' }}>
                            {formatWeekRange(weekStart, locale)}
                        </Text>
                        <Input
                            type="date"
                            size="small"
                            value={weekStart}
                            onChange={event => {
                                if (event.target.value) {
                                    setWeekStart(startOfWeekMonday(event.target.value));
                                }
                            }}
                            style={{ width: 150, marginTop: 4 }}
                            aria-label={t('mySchedule.week')}
                        />
                    </div>
                    <Button
                        icon={<RightOutlined />}
                        aria-label={t('schedules.nextWeek')}
                        onClick={() => setWeekStart(nextWeekStart(weekStart))}
                    />
                </div>

                {!loading && !hasEntries ? (
                    <Empty
                        image={Empty.PRESENTED_IMAGE_SIMPLE}
                        description={t('mySchedule.empty')}
                    />
                ) : (
                    <Space direction="vertical" size={8} style={{ width: '100%' }}>
                        {days.map(day => {
                            const label = entryByDay[day];
                            const isToday = day === today;
                            return (
                                <div
                                    key={day}
                                    style={{
                                        display: 'flex',
                                        justifyContent: 'space-between',
                                        alignItems: 'center',
                                        gap: 12,
                                        padding: '12px 14px',
                                        borderRadius: 12,
                                        border: isToday
                                            ? '1px solid #2563EB'
                                            : '1px solid #E5E7EB',
                                        background: isToday ? '#EFF6FF' : '#FFFFFF',
                                    }}
                                >
                                    <div>
                                        <div style={{ fontWeight: 600 }}>
                                            {formatDayName(day, locale)}
                                            {isToday && (
                                                <Tag color="blue" style={{ marginLeft: 8 }}>
                                                    {t('mySchedule.today')}
                                                </Tag>
                                            )}
                                        </div>
                                        <Text type="secondary" style={{ fontSize: 12 }}>
                                            {formatDateLabel(day, language)}
                                        </Text>
                                    </div>
                                    <div style={{ textAlign: 'right' }}>
                                        {label ? (
                                            isLibre(label) ? (
                                                <Tag>{t('mySchedule.libre')}</Tag>
                                            ) : (
                                                <Tag color="blue" style={{ fontSize: 14, padding: '3px 10px' }}>
                                                    {label}
                                                </Tag>
                                            )
                                        ) : (
                                            <Text type="secondary">—</Text>
                                        )}
                                    </div>
                                </div>
                            );
                        })}
                    </Space>
                )}
            </Card>
        </div>
    );
};

export default MySchedule;

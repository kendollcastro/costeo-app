import React, { useState } from 'react';
import { Modal, Upload, Button, Typography, message, Spin, Input, Switch, Tooltip } from 'antd';
import { InboxOutlined, RobotOutlined, QuestionCircleOutlined, PictureOutlined, FileTextOutlined } from '@ant-design/icons';
import { useLanguage } from '../../contexts/LanguageContext';
import { analyzeRecipeImage, analyzeRecipeText } from '../../services/aiService';
import type { ParsedRecipeResult } from '../../services/aiService';

const { Dragger } = Upload;
const { Text } = Typography;
const { TextArea } = Input;

interface RecipeImportModalProps {
    visible: boolean;
    onClose: () => void;
    onSuccess: (data: ParsedRecipeResult) => void;
}

const RecipeImportModal: React.FC<RecipeImportModalProps> = ({ visible, onClose, onSuccess }) => {
    const { t } = useLanguage();
    const [loading, setLoading] = useState(false);
    const [mode, setMode] = useState<'image' | 'text'>('image');
    const [imageBase64, setImageBase64] = useState<string | null>(null);
    const [pastedText, setPastedText] = useState('');
    const [estimateCosts, setEstimateCosts] = useState(true);

    const handleUpload = (file: File) => {
        const reader = new FileReader();
        reader.onload = () => {
            setImageBase64(reader.result as string);
        };
        reader.readAsDataURL(file);
        return false; // Prevent auto upload
    };

    const handleProcess = async () => {
        if (mode === 'image' && !imageBase64) return;
        if (mode === 'text' && !pastedText.trim()) return;

        setLoading(true);
        try {
            let result;
            if (mode === 'image') {
                result = await analyzeRecipeImage(imageBase64!, estimateCosts);
            } else {
                result = await analyzeRecipeText(pastedText, estimateCosts);
            }

            message.success(t('recipe.ai.success'));
            onSuccess(result);
            setImageBase64(null); // Reset
            setPastedText(''); // Reset
            setMode('image');
            onClose();
        } catch (error: unknown) {
            console.error(error);
            message.error(error instanceof Error ? error.message : t('recipe.ai.error'));
        } finally {
            setLoading(false);
        }
    };

    const handleCancel = () => {
        setImageBase64(null);
        setPastedText('');
        setMode('image');
        onClose();
    };

    return (
        <Modal
            title={
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <RobotOutlined style={{ color: '#8B5CF6' }} />
                    {t('recipe.ai.modalTitle')}
                </div>
            }
            open={visible}
            onCancel={handleCancel}
            footer={null}
            destroyOnClose
        >
            <div style={{ padding: '4px 0' }}>
                <Text type="secondary" style={{ display: 'block', marginBottom: 16 }}>
                    {t('recipe.ai.modalDesc')}
                </Text>

                <div style={{ display: 'flex', gap: 16, marginBottom: 24 }}>
                    <Button
                        type={mode === 'image' ? 'primary' : 'default'}
                        onClick={() => setMode('image')}
                        style={{ flex: 1, borderRadius: 8 }}
                    >
                        <PictureOutlined /> {t('recipe.ai.modeImage')}
                    </Button>
                    <Button
                        type={mode === 'text' ? 'primary' : 'default'}
                        onClick={() => setMode('text')}
                        style={{ flex: 1, borderRadius: 8 }}
                    >
                        <FileTextOutlined /> {t('recipe.ai.modeText')}
                    </Button>                </div>

                {mode === 'image' && (
                    !imageBase64 ? (
                        <Dragger
                            accept="image/*"
                            beforeUpload={handleUpload}
                            maxCount={1}
                            style={{ padding: 32, background: '#F8FAFC', border: '2px dashed #CBD5E1' }}
                        >
                            <p className="ant-upload-drag-icon">
                                <InboxOutlined style={{ color: '#2563EB' }} />
                            </p>
                            <p className="ant-upload-text" style={{ fontWeight: 600 }}>{t('recipe.ai.uploadBtn')}</p>
                        </Dragger>
                    ) : (
                        <div style={{ textAlign: 'center', position: 'relative' }}>
                            <div style={{ position: 'relative', borderRadius: 12, overflow: 'hidden', border: '1px solid #E2E8F0', maxHeight: 300, display: 'flex', justifyContent: 'center' }}>
                                <img src={imageBase64} alt={t('recipe.ai.previewAlt')} style={{ maxWidth: '100%', objectFit: 'contain' }} />
                                {loading && (
                                    <div style={{ position: 'absolute', inset: 0, background: 'rgba(255,255,255,0.8)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 16 }}>
                                        <Spin size="large" />
                                        <Text strong style={{ color: '#8B5CF6' }}>{t('recipe.ai.analyzing')}</Text>
                                    </div>
                                )}
                            </div>
                        </div>
                    )
                )}

                {mode === 'text' && (
                    <div style={{ position: 'relative' }}>
                        <TextArea
                            rows={8}
                            aria-label={t('recipe.ai.modeText')}
                            placeholder={t('recipe.ai.textPlaceholder')}
                            value={pastedText}
                            onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setPastedText(e.target.value)}
                            disabled={loading}
                            style={{ borderRadius: 12 }}
                        />
                        {loading && (
                            <div style={{ position: 'absolute', inset: 0, background: 'rgba(255,255,255,0.8)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 16, zIndex: 10 }}>
                                <Spin size="large" />
                                <Text strong style={{ color: '#8B5CF6' }}>{t('recipe.ai.analyzing')}</Text>
                            </div>
                        )}
                    </div>
                )}

                {/* Estimate Costs Toggle */}
                <div style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 12,
                    marginTop: 20,
                    padding: '12px 16px',
                    background: '#F8FAFC',
                    border: '1px solid #E2E8F0',
                    borderRadius: 12
                }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <Text strong style={{ fontSize: 13 }}>{t('recipe.ai.estimateCosts')}</Text>
                        <Tooltip title={t('recipe.ai.estimateCostsHelp')}>
                            <QuestionCircleOutlined style={{ color: '#94A3B8' }} />
                        </Tooltip>
                    </div>
                    <Switch
                        checked={estimateCosts}
                        onChange={setEstimateCosts}
                        disabled={loading}
                        size="small"
                    />
                </div>
                <Text type="secondary" style={{ display: 'block', fontSize: 12, marginTop: 8, color: '#64748B' }}>
                    {estimateCosts ? t('recipe.ai.costsOnNote') : t('recipe.ai.costsOffNote')}
                </Text>

                {/* Shared Footer Actions */}
                <div style={{ display: 'flex', gap: 12, justifyContent: 'center', marginTop: 24 }}>
                    <Button onClick={handleCancel} disabled={loading}>
                        {t('stock.cancel')}
                    </Button>
                    <Button
                        type="primary"
                        icon={<RobotOutlined />}
                        onClick={handleProcess}
                        loading={loading}
                        disabled={mode === 'image' ? !imageBase64 : !pastedText.trim()}
                        style={{ background: '#8B5CF6', borderColor: '#8B5CF6' }}
                    >
                        {t('recipe.ai.import')}
                    </Button>
                </div>
            </div>
        </Modal>
    );
};

export default RecipeImportModal;

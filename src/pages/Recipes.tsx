import React, { useEffect, useState, useCallback } from 'react';
import { Button, Typography, message, Card, Grid } from 'antd';
import { PlusOutlined, RobotOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import { useLanguage } from '../contexts/LanguageContext';
import { useAuth } from '../contexts/AuthContext';
import RecipeList from '../components/recipes/RecipeList';
import { getRecipes, deleteRecipe } from '../services/recipes';
import type { Recipe } from '../types';
import type { ParsedRecipeResult } from '../services/aiService';

const { Title } = Typography;

const RecipeImportModal = React.lazy(() => import('../components/recipes/RecipeImportModal'));

const Recipes: React.FC = () => {
    const { t } = useLanguage();
    const { canEdit } = useAuth();
    const [recipes, setRecipes] = useState<Recipe[]>([]);
    const [loading, setLoading] = useState(false);
    const [aiModalOpen, setAiModalOpen] = useState(false);
    const navigate = useNavigate();

    const fetchRecipes = useCallback(async () => {
        setLoading(true);
        try {
            const data = await getRecipes();
            setRecipes(data);
        } catch (error) {
            console.error(error);
            message.error(t('msg.recipe.loadFail'));
        } finally {
            setLoading(false);
        }
    }, [t]);

    useEffect(() => {
        fetchRecipes();
    }, [fetchRecipes]);

    const handleDelete = async (id: string) => {
        try {
            await deleteRecipe(id);
            message.success(t('msg.recipe.deleteSuccess'));
            fetchRecipes();
        } catch (error) {
            console.error(error);
            message.error(t('msg.recipe.deleteFail'));
        }
    };

    const handleAiImport = (data: ParsedRecipeResult) => {
        navigate('/recipes/new', { state: { prefillData: data } });
    };

    const { useBreakpoint } = Grid;
    const screens = useBreakpoint();
    const isMobile = !screens.md;

    return (
        <div style={{ padding: isMobile ? '0 12px' : '0px', paddingBottom: isMobile ? 80 : 0 }}>
            {/* Glass Toolbar */}
            <div className="glass-toolbar" style={{
                marginBottom: 24,
                padding: '16px 24px',
                borderRadius: 16,
                display: 'flex',
                justifyContent: 'space-between',
                flexDirection: isMobile ? 'column' : 'row',
                gap: isMobile ? 16 : 0,
                alignItems: isMobile ? 'stretch' : 'center'
            }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
                    <Title level={4} style={{ margin: 0, fontWeight: 700, letterSpacing: '-0.02em' }}>{t('recipes.title')}</Title>
                    {!isMobile && <div style={{ width: 1, height: 24, background: '#E5E7EB' }} />}
                    {!isMobile && <div style={{ fontSize: 13, color: '#6B7280' }}>{recipes.length} {t('recipes.active_items')}</div>}
                </div>

                <div style={{ display: 'flex', gap: 12 }}>
                    {canEdit && (
                        <Button
                            icon={<RobotOutlined />}
                            size="large"
                            onClick={() => setAiModalOpen(true)}
                            style={{
                                borderRadius: 12,
                                height: 40,
                                fontWeight: 600,
                                color: '#8B5CF6',
                                borderColor: '#C4B5FD'
                            }}
                        >
                            {t('recipe.ai.importButton')}
                        </Button>
                    )}
                    {canEdit && (
                        <Button
                            type="primary"
                            icon={<PlusOutlined />}
                            size="large"
                            onClick={() => navigate('/recipes/new')}
                            style={{
                                borderRadius: 12,
                                height: 40,
                                fontWeight: 600,
                                boxShadow: '0 4px 6px -1px rgba(37, 99, 235, 0.2)',
                                width: isMobile ? '100%' : 'auto'
                            }}
                        >
                            {t('recipes.button.create')}
                        </Button>
                    )}
                </div>
            </div>

            <div className="custom-table-container">
                <Card variant="borderless" style={{ borderRadius: 16, boxShadow: '0 1px 3px rgba(0,0,0,0.05)', overflow: 'hidden' }} bodyStyle={{ padding: 0 }}>
                    <RecipeList
                        recipes={recipes}
                        loading={loading}
                        onDelete={handleDelete}
                        canEdit={canEdit}
                    />
                </Card>
            </div>

            <React.Suspense fallback={null}>
                <RecipeImportModal
                    visible={aiModalOpen}
                    onClose={() => setAiModalOpen(false)}
                    onSuccess={handleAiImport}
                />
            </React.Suspense>
        </div>
    );
};

export default Recipes;

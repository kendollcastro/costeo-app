import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { analyzeRecipeText } from './aiService';
import type { AppSettings } from '../types';

const mockSettings = (overrides: Partial<AppSettings> = {}): AppSettings => ({
    chef_name: 'Chef',
    restaurant_name: 'Test Restaurant',
    location: 'Costa Rica',
    currency: 'crc',
    language: 'es',
    gemini_api_key: 'test-key',
    ...overrides,
});

vi.mock('./settings', () => ({
    getSettings: vi.fn().mockResolvedValue({
        chef_name: 'Chef',
        restaurant_name: 'Test Restaurant',
        location: 'Costa Rica',
        currency: 'crc',
        language: 'es',
        gemini_api_key: 'test-key',
    }),
}));

describe('aiService', () => {
    const originalFetch = global.fetch;

    afterEach(() => {
        global.fetch = originalFetch;
    });

    beforeEach(async () => {
        global.fetch = vi.fn().mockResolvedValue({
            ok: true,
            json: async () => ({
                candidates: [{ content: { parts: [{ text: JSON.stringify({ name: 'Test', ingredients: [], instructions: [] }) }] } }],
            }),
        });
        const { getSettings } = await import('./settings');
        vi.mocked(getSettings).mockResolvedValue(mockSettings());
    });

    const getRequestBody = async (text: string, estimateCosts?: boolean) => {
        await analyzeRecipeText(text, estimateCosts);
        const [url, init] = (global.fetch as ReturnType<typeof vi.fn>).mock.calls[0];
        return { url, body: JSON.parse(init.body as string) };
    };

    it('includes cost estimation instruction when estimateCosts is true (default)', async () => {
        const { body } = await getRequestBody('some recipe');
        const systemPrompt = body.contents[0].parts[0].text as string;
        expect(systemPrompt).toContain('estimate its current unit cost');
        expect(systemPrompt).toContain('"estimatedCost": 2000');
    });

    it('omits cost estimation instruction when estimateCosts is false', async () => {
        const { body } = await getRequestBody('some recipe', false);
        const systemPrompt = body.contents[0].parts[0].text as string;
        expect(systemPrompt).toContain('Do NOT estimate ingredient costs.');
        expect(systemPrompt).not.toContain('estimate its current unit cost');
        expect(systemPrompt).not.toContain('estimatedCost');
    });

    it('throws when no API key is configured', async () => {
        const { getSettings } = await import('./settings');
        vi.mocked(getSettings).mockResolvedValue(mockSettings({ gemini_api_key: '' }));
        await expect(analyzeRecipeText('recipe')).rejects.toThrow(/API Key/);
    });

    it('parses the JSON response', async () => {
        const result = await analyzeRecipeText('recipe');
        expect(result.name).toBe('Test');
    });

    it('throws a readable error when the AI returns invalid JSON', async () => {
        global.fetch = vi.fn().mockResolvedValue({
            ok: true,
            json: async () => ({
                candidates: [{ content: { parts: [{ text: 'not json' }] } }],
            }),
        });
        await expect(analyzeRecipeText('recipe')).rejects.toThrow(/invalid format/i);
    });

    it('throws when Gemini returns a non-OK status', async () => {
        global.fetch = vi.fn().mockResolvedValue({
            ok: false,
            status: 400,
            text: async () => 'bad request',
        });
        await expect(analyzeRecipeText('recipe')).rejects.toThrow(/400/);
    });
});

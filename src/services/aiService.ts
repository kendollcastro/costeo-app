import { getSettings } from './settings';

export interface ParsedRecipeResult {
    name: string;
    instructions: string[];
    ingredients: {
        name: string;
        quantity: number;
        unit: string;
        estimatedCost?: number;
    }[];
}

const getSystemPrompt = (estimateCosts: boolean) => {
    const costInstruction = estimateCosts
        ? `For each ingredient, estimate its current unit cost in Costa Rican Colones (CRC) based on the Costa Rica market (estimated to 2026). Provide the cost for the ENTIRE UNIT specified (e.g. if the ingredient is 'Cebolla', unit 'kg', quantity 0.05, estimate the cost for 1 kg of Cebolla in CRC, not just the 0.05 portion. If providing specific items like '3 unidades' of eggs, unit could be 'unit', quantity 3, and estimatedCost is cost per 1 unit).`
        : 'Do NOT estimate ingredient costs.';

    return `You are a culinary assistant expert at transcribing recipes. 
Your task is to analyze the provided recipe (either an image or raw text) and extract the information into a strict JSON format.
Always respond ONLY with a valid JSON object. Do not include markdown formatting or comments.

${costInstruction}

Desired JSON structure:
{
    "name": "Name of the Recipe",
    "instructions": ["Step 1...", "Step 2..."],
    "ingredients": [
        { "name": "Ingredient Name", "quantity": 100, "unit": "g"${estimateCosts ? ', "estimatedCost": 2000' : ''} }
    ]
}`;
};

const buildGeminiRequest = (parts: unknown[]) => ({
    contents: [{ parts }],
    generationConfig: {
        temperature: 0.1,
        responseMimeType: 'application/json'
    }
});

const parseGeminiResponse = async (response: Response): Promise<ParsedRecipeResult> => {
    if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`Gemini API Error: ${response.status} - ${errorText}`);
    }

    const data = await response.json();
    const contentStr = data.candidates?.[0]?.content?.parts?.[0]?.text;

    if (!contentStr) {
        throw new Error("No content returned from Gemini API");
    }

    try {
        return JSON.parse(contentStr) as ParsedRecipeResult;
    } catch {
        console.error("Failed to parse JSON from AI model:", contentStr);
        throw new Error("The AI returned an invalid format. Please try again.");
    }
};

const callGemini = async (apiKey: string, parts: unknown[]): Promise<ParsedRecipeResult> => {
    try {
        const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(buildGeminiRequest(parts))
        });
        return await parseGeminiResponse(response);
    } catch (error) {
        console.error('Error calling Gemini API:', error);
        throw error;
    }
};

const ensureApiKey = async (): Promise<string> => {
    const settings = await getSettings();
    const apiKey = settings.gemini_api_key;

    if (!apiKey) {
        throw new Error('No Google Gemini API Key found. Please add one in Settings.');
    }
    return apiKey;
};

export const analyzeRecipeImage = async (base64DataUrl: string, estimateCosts = true): Promise<ParsedRecipeResult> => {
    const apiKey = await ensureApiKey();

    // Gemini needs base64 without the 'data:image/...;base64,' prefix
    const base64Data = base64DataUrl.split(',')[1] || base64DataUrl;
    // Guess MIME type or default
    const mimeTypeMatch = base64DataUrl.match(/^data:([^;]+);/);
    const mimeType = mimeTypeMatch ? mimeTypeMatch[1] : 'image/jpeg';

    const systemPrompt = getSystemPrompt(estimateCosts);
    const parts = [
        { text: systemPrompt },
        { text: 'Extract the recipe from this image.' },
        {
            inline_data: {
                mime_type: mimeType,
                data: base64Data
            }
        }
    ];

    return callGemini(apiKey, parts);
};

export const analyzeRecipeText = async (text: string, estimateCosts = true): Promise<ParsedRecipeResult> => {
    const apiKey = await ensureApiKey();

    const systemPrompt = getSystemPrompt(estimateCosts);
    const parts = [
        { text: systemPrompt },
        { text }
    ];

    return callGemini(apiKey, parts);
};

import type { AppSettings } from '../types';
import { invalidateCurrencyCache } from '../utils/currency';
import { simulateNetworkDelay } from '../utils/simulateNetworkDelay';
import { clientStorageKey } from './clientStorage';

const storageKey = () => clientStorageKey('horizon_hill_settings');

const DEFAULT_SETTINGS: AppSettings = {
    id: 'local-settings',
    chef_name: 'Chef',
    restaurant_name: 'Horizon Hill',
    location: 'Costa Rica',
    currency: 'usd',
    language: 'en',
    gemini_api_key: '', // Add gemini_api_key with a default empty string
    updated_at: new Date().toISOString()
};

export const getSettings = async (): Promise<AppSettings> => {
    // Simulate async network delay
    await new Promise(resolve => setTimeout(resolve, 300));

    const stored = localStorage.getItem(storageKey());
    if (stored) {
        try {
            return JSON.parse(stored);
        } catch (e) {
            console.error('Failed to parse settings', e);
        }
    }

    // Return defaults if nothing stored
    return DEFAULT_SETTINGS;
};

export const updateSettings = async (updates: Partial<AppSettings>): Promise<AppSettings> => {
    // Simulate async network delay
    await simulateNetworkDelay();

    const current = await getSettings();
    const newSettings = {
        ...current,
        ...updates,
        updated_at: new Date().toISOString()
    };

    localStorage.setItem(storageKey(), JSON.stringify(newSettings));
    invalidateCurrencyCache();
    return newSettings;
};

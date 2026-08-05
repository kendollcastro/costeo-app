export const simulateNetworkDelay = (ms = 500): Promise<void> => {
    // Skip the delay entirely in tests to keep suites fast
    if (import.meta.env.MODE === 'test') {
        return Promise.resolve();
    }
    return new Promise(resolve => setTimeout(resolve, ms));
};

import { supabase } from './supabase';

export interface BackupRun { made_at: string; table_count: number; row_count: number; bytes: number; file_count: number; files_missing: number; error: string }
export interface BackupStatus { good: BackupRun | null; last: BackupRun | null }

export const getBackupStatus = async (): Promise<BackupStatus> => {
    if (!supabase) throw new Error('Supabase is not configured');
    const { data, error } = await supabase.rpc('backup_status');
    if (error) throw new Error(error.message);
    return data as BackupStatus;
};

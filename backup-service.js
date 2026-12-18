// Backup service disabled at the owner's request. No backup operation is available.
export async function runDatabaseBackup(){ throw new Error('Backups are disabled.'); }

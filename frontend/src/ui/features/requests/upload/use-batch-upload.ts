import { useCallback, useRef, useState } from 'react';
import { uploadDocument } from '@/infra/api/po-automation/documents';
import { getSafeErrorMessage } from '@/ui/components/get-safe-error-message';

/** Files are sent a few at a time: the server is not flooded, and nobody waits for one file at a time. */
export const BATCH_UPLOAD_CONCURRENCY = 3;
export const MAX_BATCH_FILES = 20;

export type BatchEntry = {
    id: string;
    file: File;
    state: 'queued' | 'uploading' | 'uploaded' | 'failed';
    documentId: number | null;
    /** Safe message from the server, when it gave one. */
    error: string | null;
};

/** Uploads many files with limited concurrency; every file keeps its own result, so one failure never stops the rest. */
export function useBatchUpload() {
    const [entries, setEntries] = useState<BatchEntry[]>([]);
    const [running, setRunning] = useState(false);
    const runRef = useRef(0);

    const start = useCallback(async (files: File[]) => {
        const run = ++runRef.current;
        const initial: BatchEntry[] = files.map((file, index) => ({
            id: `${index}-${file.name}-${file.size}`,
            file,
            state: 'queued',
            documentId: null,
            error: null,
        }));
        setEntries(initial);
        setRunning(true);
        const update = (id: string, patch: Partial<BatchEntry>) => {
            // A newer batch (or a reset) owns the list now.
            if (runRef.current !== run) return;
            setEntries((current) => current.map((entry) => (entry.id === id ? { ...entry, ...patch } : entry)));
        };
        let next = 0;
        async function worker() {
            while (next < initial.length) {
                const entry = initial[next++];
                update(entry.id, { state: 'uploading' });
                try {
                    const result = await uploadDocument(entry.file);
                    update(entry.id, { state: 'uploaded', documentId: result.documentId });
                } catch (error) {
                    update(entry.id, { state: 'failed', error: getSafeErrorMessage(error) || null });
                }
            }
        }
        await Promise.all(Array.from({ length: Math.min(BATCH_UPLOAD_CONCURRENCY, initial.length) }, worker));
        if (runRef.current === run) setRunning(false);
    }, []);

    const reset = useCallback(() => {
        runRef.current++;
        setEntries([]);
        setRunning(false);
    }, []);

    return { entries, running, start, reset };
}

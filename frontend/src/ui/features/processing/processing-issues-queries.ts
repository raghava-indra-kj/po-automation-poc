import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getProcessingJob, listProcessingIssues, retryProcessingJob } from '@/infra/api/po-automation/processing';
import { poQueryKeys } from '@/ui/query/po-query-keys';
import { PROCESSING_ISSUES_PAGE_SIZE, type IssueListFilters } from './processing-issues-filters';

const ISSUES_REFRESH_MS = 15_000;

/** Use the real failed/retry-waiting issue list; refresh quietly during automatic backend retries. */
export function useProcessingIssues(filters: IssueListFilters) {
    const query = {
        page: filters.page,
        pageSize: PROCESSING_ISSUES_PAGE_SIZE,
        ...(filters.status ? { status: filters.status } : {}),
    };
    return useQuery({
        queryKey: poQueryKeys.processing.issues(query),
        queryFn: () => listProcessingIssues(query),
        refetchInterval: ISSUES_REFRESH_MS,
    });
}

/** No diagnostics request until an operator opens a specific job. */
export function useProcessingJob(jobId: number | null) {
    return useQuery({
        queryKey: poQueryKeys.processing.job(jobId ?? 0),
        queryFn: () => getProcessingJob(jobId!),
        enabled: jobId !== null,
        refetchInterval: jobId === null ? false : ISSUES_REFRESH_MS,
    });
}

/** A retry schedules work; it does not mean extraction or email processing has already succeeded. */
export function useRetryProcessingJob() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: retryProcessingJob,
        onSuccess: async (job) => {
            await Promise.all([
                queryClient.invalidateQueries({ queryKey: poQueryKeys.processing.all }),
                queryClient.invalidateQueries({ queryKey: poQueryKeys.requests.all }),
                queryClient.invalidateQueries({ queryKey: poQueryKeys.documents.all }),
            ]);
            return job;
        },
    });
}

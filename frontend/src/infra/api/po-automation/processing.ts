import { requestPOApi } from './client';
import {
    processingIssueSchema,
    processingJobSchema,
    processingPageSchema,
    processingQuerySchema,
    type ProcessingQuery,
} from './contracts/processing';

export function listProcessingIssues(query: ProcessingQuery = {}) {
    return requestPOApi(
        { method: 'GET', url: '/processing/issues', params: processingQuerySchema.parse(query) },
        processingPageSchema,
    );
}

export function getProcessingJob(jobId: number) {
    return requestPOApi({ method: 'GET', url: `/processing/jobs/${jobId}` }, processingJobSchema);
}

export function retryProcessingJob(jobId: number) {
    return requestPOApi({ method: 'POST', url: `/processing/jobs/${jobId}/retry` }, processingIssueSchema);
}

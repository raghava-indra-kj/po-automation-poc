import type { PropsWithChildren } from 'react';
import { cn } from '@/ui/core/cn';
import { PageBreadcrumb } from './page-breadcrumb';

type PageContainerProps = PropsWithChildren<{ fullWidth?: boolean }>;

/** Keeps page-level margins consistent without padding individual cards. */
export function PageContainer({ children, fullWidth = false }: PageContainerProps) {
    return (
        <div className={cn('po-page-container', fullWidth && 'po-page-container-full')}>
            <PageBreadcrumb />
            {children}
        </div>
    );
}

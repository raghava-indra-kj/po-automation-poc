import type { ReactNode } from 'react';

type PageHeaderProps = { title: string; description?: string; actions?: ReactNode };

/** A lightweight heading, with space reserved for future real workflow actions. */
export function PageHeader({ title, description, actions }: PageHeaderProps) {
    return (
        <header className="po-page-header">
            <div className="po-page-header-copy">
                <h1>{title}</h1>
                {description && <p>{description}</p>}
            </div>
            {actions && <div className="po-page-header-actions">{actions}</div>}
        </header>
    );
}

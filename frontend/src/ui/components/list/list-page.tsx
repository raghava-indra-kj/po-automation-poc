import type { ReactNode } from 'react';
import './list.css';

/** A compact body-level app bar; list controls belong to the table below it. */
export function ListPage({
    title,
    description,
    actions,
    children,
}: {
    title: string;
    description: string;
    actions?: ReactNode;
    children: ReactNode;
}) {
    return (
        <div className="po-list-page">
            <header className="po-list-appbar">
                <h1 className="po-list-title">{title}</h1>
                <p className="sr-only">{description}</p>
                {actions && <div className="po-list-actions">{actions}</div>}
            </header>
            <div className="po-list-workspace">{children}</div>
        </div>
    );
}

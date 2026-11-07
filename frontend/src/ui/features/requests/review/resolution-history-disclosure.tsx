import { ChevronRight } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { LineResolution } from '@/infra/api/po-automation/contracts/resolutions';
import { commonNamespace } from '@/infra/i18n/namespaces';
import { ResolutionHistory } from './resolution-history';
import './line-checks.css';

/** Recorded actions stay out of the way until someone opens them. */
export function ResolutionHistoryDisclosure({
    resolutions,
    showLine,
}: {
    resolutions: LineResolution[];
    showLine: boolean;
}) {
    const { t } = useTranslation(commonNamespace);
    const [open, setOpen] = useState(false);
    const bodyId = useId();
    if (resolutions.length === 0) return null;
    return (
        <div className="po-line-check-history">
            <button
                type="button"
                className="po-resolution-toggle"
                aria-expanded={open}
                aria-controls={open ? bodyId : undefined}
                onClick={() => setOpen((current) => !current)}
            >
                <ChevronRight size={14} className={open ? 'is-open' : undefined} aria-hidden="true" />
                {t('review.resolutions.title')}
                <span className="po-resolution-count">{resolutions.length}</span>
            </button>
            {open && (
                <div id={bodyId} className="po-resolution-body">
                    <ResolutionHistory resolutions={resolutions} showLine={showLine} />
                </div>
            )}
        </div>
    );
}

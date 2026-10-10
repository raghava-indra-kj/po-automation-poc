import { render, screen } from '@testing-library/react';
import i18next from 'i18next';
import type { ReactNode } from 'react';
import { I18nextProvider } from 'react-i18next';
import { FileText } from 'lucide-react';
import { beforeAll, describe, expect, it } from 'vitest';
import translations from '../../../public/locales/en/common.json';
import { DetailField } from './detail-field';
import { EmptyState } from './empty-state';
import { EntityAvatar } from './entity-avatar';
import { getEntityInitials } from './entity-initials';
import { SectionCard } from './section-card';
import { SourceBadge } from './source-badge';
import { StatusChip } from './status-chip';

const testI18n = i18next.createInstance();

beforeAll(async () => {
    await testI18n.init({
        lng: 'en',
        fallbackLng: 'en',
        defaultNS: 'common',
        resources: { en: { common: translations } },
        interpolation: { escapeValue: false },
    });
});

function translateUI(ui: ReactNode) {
    return render(<I18nextProvider i18n={testI18n}>{ui}</I18nextProvider>);
}

describe('composable shared UI', () => {
    it('separates the card shell from header, body and footer padding', () => {
        const { container } = render(
            <SectionCard>
                <SectionCard.Header title="PO Information" description="Verified values" icon={FileText} />
                <SectionCard.Body>
                    <p>PO-1047</p>
                </SectionCard.Body>
                <SectionCard.Footer>
                    <button type="button">Save Changes</button>
                </SectionCard.Footer>
            </SectionCard>,
        );

        const card = container.querySelector('.po-section-card');
        expect(card).toBeInTheDocument();
        expect(card?.querySelector(':scope > .po-section-card-header')).toBeInTheDocument();
        expect(card?.querySelector(':scope > .po-section-card-body')).toBeInTheDocument();
        expect(card?.querySelector(':scope > .po-section-card-footer')).toBeInTheDocument();
        expect(screen.getByRole('heading', { name: 'PO Information' })).toBeInTheDocument();
    });

    it('uses actual company initials and a document fallback if the buyer is unknown', () => {
        expect(getEntityInitials('Velvet Roots Beauty')).toBe('VR');
        expect(getEntityInitials('')).toBeNull();
        translateUI(
            <>
                <EntityAvatar name="Velvet Roots Beauty" />
                <EntityAvatar name={null} />
            </>,
        );
        expect(screen.getByRole('img', { name: 'Velvet Roots Beauty' })).toBeInTheDocument();
        expect(screen.getByRole('img', { name: 'Document' })).toBeInTheDocument();
    });

    it('maps real processing states and source identifiers into HeroUI components', () => {
        translateUI(
            <>
                <StatusChip status="PENDING_REVIEW" />
                <SourceBadge source="GMAIL" />
            </>,
        );
        expect(screen.getByText('To Review')).toBeInTheDocument();
        expect(screen.getByText('Gmail')).toBeInTheDocument();
    });

    it('renders missing values as a presentation-only placeholder', () => {
        translateUI(
            <>
                <DetailField label="GSTIN" value={null} />
                <EmptyState title="No requests" />
            </>,
        );
        expect(screen.getByText('GSTIN')).toBeInTheDocument();
        expect(screen.getByText('—')).toBeInTheDocument();
        expect(screen.getByText('No requests')).toBeInTheDocument();
    });
});

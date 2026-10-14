import { ChevronDown, ContactRound } from 'lucide-react';
import type { ContactDetails } from '@/infra/api/po-automation/contracts/contact';
import './contact-details.css';

export function ContactDetailsSection({ details }: { details: ContactDetails | null | undefined }) {
    if (!details) return null;
    const fields = [
        ['Contact Name', `${details.firstName} ${details.lastName}`],
        ['Company Name', details.companyName],
        ['Business Email', details.businessEmail],
        ['Phone', details.phone],
        [
            'Company Address',
            [
                details.streetAddress,
                details.city,
                details.postcode,
                details.country === 'IN' ? 'India' : details.country,
            ]
                .filter(Boolean)
                .join('\n'),
        ],
        ['Department', details.department],
        ['Job Title', details.jobTitle],
        ['Organisation Size', details.organisationSize],
        ['Industry', details.industry],
        ['Market Segment', details.marketSegment],
        ['Product Category', details.productCategory],
        ['Product', details.product],
        ['Quantity', details.quantity],
        ['Message', details.message],
    ].filter(([, value]) => value);
    return (
        <details className="po-contact-details">
            <summary>
                <ContactRound size={17} aria-hidden="true" />
                <span>Contact Details</span>
                <ChevronDown size={16} aria-hidden="true" />
            </summary>
            <dl>
                {fields.map(([label, value]) => (
                    <div key={label}>
                        <dt>{label}</dt>
                        <dd>{value}</dd>
                    </div>
                ))}
            </dl>
        </details>
    );
}

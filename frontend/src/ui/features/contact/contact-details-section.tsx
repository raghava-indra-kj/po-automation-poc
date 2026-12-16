import { ContactRound } from 'lucide-react';
import type { ContactDetails } from '@/infra/api/po-automation/contracts/contact';
import { ReviewSection } from '@/ui/features/requests/review/review-section';
import { ReviewField } from '@/ui/features/requests/review/review-field';

export function ContactDetailsSection({
    details,
    collapsed,
    onToggle,
}: {
    details: ContactDetails | null | undefined;
    collapsed: boolean;
    onToggle: () => void;
}) {
    if (!details) return null;
    const fields: [string, string, string | null][] = [
        ['firstName', 'First Name', details.firstName],
        ['lastName', 'Last Name', details.lastName],
        ['email', 'Email', details.email],
        ['phone', 'Phone', details.phone],
        ['companyName', 'Company Name', details.companyName],
        ['message', 'Message', details.message],
    ];
    return (
        <ReviewSection title="Contact Details" icon={ContactRound} collapsed={collapsed} onToggle={onToggle}>
            <div className="po-review-fields-container">
                <div className="po-review-field-grid">
                    {fields
                        .filter(([, , value]) => value)
                        .map(([path, label, value]) => (
                            <ReviewField
                                key={path}
                                path={`contact.${path}`}
                                label={label}
                                value={value ?? null}
                                kind={path === 'message' ? 'multiline' : undefined}
                                className={path === 'message' ? 'po-review-field-wide' : undefined}
                                isReadOnly
                                displayValue
                                onChange={() => undefined}
                            />
                        ))}
                </div>
            </div>
        </ReviewSection>
    );
}

import type { LucideIcon } from 'lucide-react';

type FeaturePlaceholderProps = { icon: LucideIcon; title: string; description: string };

/** An honest temporary state, replaced by backend-backed content in later steps. */
export function FeaturePlaceholder({ icon: Icon, title, description }: FeaturePlaceholderProps) {
    return (
        <section className="po-feature-placeholder" aria-label={title}>
            <div className="po-feature-placeholder-icon" aria-hidden="true">
                <Icon size={23} strokeWidth={1.7} />
            </div>
            <div className="po-feature-placeholder-copy">
                <h2>{title}</h2>
                <p>{description}</p>
            </div>
        </section>
    );
}

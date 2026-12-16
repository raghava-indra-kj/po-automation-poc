import { ArrowUpRight } from 'lucide-react';
import { Link } from 'react-router';

export function OpenAppLink() {
    return (
        <Link className="landing-button" to="/requests">
            Open App <ArrowUpRight size={17} aria-hidden="true" />
        </Link>
    );
}

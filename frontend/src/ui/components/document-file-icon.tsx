import { FileText } from 'lucide-react';
import { FaFileExcel, FaFilePdf, FaFileWord } from 'react-icons/fa6';

export function DocumentFileIcon({
    filename = '',
    size = 18,
    className,
}: {
    filename?: string;
    size?: number;
    className?: string;
}) {
    const extension = filename.toLowerCase().split('.').pop();
    const Icon =
        extension === 'pdf'
            ? FaFilePdf
            : extension === 'docx'
              ? FaFileWord
              : extension === 'xlsx'
                ? FaFileExcel
                : FileText;
    return <Icon size={size} className={className} aria-hidden="true" />;
}

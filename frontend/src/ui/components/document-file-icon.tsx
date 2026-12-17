import { FileText } from 'lucide-react';
import { FaFileExcel, FaFilePdf, FaFileWord } from 'react-icons/fa6';

// Brand colours of each format, used only when a caller asks for coloured icons.
const FORMAT_COLORS = { pdf: '#e2574c', docx: '#2b579a', xlsx: '#217346' } as const;

export function DocumentFileIcon({
    filename = '',
    size = 18,
    className,
    colored = false,
}: {
    filename?: string;
    size?: number;
    className?: string;
    colored?: boolean;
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
    const color = colored && extension && extension in FORMAT_COLORS ? FORMAT_COLORS[extension as keyof typeof FORMAT_COLORS] : undefined;
    return <Icon size={size} className={className} color={color} aria-hidden="true" />;
}

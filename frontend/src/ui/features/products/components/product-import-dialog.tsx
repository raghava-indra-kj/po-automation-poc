import { useId, useRef, useState } from 'react';
import { Button, Modal, Spinner, TextArea } from '@heroui/react';
import { Download, FileJson, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { formatDecimalFileSize } from '@/core/formatting/file-size';
import { getSafeErrorMessage } from '@/ui/components/get-safe-error-message';
import { useImportProducts } from '../products-queries';
import demoProducts from '../../../../../../backend/seeds/products.json';
import '../../requests/upload/upload.css';

export function ProductImportDialog({
    onClose,
    onImported,
}: {
    onClose: () => void;
    onImported: (count: number) => void;
}) {
    const { t } = useTranslation('common');
    const inputId = useId();
    const jsonId = useId();
    const fileInput = useRef<HTMLInputElement>(null);
    const [mode, setMode] = useState<'file' | 'json'>('file');
    const [jsonText, setJsonText] = useState('');
    const [file, setFile] = useState<File | null>(null);
    const [dragOver, setDragOver] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const importer = useImportProducts();
    function selectFile(selected: File | null) {
        if (!selected || importer.isPending) return;
        setError(null);
        if (!selected.name.toLowerCase().endsWith('.json') || selected.size === 0 || selected.size > 5 * 1024 * 1024) {
            setFile(null);
            setError(t('products.import.invalidFile'));
            if (fileInput.current) fileInput.current.value = '';
        } else {
            setFile(selected);
        }
    }
    function close() {
        if (!importer.isPending) onClose();
    }
    async function submit() {
        if (importer.isPending) return;
        setError(null);
        let selected = file;
        if (mode === 'json') {
            if (!jsonText.trim()) return;
            selected = new File([jsonText], 'products.json', { type: 'application/json' });
            if (selected.size > 5 * 1024 * 1024) {
                setError(t('products.import.jsonTooLarge'));
                return;
            }
            try {
                JSON.parse(jsonText.trim());
            } catch {
                setError(t('products.import.invalidJson'));
                return;
            }
        }
        if (!selected) return;
        try {
            const result = await importer.mutateAsync(selected);
            onImported(result.imported);
        } catch (cause) {
            setError(getSafeErrorMessage(cause) || t('products.import.failed'));
        }
    }
    return (
        <Modal>
            <Modal.Backdrop
                isOpen
                onOpenChange={(open) => {
                    if (!open) close();
                }}
                isDismissable={!importer.isPending}
                isKeyboardDismissDisabled={importer.isPending}
            >
                <Modal.Container size="md" placement="center" scroll="inside">
                    <Modal.Dialog
                        aria-label={t('products.import.title')}
                        className="po-upload-modal-dialog po-product-import"
                    >
                        <Modal.Header className="po-upload-modal-header">
                            <Modal.Heading className="po-upload-modal-heading">
                                {t('products.import.title')}
                            </Modal.Heading>
                            {!importer.isPending && <Modal.CloseTrigger />}
                        </Modal.Header>
                        <Modal.Body className="po-upload-modal-body">
                            <div className="po-upload-selection">
                                <p className="po-product-import-description">{t('products.import.description')}</p>
                                <div className="po-product-import-options">
                                    <div
                                        className="po-product-import-modes"
                                        role="group"
                                        aria-label={t('products.import.inputMethod')}
                                    >
                                        {(['file', 'json'] as const).map((value) => (
                                            <Button
                                                key={value}
                                                size="sm"
                                                variant={mode === value ? 'secondary' : 'tertiary'}
                                                aria-pressed={mode === value}
                                                isDisabled={importer.isPending}
                                                onPress={() => {
                                                    setMode(value);
                                                    setError(null);
                                                    setDragOver(false);
                                                }}
                                            >
                                                {t(
                                                    value === 'file'
                                                        ? 'products.import.uploadFile'
                                                        : 'products.import.pasteJson',
                                                )}
                                            </Button>
                                        ))}
                                    </div>
                                    <Button
                                        size="sm"
                                        variant="tertiary"
                                        className="po-product-import-demo"
                                        isDisabled={importer.isPending}
                                        onPress={() => {
                                            setJsonText(JSON.stringify(demoProducts, null, 2));
                                            setMode('json');
                                            setError(null);
                                            setDragOver(false);
                                        }}
                                    >
                                        {t('products.import.useDemo')}
                                    </Button>
                                </div>
                                {mode === 'json' && (
                                    <div className="po-product-import-editor">
                                        <label htmlFor={jsonId}>{t('products.import.jsonContent')}</label>
                                        <TextArea
                                            id={jsonId}
                                            className="po-product-import-json"
                                            rows={10}
                                            value={jsonText}
                                            disabled={importer.isPending}
                                            wrap="off"
                                            aria-invalid={Boolean(error)}
                                            aria-describedby={error ? `${jsonId}-error` : undefined}
                                            autoComplete="off"
                                            autoCapitalize="off"
                                            spellCheck={false}
                                            placeholder={'{\n  "products": [ ... ]\n}'}
                                            onChange={(event) => {
                                                setJsonText(event.target.value);
                                                setError(null);
                                            }}
                                        />
                                    </div>
                                )}
                                <div className="po-upload-selection" hidden={mode !== 'file'}>
                                    <input
                                        ref={fileInput}
                                        id={inputId}
                                        type="file"
                                        className="po-upload-file-input"
                                        aria-label={t('products.import.file')}
                                        accept=".json,application/json"
                                        disabled={importer.isPending}
                                        onChange={(event) => selectFile(event.target.files?.[0] ?? null)}
                                    />
                                    {file ? (
                                        <div className="po-upload-selected-file">
                                            <span className="po-upload-pdf-icon" aria-hidden="true">
                                                <FileJson size={24} />
                                            </span>
                                            <div className="po-upload-file-details">
                                                <span className="po-upload-selected-name" title={file.name}>
                                                    {file.name}
                                                </span>
                                                <small>{formatDecimalFileSize(file.size)}</small>
                                            </div>
                                            <Button
                                                size="sm"
                                                variant="tertiary"
                                                isIconOnly
                                                aria-label={t('products.import.removeFile')}
                                                isDisabled={importer.isPending}
                                                onPress={() => {
                                                    setFile(null);
                                                    setError(null);
                                                    if (fileInput.current) fileInput.current.value = '';
                                                }}
                                            >
                                                <X size={16} aria-hidden="true" />
                                            </Button>
                                        </div>
                                    ) : (
                                        <div
                                            className={`po-upload-dropzone${dragOver ? ' is-dragging' : ''}`}
                                            onDragEnter={(event) => {
                                                event.preventDefault();
                                                if (!importer.isPending) setDragOver(true);
                                            }}
                                            onDragOver={(event) => event.preventDefault()}
                                            onDragLeave={() => setDragOver(false)}
                                            onDrop={(event) => {
                                                event.preventDefault();
                                                setDragOver(false);
                                                if (importer.isPending) return;
                                                if (event.dataTransfer.files.length !== 1) {
                                                    setError(t('products.import.invalidFile'));
                                                    return;
                                                }
                                                selectFile(event.dataTransfer.files[0]);
                                            }}
                                        >
                                            <label htmlFor={inputId} className="po-upload-file-label">
                                                <span className="po-upload-pdf-icon" aria-hidden="true">
                                                    <FileJson size={28} />
                                                </span>
                                                <strong>{t('products.import.dropHint')}</strong>
                                                <span>
                                                    {t('products.import.or')}{' '}
                                                    <span className="po-upload-browse">
                                                        {t('products.import.chooseFile')}
                                                    </span>
                                                </span>
                                                <small className="po-upload-file-hint">
                                                    {t('products.import.allowedTypes')}
                                                </small>
                                            </label>
                                        </div>
                                    )}
                                </div>
                                <p className="po-product-import-rules">{t('products.import.rules')}</p>
                                {error && (
                                    <p id={`${jsonId}-error`} role="alert" className="po-upload-inline-error">
                                        {error}
                                    </p>
                                )}
                            </div>
                        </Modal.Body>
                        <Modal.Footer className="po-upload-modal-footer">
                            <Button size="sm" variant="secondary" onPress={close} isDisabled={importer.isPending}>
                                {t('products.actions.cancel')}
                            </Button>
                            <Button
                                size="sm"
                                variant="primary"
                                onPress={() => void submit()}
                                isDisabled={(mode === 'file' ? !file : !jsonText.trim()) || importer.isPending}
                                isPending={importer.isPending}
                            >
                                {importer.isPending ? <Spinner size="sm" /> : <Download size={16} aria-hidden="true" />}
                                {t(importer.isPending ? 'products.import.importing' : 'products.import.title')}
                            </Button>
                        </Modal.Footer>
                    </Modal.Dialog>
                </Modal.Container>
            </Modal.Backdrop>
        </Modal>
    );
}

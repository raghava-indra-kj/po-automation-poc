import { Button } from '@heroui/react';
import { Package } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { poApiUrl } from '@/infra/api/po-automation/client';
import './product-image.css';

/** Product picture, or a placeholder when there is none; `sm` is the small thumbnail used inside item lists. */
export function ProductImage({ url, size = 'md' }: { url?: string | null; size?: 'sm' | 'md' }) {
    const [failed, setFailed] = useState<string | null>(null);
    return (
        <span className="po-product-image" data-size={size} aria-hidden="true">
            {url && failed !== url ? (
                <img
                    src={
                        url.startsWith('blob:') || url.startsWith('https://')
                            ? url
                            : poApiUrl(url.replace('/api/v1', '') as `/${string}`)
                    }
                    alt=""
                    loading="lazy"
                    onError={() => setFailed(url)}
                />
            ) : (
                <Package size={size === 'sm' ? 16 : 22} />
            )}
        </span>
    );
}

export function ProductImageEditor({
    url,
    file,
    removed,
    disabled,
    onChange,
}: {
    url?: string | null;
    file: File | null;
    removed: boolean;
    disabled: boolean;
    onChange: (file: File | null, removed: boolean) => void;
}) {
    const { t } = useTranslation('common');
    const input = useRef<HTMLInputElement>(null);
    const [preview, setPreview] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    useEffect(() => {
        if (!file) return;
        const next = URL.createObjectURL(file);
        setPreview(next);
        return () => URL.revokeObjectURL(next);
    }, [file]);
    const shown = removed ? null : file ? preview : url;
    return (
        <div className="po-product-image-editor">
            <ProductImage url={shown} />
            <div>
                <label className="po-product-image-label">{t('products.image.label')}</label>
                <div className="po-product-image-actions">
                    <input
                        ref={input}
                        hidden
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        aria-label={t('products.image.upload')}
                        disabled={disabled}
                        onChange={(event) => {
                            const selected = event.target.files?.[0];
                            event.target.value = '';
                            if (!selected) return;
                            if (
                                selected.size > 5 * 1024 * 1024 ||
                                !['image/png', 'image/jpeg', 'image/webp'].includes(selected.type)
                            ) {
                                setError(t('products.image.invalid'));
                                return;
                            }
                            setError(null);
                            onChange(selected, false);
                        }}
                    />
                    <Button size="sm" variant="secondary" isDisabled={disabled} onPress={() => input.current?.click()}>
                        {t(shown ? 'products.image.replace' : 'products.image.upload')}
                    </Button>
                    {shown && (
                        <Button
                            size="sm"
                            variant="ghost"
                            isDisabled={disabled}
                            onPress={() => {
                                setError(null);
                                onChange(null, true);
                            }}
                        >
                            {t('products.image.remove')}
                        </Button>
                    )}
                </div>
                {error && (
                    <p role="alert" className="po-review-save-error">
                        {error}
                    </p>
                )}
            </div>
        </div>
    );
}

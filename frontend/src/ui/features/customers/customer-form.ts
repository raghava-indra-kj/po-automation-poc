import type { CustomerDetails, CustomerInput } from '@/infra/api/po-automation/contracts/customers';

export type AddressDraft = {
    key: string;
    id?: number;
    name: string;
    address: string;
    city: string;
    region: string;
    postalCode: string;
    isDefault: boolean;
};
export type CustomerDraft = { name: string; gstin: string; contactEmail: string; addresses: AddressDraft[] };

export type CustomerFormErrorKey =
    | 'customers.form.errors.required'
    | 'customers.form.errors.email'
    | 'customers.form.errors.addressRequired'
    | 'customers.form.errors.duplicateGstin'
    | 'customers.form.errors.duplicateEmail';

/** Field paths: `name`, `gstin`, `contactEmail`, and `addresses.0.address`. */
export type CustomerFormErrors = Record<string, CustomerFormErrorKey>;

let addressKeySequence = 0;

export function newAddressDraft(isDefault = false): AddressDraft {
    addressKeySequence += 1;
    return {
        key: `address-${addressKeySequence}`,
        name: '',
        address: '',
        city: '',
        region: '',
        postalCode: '',
        isDefault,
    };
}

export function emptyCustomerDraft(): CustomerDraft {
    return { name: '', gstin: '', contactEmail: '', addresses: [] };
}

export function customerDraftFromDetails(customer: CustomerDetails): CustomerDraft {
    return {
        name: customer.name,
        gstin: customer.gstin ?? '',
        contactEmail: customer.contactEmail ?? '',
        addresses: customer.addresses.map((address) => ({
            ...newAddressDraft(address.isDefault),
            id: address.id,
            name: address.name ?? '',
            address: address.address,
            city: address.city ?? '',
            region: address.region ?? '',
            postalCode: address.postalCode ?? '',
        })),
    };
}

const optional = (value: string) => value.trim() || null;

/** Mirrors the backend rules; GSTIN and email uniqueness is reported by the server. */
export function validateCustomerDraft(draft: CustomerDraft): {
    errors: CustomerFormErrors;
    input: CustomerInput | null;
} {
    const errors: CustomerFormErrors = {};
    if (!draft.name.trim()) errors.name = 'customers.form.errors.required';
    const email = draft.contactEmail.trim();
    if (email && (!email.includes('@') || /\s/.test(email))) errors.contactEmail = 'customers.form.errors.email';
    draft.addresses.forEach((address, index) => {
        if (!address.address.trim()) errors[`addresses.${index}.address`] = 'customers.form.errors.addressRequired';
    });
    if (Object.keys(errors).length > 0) return { errors, input: null };
    return {
        errors,
        input: {
            name: draft.name.trim(),
            gstin: optional(draft.gstin)?.toUpperCase() ?? null,
            contactEmail: optional(email)?.toLowerCase() ?? null,
            addresses: draft.addresses.map((address) => ({
                ...(address.id !== undefined ? { id: address.id } : {}),
                name: optional(address.name),
                address: address.address.trim(),
                city: optional(address.city),
                region: optional(address.region),
                postalCode: optional(address.postalCode),
                isDefault: address.isDefault,
            })),
        },
    };
}

import { describe, expect, it } from 'vitest';
import {
    customerDraftFromDetails,
    emptyCustomerDraft,
    newAddressDraft,
    validateCustomerDraft,
    type CustomerDraft,
} from './customer-form';

function draft(changes: Partial<CustomerDraft> = {}): CustomerDraft {
    return { ...emptyCustomerDraft(), name: ' Velvet Roots ', ...changes };
}

describe('customer form validation', () => {
    it('builds a trimmed API input, normalizing GSTIN and email and keeping address ids', () => {
        const result = validateCustomerDraft(
            draft({
                gstin: ' 27aabcv1234z1z5 ',
                contactEmail: ' Orders@Velvet.Example ',
                addresses: [
                    { ...newAddressDraft(true), id: 7, name: ' Warehouse ', address: ' Peenya ' },
                    { ...newAddressDraft(), address: 'HQ', city: 'Mumbai' },
                ],
            }),
        );
        expect(result.errors).toEqual({});
        expect(result.input).toEqual({
            name: 'Velvet Roots',
            gstin: '27AABCV1234Z1Z5',
            contactEmail: 'orders@velvet.example',
            addresses: [
                {
                    id: 7,
                    name: 'Warehouse',
                    address: 'Peenya',
                    city: null,
                    region: null,
                    postalCode: null,
                    isDefault: true,
                },
                { name: null, address: 'HQ', city: 'Mumbai', region: null, postalCode: null, isDefault: false },
            ],
        });
    });

    it('requires a name and address text and checks the email shape', () => {
        const result = validateCustomerDraft({
            ...emptyCustomerDraft(),
            contactEmail: 'not an email',
            addresses: [newAddressDraft(true)],
        });
        expect(result.input).toBeNull();
        expect(result.errors).toEqual({
            name: 'customers.form.errors.required',
            contactEmail: 'customers.form.errors.email',
            'addresses.0.address': 'customers.form.errors.addressRequired',
        });
    });

    it('starts an edit from the saved customer', () => {
        const result = customerDraftFromDetails({
            id: 3,
            name: 'Velvet Roots',
            gstin: null,
            contactEmail: null,
            createdAt: '2026-10-30T10:00:00Z',
            updatedAt: '2026-10-30T10:00:00Z',
            addresses: [
                { id: 9, name: null, address: 'Peenya', city: null, region: 'KA', postalCode: null, isDefault: true },
            ],
        });
        expect(result).toMatchObject({ name: 'Velvet Roots', gstin: '', contactEmail: '' });
        expect(result.addresses[0]).toMatchObject({
            id: 9,
            name: '',
            address: 'Peenya',
            region: 'KA',
            isDefault: true,
        });
    });
});

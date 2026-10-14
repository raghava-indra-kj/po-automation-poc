import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ContactOptions } from '@/infra/api/po-automation/contracts/contact';
import { getContactOptions, submitContactOrder } from '@/infra/api/po-automation/contact';
import { ApiError } from '@/infra/api/api-error';
import OrderRequestPage from './order-request-page';

vi.mock('@/infra/api/po-automation/contact', () => ({ getContactOptions: vi.fn(), submitContactOrder: vi.fn() }));
const options: ContactOptions = {
    version: '2026-10-14.v1',
    privacyVersion: '2026-10-14.v1',
    privacyText: 'I agree to the use of my contact details and purchase order to process this request.',
    country: 'IN',
    supplierName: 'Henkel India Pvt. Ltd.',
    maxUploadBytes: 20971520,
    available: true,
    groups: [
        {
            key: 'department',
            label: 'Department',
            parentKey: null,
            options: [
                { value: '111111111111', label: 'Engineering', parentValue: null },
                { value: '333333333333', label: 'Sales', parentValue: null },
            ],
        },
        {
            key: 'jobTitle',
            label: 'Job Title',
            parentKey: 'department',
            options: [{ value: '222222222222', label: 'Engineer', parentValue: '111111111111' }],
        },
    ],
};
const receipt = {
    requestReference: 'REQ-7K9M2X8P4Q6D',
    receivedAt: '2026-10-14T12:00:00Z',
    status: 'RECEIVED' as const,
};
beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(getContactOptions).mockResolvedValue(options);
    vi.mocked(submitContactOrder).mockResolvedValue(receipt);
    vi.stubGlobal('scrollTo', vi.fn());
});
afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
});
function open() {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    return render(
        <QueryClientProvider client={client}>
            <OrderRequestPage />
        </QueryClientProvider>,
    );
}
async function fill() {
    await screen.findByRole('heading', { name: 'Contact Details' });
    for (const [name, value] of [
        ['First Name', 'Priya'],
        ['Last Name', 'Nair'],
        ['Business Email', 'priya@example.com'],
        ['Phone', '+91 9876543210'],
        ['Company Name', 'Example Company'],
    ]) {
        fireEvent.change(screen.getByRole('textbox', { name: new RegExp(name) }), { target: { value } });
    }
    fireEvent.change(screen.getByLabelText('Purchase Order PDF'), {
        target: { files: [new File(['%PDF-1.4'], 'order.pdf', { type: 'application/pdf' })] },
    });
    fireEvent.click(screen.getByRole('checkbox'));
}

describe('standalone contact intake', () => {
    it('shows a separate public form and validates required fields before any submission', async () => {
        open();
        await screen.findByRole('heading', { name: 'Contact Details' });
        expect(screen.queryByText('Administrator')).not.toBeInTheDocument();
        expect(screen.queryByText('Reset Demo Data')).not.toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Submit Request' }));
        expect(await screen.findByText('Enter your first name.')).toBeInTheDocument();
        expect(screen.getByText('Attach your purchase order PDF.')).toBeInTheDocument();
        expect(submitContactOrder).not.toHaveBeenCalled();
        expect(screen.getByRole('textbox', { name: /First Name/ })).toHaveFocus();
    });

    it('receives a PDF and shows a receipt without exposing the staff workspace', async () => {
        open();
        await fill();
        fireEvent.click(screen.getByRole('button', { name: 'Submit Request' }));
        await screen.findByRole('heading', { name: 'Request Submitted' });
        expect(screen.getByText(receipt.requestReference)).toBeInTheDocument();
        expect(submitContactOrder).toHaveBeenCalledTimes(1);
        expect(vi.mocked(submitContactOrder).mock.calls[0][1]).toMatchObject({
            companyName: 'Example Company',
            privacyAccepted: true,
        });
        fireEvent.click(screen.getByRole('button', { name: 'Submit Another Request' }));
        expect(screen.getByRole('textbox', { name: /First Name/ })).toHaveValue('');
    });

    it('keeps input and the idempotency key after a network error for a safe retry', async () => {
        vi.mocked(submitContactOrder).mockRejectedValueOnce(new Error('network failed'));
        open();
        await fill();
        fireEvent.click(screen.getByRole('button', { name: 'Submit Request' }));
        expect(await screen.findByRole('alert')).toHaveTextContent('Your details are still here');
        expect(screen.getByRole('textbox', { name: /First Name/ })).toHaveValue('Priya');
        fireEvent.click(screen.getByRole('button', { name: 'Submit Request' }));
        await screen.findByRole('heading', { name: 'Request Submitted' });
        const calls = vi.mocked(submitContactOrder).mock.calls;
        expect(calls[0][4]).toBe(calls[1][4]);
    });

    it('disables controls during submission and prevents double clicks', async () => {
        let resolve!: (value: typeof receipt) => void;
        vi.mocked(submitContactOrder).mockImplementation(
            () =>
                new Promise((done) => {
                    resolve = done;
                }),
        );
        open();
        await fill();
        fireEvent.click(screen.getByRole('button', { name: 'Submit Request' }));
        await waitFor(() => expect(screen.getByRole('button', { name: /Submitting/ })).toBeDisabled());
        expect(screen.getByRole('textbox', { name: /First Name/ })).toBeDisabled();
        fireEvent.click(screen.getByRole('button', { name: /Submitting/ }));
        expect(submitContactOrder).toHaveBeenCalledTimes(1);
        await act(async () => resolve(receipt));
    });

    it('preserves the PDF and fields but requires acknowledgement of updated privacy text', async () => {
        vi.mocked(submitContactOrder).mockRejectedValueOnce(
            new ApiError({ kind: 'http', service: 'contact', status: 422, code: 'contact.form_changed' }),
        );
        open();
        await fill();
        fireEvent.click(screen.getByRole('button', { name: 'Submit Request' }));
        await screen.findByRole('button', { name: 'Refresh Form' });
        vi.mocked(getContactOptions).mockResolvedValue({
            ...options,
            privacyVersion: 'updated.v2',
            privacyText: 'Updated acknowledgement for order processing.',
        });
        fireEvent.click(screen.getByRole('button', { name: 'Refresh Form' }));
        await screen.findByText('Updated acknowledgement for order processing.');
        expect(screen.getByRole('checkbox')).not.toBeChecked();
        expect(screen.getByRole('textbox', { name: /First Name/ })).toHaveValue('Priya');
        expect(screen.getByText('order.pdf')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Submit Request' }));
        expect(submitContactOrder).toHaveBeenCalledTimes(1);
        fireEvent.click(screen.getByRole('checkbox'));
        fireEvent.click(screen.getByRole('button', { name: 'Submit Request' }));
        await screen.findByRole('heading', { name: 'Request Submitted' });
        expect(vi.mocked(submitContactOrder).mock.calls[1][3]).toBe('updated.v2');
    });

    it('clears a dependent job title when its department changes', async () => {
        const user = userEvent.setup();
        open();
        await fill();
        await user.click(screen.getByText('Company Details', { exact: true }));
        const job = screen.getByRole('button', { name: /Job Title/ });
        expect(job).toBeDisabled();
        await user.click(screen.getByLabelText('Department', { selector: 'button' }));
        await user.click(await screen.findByRole('option', { name: 'Engineering' }));
        await user.click(job);
        await user.click(await screen.findByRole('option', { name: 'Engineer' }));
        await user.click(screen.getByLabelText('Department', { selector: 'button' }));
        await user.click(await screen.findByRole('option', { name: 'Sales' }));
        expect(job).toHaveTextContent('Select Job Title');
        fireEvent.click(screen.getByRole('button', { name: 'Submit Request' }));
        await screen.findByRole('heading', { name: 'Request Submitted' });
        expect(vi.mocked(submitContactOrder).mock.calls[0][1].jobTitle).toBeUndefined();
    });

    it('shows unavailable service and catalogue loading failure with retry', async () => {
        vi.mocked(getContactOptions).mockRejectedValueOnce(new Error('offline'));
        open();
        await screen.findByText('Unable to Load the Form');
        vi.mocked(getContactOptions).mockResolvedValue({ ...options, available: false });
        fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));
        await screen.findByRole('heading', { name: 'Order Requests Are Temporarily Unavailable' });
        expect(screen.queryByRole('button', { name: 'Submit Request' })).not.toBeInTheDocument();
    });
});

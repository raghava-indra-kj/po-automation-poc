import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ContactConfig } from '@/infra/api/po-automation/contracts/contact';
import { getContactConfig, submitContactOrder } from '@/infra/api/po-automation/contact';
import OrderRequestPage from './order-request-page';

vi.mock('@/infra/api/po-automation/contact', () => ({ getContactConfig: vi.fn(), submitContactOrder: vi.fn() }));
const options: ContactConfig = { maxUploadBytes: 5242880, available: true };
const receipt = {
    requestReference: 'REQ-7K9M2X8P4Q6D',
    receivedAt: '2026-10-14T12:00:00Z',
    status: 'RECEIVED' as const,
};
beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(getContactConfig).mockResolvedValue(options);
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
        ['Email', 'priya@example.com'],
        ['Phone', '+91 9876543210'],
        ['Company Name', 'Example Company'],
    ]) {
        fireEvent.change(screen.getByRole('textbox', { name: new RegExp(name) }), { target: { value } });
    }
    fireEvent.change(screen.getByLabelText('Purchase order file'), {
        target: { files: [new File(['%PDF-1.4'], 'order.pdf', { type: 'application/pdf' })] },
    });
}

describe('standalone contact intake', () => {
    it('shows a separate public form and validates required fields before any submission', async () => {
        open();
        await screen.findByRole('heading', { name: 'Contact Details' });
        expect(screen.queryByText('Administrator')).not.toBeInTheDocument();
        expect(screen.queryByText('Reset Demo Data')).not.toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Submit Request' }));
        expect(await screen.findByText('Enter your first name.')).toBeInTheDocument();
        expect(screen.getByText('Attach your purchase order file.')).toBeInTheDocument();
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
        expect(vi.mocked(submitContactOrder).mock.calls[0][1]).toMatchObject({ companyName: 'Example Company' });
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
        expect(calls[0][2]).toBe(calls[1][2]);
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

    it('shows unavailable service and form configuration loading failure with retry', async () => {
        vi.mocked(getContactConfig).mockRejectedValueOnce(new Error('offline'));
        open();
        await screen.findByText('Unable to Load the Form');
        vi.mocked(getContactConfig).mockResolvedValue({ ...options, available: false });
        fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));
        await screen.findByRole('heading', { name: 'Order Requests Are Temporarily Unavailable' });
        expect(screen.queryByRole('button', { name: 'Submit Request' })).not.toBeInTheDocument();
    });
});

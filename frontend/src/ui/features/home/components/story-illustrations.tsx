import { motion } from 'motion/react';
import {
    ArrowRight,
    Upload,
    Search,
    ChevronDown,
    Check,
    CircleCheck,
    Database,
    FileText,
    Inbox,
    Mail,
    MousePointer2,
    PackageX,
    Paperclip,
    Send,
    Sparkles,
    X,
} from 'lucide-react';
import { APP_NAME } from '@/core/app-brand';
import { AppLogo } from '@/ui/components/app-logo';
import {
    customer,
    decisions,
    items,
    po,
    reviewStart,
    scenes,
    sceneIndex,
    orderAt,
    money,
    original,
    reviewed,
} from '../home-content';

type ArtworkProps = { index: number; seconds: number; guided: boolean; go: (index: number, offset?: number) => void };

function Product({ index }: { index: number }) {
    const { image } = items[index];
    return image ? <img src={image} alt="" className="product-art" /> : <PackageX className="product-art" />;
}

function WindowBar({ name = APP_NAME }: { name?: string }) {
    return (
        <div className="art-bar">
            <AppLogo />
            {name}
            <span className="window-dots" />
        </div>
    );
}

function Document({ scan = false, highlight = false }: { scan?: boolean; highlight?: boolean }) {
    return (
        <motion.div layoutId="attachment" className="art-paper">
            <strong>Purchase Order</strong>
            <div className="paper-info">
                <span>{po}</span>
                <span>16 Dec 2026</span>
            </div>
            <small>Customer</small>
            <b>{customer}</b>
            <div className="paper-row column-labels">
                <span>Product</span>
                <span>Qty</span>
                <span>Amount</span>
            </div>
            {items.map((item, i) => (
                <div key={item.name} className={'paper-row' + (highlight && i === 0 ? ' highlighted' : '')}>
                    <span>{item.name}</span>
                    <span>
                        {item.qty} {item.unit}
                    </span>
                    <span>₹{((item.qty * item.price) / 100).toLocaleString('en-IN')}</span>
                </div>
            ))}
            <div className="art-total">
                <span>Grand total incl. GST</span> {money(original.total)}
            </div>
            {scan && <div className="scan-beam" />}
        </motion.div>
    );
}

const formats = ['PDF', 'Word', 'Excel'];
function Mailbox({
    open,
    receipt,
    seconds,
    guided,
}: { open: boolean; receipt: boolean } & Pick<ArtworkProps, 'seconds' | 'guided'>) {
    return (
        <motion.div layoutId="mail" className="art-window inbox-window">
            <div className="art-bar">
                <Inbox />
                Inbox <span className="inbox-count">{open ? 'Purchase orders' : '3 new'}</span>
            </div>
            <div className="art-inside">
                {open ? (
                    <>
                        <div className="art-line">
                            <b className="art-avatar">PR</b>
                            <span>
                                Priya Rao<small>{customer}</small>
                            </span>
                            <Paperclip />
                        </div>
                        <h3>Purchase order for office supplies</h3>
                        <p>Please deliver these seven items to our Peenya office by 24 December.</p>
                        <motion.div layoutId="attachment" className="file-row">
                            <FileText />
                            {po}.pdf
                            {!receipt && (!guided || seconds > 6) && <Pointer />}
                        </motion.div>
                        {receipt && (
                            <div className="reply-bubble">
                                <span className="art-meta">Order Desk · Automatic reply</span>
                                <b>
                                    {guided && seconds < 6
                                        ? 'Processing attachment…'
                                        : 'We received your purchase order'}
                                </b>
                                {(!guided || seconds >= 6) && (
                                    <p>
                                        Thank you, Priya. We’ll review your order and let you know if anything needs
                                        attention.
                                    </p>
                                )}
                            </div>
                        )}
                    </>
                ) : (
                    ['Priya Rao', 'Arjun Mehta', 'Nisha Shah'].map((sender, i) => (
                        <div key={sender} className="art-line reveal-row">
                            <b className="art-avatar">{['PR', 'AM', 'NS'][i]}</b>
                            <span>
                                {sender}
                                <small>
                                    {
                                        [
                                            'Purchase order for office supplies',
                                            'December stationery order',
                                            'New purchase order',
                                        ][i]
                                    }
                                </small>
                            </span>
                            <motion.span
                                layoutId={'format' + i}
                                className={
                                    'format-tag format-' +
                                    i +
                                    (guided && seconds >= [4, 5.5, 6.9][i] && seconds < [5.5, 6.9, 8.3][i]
                                        ? ' emphasized'
                                        : '')
                                }
                            >
                                <Paperclip />
                                {formats[i]}
                            </motion.span>
                        </div>
                    ))
                )}
            </div>
        </motion.div>
    );
}
function CustomerReply({ accepted = false }: { accepted?: boolean }) {
    return (
        <div className="art-window customer-reply">
            <div className="art-bar">
                <Mail />
                Order Desk
                <span className={accepted ? 'issue matched' : 'issue'}>{accepted ? 'Accepted' : 'Under review'}</span>
            </div>
            <div className="art-inside">
                <h3>{accepted ? 'Your purchase order has been accepted' : 'Please check these six items'}</h3>
                <div className="art-meta">To Priya Rao · {customer}</div>
                <p>
                    {accepted ? 'Here’s what changed on' : 'We found these differences on'} <strong>{po}</strong>.
                </p>
                <table>
                    <thead>
                        <tr>
                            <th>Product</th>
                            <th>Your order</th>
                            <th>{accepted ? 'Accepted' : 'Our standard'}</th>
                        </tr>
                    </thead>
                    <tbody>
                        {decisions.map((choice, i) => (
                            <tr key={choice.action} className="reveal-row">
                                <th scope="row">{items[i + 1].name}</th>
                                <td>{choice.before}</td>
                                <td>{accepted ? choice.after : choice.standard}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
                <p>
                    {accepted
                        ? 'Please reply if you have questions about these changes.'
                        : 'To correct any details, reply with an updated purchase order.'}
                </p>
                <div className="art-ready">
                    <Send />
                    {accepted ? 'Order confirmation emailed to Priya' : 'Email sent to Priya'}
                </div>
            </div>
        </div>
    );
}

function Pointer() {
    return (
        <motion.span
            className="tour-pointer"
            layoutId="tour-pointer"
            transition={{ duration: 0.45 }}
            aria-hidden="true"
        >
            <MousePointer2 />
        </motion.span>
    );
}

function Entry({ seconds, guided }: { seconds: number; guided: boolean }) {
    const fields = ['A4 printing paper', '20 reams', '₹280', '18%'];
    return (
        <div className="transfer">
            <Document highlight />
            <div className="art-window result-window">
                <div className="art-bar">
                    <Database />
                    Manual ERP entry
                </div>
                <div className="art-inside">
                    {['Product', 'Quantity', 'Unit price', 'GST'].map((label, i) => {
                        const field = guided
                            ? Math.max(
                                  0,
                                  [2.3, 3.8, 4.5, 5].findLastIndex((t) => seconds >= t),
                              )
                            : 3;
                        return (
                            <div key={label} className={'art-field' + (field === i ? ' highlighted' : '')}>
                                <small>{label}</small>
                                {field >= i ? fields[i] : '…'}
                                {field === i && <Pointer />}
                            </div>
                        );
                    })}
                    <div className="art-meta">1 of 7 items</div>
                </div>
            </div>
        </div>
    );
}

function Requests({ index, seconds, guided, go }: ArtworkProps) {
    const id = scenes[index].id;
    const ready = id === 'open';
    const intro = id === 'software';
    const upload = id === 'requests' && seconds > 6.5;
    return (
        <motion.div layoutId="workspace" className="art-window tour-requests">
            <WindowBar name="Requests" />
            <div className="art-inside">
                <div className="art-split">
                    <h3>Incoming orders</h3>
                    <span className={'art-review' + (upload ? ' highlighted' : '')}>
                        <Upload />
                        Upload purchase order{upload && <Pointer />}
                    </span>
                </div>
                {intro ? (
                    <div className="tour-introduction">
                        <AppLogo />
                        <h3>Purchase Order Automation</h3>
                        <div className="art-split">
                            {['Receive', 'Extract', 'Review', 'Accept'].map((label, i) => (
                                <span
                                    key={label}
                                    className={
                                        'issue ' +
                                        (!guided || seconds >= [5, 8.5, 10.5, 12.5][i] ? 'checking' : 'waiting')
                                    }
                                >
                                    {label}
                                </span>
                            ))}
                        </div>
                    </div>
                ) : (
                    <div className="art-line">
                        <Mail />
                        <span>
                            {customer}
                            <small>{po} · Email</small>
                        </span>
                        {ready ? (
                            <>
                                <span className="issue">To Review</span>
                                <button className="art-button" onClick={() => go(sceneIndex('compare'))}>
                                    Review{(!guided || seconds > 2) && <Pointer />}
                                </button>
                            </>
                        ) : (
                            <span className="issue checking">
                                <Sparkles /> Processing
                            </span>
                        )}
                    </div>
                )}
            </div>
        </motion.div>
    );
}

function Details({ index, seconds, guided }: ArtworkProps) {
    const linked = scenes[index].id === 'customer';
    const fields = [
        ['Order number', po],
        ['Customer', customer],
        ['Supplier', 'Oakridge Office Supplies'],
        ['Delivery address', 'Peenya, Bengaluru 560058'],
        ['Printing paper · 1 of 7', '20 reams × ₹280 · 18% GST'],
    ];
    const focus = linked ? (seconds < 3.4 ? 1 : 3) : [7, 9, 9.6, 11, 11.9].findLastIndex((t) => seconds >= t);
    return (
        <div className="tour-compare">
            <Document scan={!linked && guided && seconds > 2.8 && seconds < 6.8} highlight={focus === 4} />
            <div className="tour-fields">
                <h3>{linked ? 'Customer details' : 'Extracted details'}</h3>
                {fields.map(([label, value], i) => {
                    const matched = linked && (i === 1 || (i === 3 && (!guided || seconds >= 3.4)));
                    return (
                        <div
                            key={label}
                            className={
                                'art-field' + (matched ? ' verified' : guided && i === focus ? ' highlighted' : '')
                            }
                        >
                            <small>
                                {label}
                                {matched && (
                                    <b>
                                        <CircleCheck /> Linked
                                    </b>
                                )}
                            </small>
                            {value}
                        </div>
                    );
                })}
            </div>
        </div>
    );
}

function Status({ remaining }: { remaining: number }) {
    return (
        <span className={remaining ? 'issue' : 'art-ready'}>
            {remaining ? (
                remaining + ' exception' + (remaining === 1 ? '' : 's') + ' left'
            ) : (
                <>
                    <CircleCheck /> All resolved
                </>
            )}
        </span>
    );
}

function Review({ index, seconds, guided, go }: ArtworkProps) {
    const id = scenes[index].id;
    const line = index - reviewStart;
    const choice = decisions[line - 1];
    const applied = !!choice && seconds >= choice.applyAt;
    const resolved = Math.max(0, applied ? line : line - 1);
    const order = orderAt(resolved);
    const checking = id === 'checks' && guided && seconds < 11.7;
    const returnToItemsAt = 10.1;
    const openMappingAt = 7.6;
    const openRemovalAt = 5.2;
    const notify = id === 'differences' && (!guided || (seconds >= 2.7 && seconds < returnToItemsAt));
    const showRule = choice && (!guided || seconds >= choice.ruleAt);
    const proposed = choice && (!guided || seconds >= choice.proposeAt);
    const mapping = line === 5 && seconds >= openMappingAt && !applied;
    const removing = line === 6 && seconds >= openRemovalAt && !applied;
    const dialog = notify || mapping || removing;
    const focus = checking ? [0, 6.8, 8.6, 9.5, 10.7].findLastIndex((t) => seconds >= t) : -1;
    const firstVisible = Math.min(3, Math.max(0, line - 1));
    const click = () => {
        if (!choice || applied) go(index + 1);
        else if (line === 5 && !mapping) go(index, openMappingAt);
        else if (line === 6 && !removing) go(index, openRemovalAt);
        else go(index, choice.applyAt);
    };
    return (
        <>
            <div className="tour-review" inert={dialog}>
                <div className="art-split tour-subhead">
                    <b>{order.rows.length} products</b>
                    {checking ? (
                        <span className="issue checking">Checking catalog</span>
                    ) : (
                        <Status remaining={decisions.length - resolved} />
                    )}
                </div>
                <div className="tour-viewport">
                    <div className="tour-lines" style={{ transform: 'translateY(-' + firstVisible * 6.2 + 'cqw)' }}>
                        {items.map((item, i) => {
                            const row = order.rows[i];
                            const active = i === line;
                            const ok = i <= resolved;
                            return (
                                <div key={item.name} className={'tour-item' + (active ? ' expanded' : '')}>
                                    <button
                                        className={'tour-line' + (i === focus ? ' highlighted' : '')}
                                        tabIndex={line >= 0 && (i < firstVisible || i > firstVisible + 3) ? -1 : 0}
                                        aria-label={item.name}
                                        aria-expanded={active}
                                        onClick={() => go(reviewStart + i)}
                                    >
                                        <Product index={i} />
                                        <b>{item.name}</b>
                                        <span>{row ? row.qty + ' ' + row.unit : 'Excluded'}</span>
                                        <span className={'issue ' + (checking ? 'checking' : ok ? 'matched' : '')}>
                                            {checking
                                                ? [
                                                      'Product code',
                                                      'Price & discount',
                                                      'Unit',
                                                      'Carton size',
                                                      'Tax rate',
                                                      'Product code',
                                                      'Availability',
                                                  ][i]
                                                : !row
                                                  ? 'Removed'
                                                  : ok && i > 0
                                                    ? 'Resolved'
                                                    : item.issue}
                                        </span>
                                        <ChevronDown />
                                        {((active && guided && seconds < 1.3) ||
                                            (id === 'differences' && seconds >= returnToItemsAt && i === 0)) && (
                                            <Pointer />
                                        )}
                                    </button>
                                    {active && (
                                        <div className="tour-expanded">
                                            {choice ? (
                                                <>
                                                    <div className="art-split">
                                                        <div className="art-field">
                                                            <small>On the order</small>
                                                            {choice.before}
                                                        </div>
                                                        <ArrowRight />
                                                        <div
                                                            className={
                                                                'art-field ' + (applied ? 'verified' : 'highlighted')
                                                            }
                                                        >
                                                            <small>
                                                                {applied
                                                                    ? 'Reviewed'
                                                                    : proposed
                                                                      ? 'Proposed'
                                                                      : 'Catalog'}
                                                            </small>
                                                            {proposed
                                                                ? choice.after
                                                                : showRule
                                                                  ? choice.standard
                                                                  : 'Checking…'}
                                                        </div>
                                                    </div>
                                                    <div className="tour-action">
                                                        <span>
                                                            {applied
                                                                ? choice.note
                                                                : showRule
                                                                  ? [
                                                                        '2% off at 100 pens',
                                                                        '1 box = 10 notebooks',
                                                                        '10 markers per carton',
                                                                        'Catalog rate · 18% GST',
                                                                        'Search by description',
                                                                        'Outside our catalog',
                                                                    ][line - 1]
                                                                  : item.issue}
                                                        </span>
                                                        <button
                                                            className={
                                                                'art-button' + (line === 6 && !applied ? ' remove' : '')
                                                            }
                                                            onClick={click}
                                                        >
                                                            {applied ? 'Next item' : choice.action}
                                                            {!applied &&
                                                                (!guided ||
                                                                    seconds >=
                                                                        (line === 5
                                                                            ? 6
                                                                            : line === 6
                                                                              ? 4.6
                                                                              : choice.applyAt - 1.4)) && <Pointer />}
                                                        </button>
                                                    </div>
                                                </>
                                            ) : (
                                                <>
                                                    <div className="art-split paper-checks">
                                                        {['Product', '20 reams', '₹280 per ream', '18% GST'].map(
                                                            (value, j) => (
                                                                <span
                                                                    key={value}
                                                                    className={
                                                                        !guided || seconds >= [5.1, 6, 7, 7.9][j]
                                                                            ? 'verified'
                                                                            : ''
                                                                    }
                                                                >
                                                                    <Check />
                                                                    {value}
                                                                </span>
                                                            ),
                                                        )}
                                                    </div>
                                                    <div className="tour-action">
                                                        <span>4 full packs · ₹5,600</span>
                                                        <button className="art-button" onClick={click}>
                                                            Next item{(!guided || seconds > 10) && <Pointer />}
                                                        </button>
                                                    </div>
                                                </>
                                            )}
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                </div>
                <div className="art-total">
                    <span>Order total with tax</span>
                    <b key={order.total}>{money(order.total)}</b>
                </div>
            </div>
            {dialog && (
                <div className="tour-overlay">
                    {notify ? (
                        <>
                            <CustomerReply />
                            <button
                                className="tour-close"
                                aria-label="Return to products"
                                onClick={() => go(index, returnToItemsAt)}
                            >
                                <X />
                            </button>
                        </>
                    ) : (
                        <div className="art-window">
                            <WindowBar name={mapping ? 'Map to existing product' : 'Remove coffee beans?'} />
                            <div className="art-inside">
                                {mapping ? (
                                    <>
                                        <div className="art-field">
                                            <Search /> Paper clips
                                        </div>
                                        <div className="art-line">
                                            <Product index={5} />
                                            <span>
                                                Paper clips, box of 100<small>OFF-CLIPS-100</small>
                                            </span>
                                        </div>
                                    </>
                                ) : (
                                    <p>
                                        Exclude 5 bags from the reviewed order? Priya’s original document stays on file.
                                    </p>
                                )}
                                <div className="tour-action">
                                    <button className="art-review" onClick={() => go(index)}>
                                        Cancel
                                    </button>
                                    <button className={'art-button' + (removing ? ' remove' : '')} onClick={click}>
                                        {mapping ? 'Link product' : 'Confirm removal'}
                                        <Pointer />
                                    </button>
                                </div>
                            </div>
                        </div>
                    )}
                </div>
            )}
        </>
    );
}

function Summary({ index, seconds, guided, go }: ArtworkProps) {
    const id = scenes[index].id;
    const terms = id !== 'totals';
    const confirmationAt = 7.5;
    const accepted = id === 'approve' && seconds >= 2.9;
    const notify = accepted && seconds >= confirmationAt;
    const details = [
        ['Requested delivery', '24 Dec 2026'],
        ['Delivery instructions', 'Deliver all items together, 09:00 to 12:00.'],
        ['Payment terms', 'Net 30 days from invoice date.'],
        ['Notes', 'Quote the order number on the delivery note and invoice.'],
    ];
    const focus = id === 'terms' ? [2.5, 4.4, 5.6, 6.6].findLastIndex((t) => seconds >= t) : -1;
    return (
        <>
            <div className="tour-summary" inert={notify}>
                <div className="art-split tour-subhead">
                    <b>6 products</b>
                    <span className="art-ready">
                        <CircleCheck />
                        {accepted ? 'Accepted' : 'All six exceptions resolved'}
                    </span>
                </div>
                <div className="tour-viewport">
                    <div className="tour-lines" style={{ transform: terms ? 'translateY(-34cqw)' : 'none' }}>
                        <div className="tour-math">
                            {[
                                ['Order summary', 'Original', 'Reviewed'],
                                ['Subtotal', money(original.subtotal), money(reviewed.subtotal)],
                                ['GST', money(original.tax), money(reviewed.tax)],
                                ['Grand total', money(original.total), money(reviewed.total)],
                            ].map(([label, before, after], i) => (
                                <div
                                    className={
                                        'summary-row' +
                                        (!terms &&
                                        guided &&
                                        seconds >= 6.5 &&
                                        (seconds < 9.5 ? 1 : seconds < 11 ? 2 : seconds < 13 ? 1 : 3) === i
                                            ? ' highlighted'
                                            : '')
                                    }
                                    key={label}
                                >
                                    <span>{label}</span>
                                    <span>{before}</span>
                                    <b>{after}</b>
                                </div>
                            ))}
                        </div>
                        <h3>Delivery &amp; terms</h3>
                        {details.map(([label, value], i) => (
                            <div className={'term' + (focus === i ? ' highlighted' : '')} key={label}>
                                <small>{label}</small>
                                {value}
                            </div>
                        ))}
                    </div>
                </div>
                <div className="tour-action">
                    <b>{money(reviewed.total)} incl. GST</b>
                    {!terms ? (
                        <button className="art-review" onClick={() => go(index + 1)}>
                            Review terms
                        </button>
                    ) : accepted ? (
                        <button className="art-button" onClick={() => go(sceneIndex('accepted'))}>
                            Open order
                        </button>
                    ) : (
                        <button className="art-button" onClick={() => go(sceneIndex('approve'), confirmationAt)}>
                            Accept{id === 'approve' && <Pointer />}
                        </button>
                    )}
                </div>
            </div>
            {notify && (
                <div className="tour-overlay">
                    <CustomerReply accepted />
                    <button className="tour-close" aria-label="Open accepted order" onClick={() => go(index + 1)}>
                        <X />
                    </button>
                </div>
            )}
        </>
    );
}

function Accepted({ go, index, seconds, guided }: ArtworkProps) {
    const sync = scenes[index].id === 'sync';
    const focus = guided && !sync ? [3.4, 5.4, 6.9, 8.4, 10.3].findLastIndex((t) => seconds >= t) : -1;
    return (
        <div className="tour-accepted">
            <div className="art-split tour-subhead">
                <span className="art-ready">
                    <CircleCheck /> Accepted
                </span>
                <button
                    className={'art-review' + (focus === 4 ? ' highlighted' : '')}
                    onClick={() => go(sceneIndex('compare'))}
                >
                    View request
                </button>
            </div>
            <table>
                <thead>
                    <tr>
                        {['Product code', 'Quantity', 'Unit price', 'GST'].map((s, i) => (
                            <th className={i === focus ? 'highlighted' : ''} key={s}>
                                {s}
                            </th>
                        ))}
                    </tr>
                </thead>
                <tbody>
                    {reviewed.rows.map((row, i) => (
                        <tr key={row.code}>
                            <td>
                                <Product index={i} />
                                {row.code}
                            </td>
                            <td>
                                {row.qty} {row.unit}
                            </td>
                            <td>{money(row.price)}</td>
                            <td>{row.tax}%</td>
                        </tr>
                    ))}
                </tbody>
            </table>
            <div className="tour-action">
                <b>{money(reviewed.total)} incl. GST</b>
                <button className="art-button" onClick={() => go(sceneIndex('sync'), 3)}>
                    Sync with ERP{sync && <Pointer />}
                </button>
            </div>
            {sync && (!guided || seconds >= 2.8) && (
                <div className="tour-overlay">
                    <div className="art-window tour-sync">
                        <div className="art-bar">
                            <Database /> ERP · Sales order
                        </div>
                        <div className="art-inside">
                            <h3>{customer}</h3>
                            <p>{po} · 6 approved products</p>
                            <div className="art-total">
                                <span>Order total</span>
                                {money(reviewed.total)}
                            </div>
                            <div className="art-ready">
                                <CircleCheck /> Ready to sync
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}

function Workspace(props: ArtworkProps) {
    const id = scenes[props.index].id;
    const approved = id === 'accepted' || id === 'sync';
    const details = id === 'compare' || id === 'customer';
    const summary = id === 'totals' || id === 'terms' || id === 'approve';
    return (
        <motion.div layoutId="workspace" className="art-window tour-workspace">
            <WindowBar name={approved ? 'Purchase Orders' : 'Requests'} />
            <div className="tour-heading">
                <b>{customer}</b>
                <small>{po}</small>
            </div>
            {details ? (
                <Details {...props} />
            ) : summary ? (
                <Summary {...props} />
            ) : approved ? (
                <Accepted {...props} />
            ) : (
                <Review {...props} />
            )}
        </motion.div>
    );
}

function Outcome() {
    return (
        <div className="transfer">
            <Document />
            <div className="art-window result-window">
                <WindowBar name="Sales order details" />
                <div className="art-inside">
                    <h3>{customer}</h3>
                    <div className="art-meta">{po}</div>
                    {reviewed.rows.map((row, i) => (
                        <div className="art-line" key={row.code}>
                            <Product index={i} />
                            <span>{items[i].name}</span>
                            <span>
                                {row.qty} {row.unit}
                            </span>
                        </div>
                    ))}
                    <div className="art-total">
                        <span>Grand total</span>
                        {money(reviewed.total)}
                    </div>
                </div>
            </div>
            <div className="transfer-symbol">
                <ArrowRight />
            </div>
        </div>
    );
}

export function StoryIllustration(props: ArtworkProps) {
    const id = scenes[props.index].id;
    switch (id) {
        case 'inbox':
        case 'priya':
        case 'receipt':
            return <Mailbox {...props} open={id !== 'inbox'} receipt={id === 'receipt'} />;
        case 'manual':
            return <Entry {...props} />;
        case 'software':
        case 'requests':
        case 'open':
            return <Requests {...props} />;
        case 'closing':
            return <Outcome />;
        default:
            return <Workspace {...props} />;
    }
}

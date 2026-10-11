CREATE TABLE alembic_version (
    version_num VARCHAR(32) NOT NULL,
    CONSTRAINT alembic_version_pkc PRIMARY KEY (version_num)
);

-- Running upgrade  -> 0001_initial_schema

CREATE TABLE gmail_connections (
    google_account_id VARCHAR(255) COLLATE utf8mb4_bin NOT NULL,
    email VARCHAR(320) NOT NULL,
    status VARCHAR(24) NOT NULL DEFAULT 'CONNECTED',
    access_token_encrypted TEXT,
    refresh_token_encrypted TEXT,
    token_expires_at DATETIME(6),
    last_synced_at DATETIME(6),
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    CONSTRAINT pk_gmail_connections PRIMARY KEY (id),
    CONSTRAINT ck_gmail_connections_gc_status CHECK (status IN ('CONNECTED', 'DISCONNECTED', 'REAUTH_REQUIRED')),
    CONSTRAINT uq_gc_account UNIQUE (google_account_id)
)ENGINE=InnoDB;

CREATE TABLE gmail_sync_runs (
    connection_id BIGINT UNSIGNED NOT NULL,
    gmail_query VARCHAR(1024) NOT NULL,
    status VARCHAR(24) NOT NULL DEFAULT 'RUNNING',
    pages_fetched INTEGER UNSIGNED NOT NULL DEFAULT '0',
    messages_discovered INTEGER UNSIGNED NOT NULL DEFAULT '0',
    new_messages INTEGER UNSIGNED NOT NULL DEFAULT '0',
    error_code VARCHAR(100),
    error_message TEXT,
    http_status SMALLINT UNSIGNED,
    started_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    finished_at DATETIME(6),
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    CONSTRAINT pk_gmail_sync_runs PRIMARY KEY (id),
    CONSTRAINT ck_gmail_sync_runs_gsr_status CHECK (status IN ('RUNNING', 'SUCCEEDED', 'PARTIAL', 'FAILED')),
    CONSTRAINT fk_gmail_sync_runs_connection_id_gmail_connections FOREIGN KEY(connection_id) REFERENCES gmail_connections (id) ON DELETE RESTRICT
)ENGINE=InnoDB;

CREATE INDEX idx_gsr_connection_started ON gmail_sync_runs (connection_id, started_at);

CREATE TABLE gmail_messages (
    connection_id BIGINT UNSIGNED NOT NULL,
    first_seen_sync_run_id BIGINT UNSIGNED NOT NULL,
    gmail_message_id VARCHAR(128) COLLATE utf8mb4_bin NOT NULL,
    gmail_thread_id VARCHAR(128) COLLATE utf8mb4_bin,
    received_at DATETIME(6),
    fetched_at DATETIME(6),
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    CONSTRAINT pk_gmail_messages PRIMARY KEY (id),
    CONSTRAINT fk_gmail_messages_connection_id_gmail_connections FOREIGN KEY(connection_id) REFERENCES gmail_connections (id) ON DELETE RESTRICT,
    CONSTRAINT fk_gmail_messages_first_seen_sync_run_id_gmail_sync_runs FOREIGN KEY(first_seen_sync_run_id) REFERENCES gmail_sync_runs (id) ON DELETE RESTRICT,
    CONSTRAINT uq_gm_message UNIQUE (connection_id, gmail_message_id)
)ENGINE=InnoDB;

CREATE INDEX idx_gm_first_run ON gmail_messages (first_seen_sync_run_id);

CREATE TABLE source_documents (
    source VARCHAR(16) NOT NULL,
    gmail_message_record_id BIGINT UNSIGNED,
    gmail_part_key VARCHAR(255) COLLATE utf8mb4_bin,
    gmail_attachment_id VARCHAR(512) COLLATE utf8mb4_bin,
    original_filename VARCHAR(255),
    mime_type VARCHAR(150),
    file_size_bytes BIGINT UNSIGNED,
    storage_key VARCHAR(512),
    file_sha256 CHAR(64) CHARACTER SET ascii COLLATE ascii_bin,
    classification VARCHAR(8),
    received_at DATETIME(6) NOT NULL,
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    CONSTRAINT pk_source_documents PRIMARY KEY (id),
    CONSTRAINT ck_source_documents_sd_source_reference CHECK ((source = 'GMAIL' AND gmail_message_record_id IS NOT NULL AND gmail_part_key IS NOT NULL) OR (source = 'UPLOAD' AND gmail_message_record_id IS NULL AND gmail_part_key IS NULL AND gmail_attachment_id IS NULL)),
    CONSTRAINT ck_source_documents_sd_classification CHECK (classification IS NULL OR classification IN ('PO', 'NOT_PO')),
    CONSTRAINT ck_source_documents_sd_source CHECK (source IN ('GMAIL', 'UPLOAD')),
    CONSTRAINT ck_source_documents_sd_file_size CHECK (file_size_bytes IS NULL OR file_size_bytes > 0),
    CONSTRAINT fk_source_documents_gmail_message_record_id_gmail_messages FOREIGN KEY(gmail_message_record_id) REFERENCES gmail_messages (id) ON DELETE CASCADE,
    CONSTRAINT uq_sd_gmail_part UNIQUE (gmail_message_record_id, gmail_part_key)
)ENGINE=InnoDB;

CREATE INDEX idx_sd_classification ON source_documents (classification);

CREATE INDEX idx_sd_source_received ON source_documents (source, received_at);

CREATE TABLE po_requests (
    source_document_id BIGINT UNSIGNED NOT NULL,
    status VARCHAR(24) NOT NULL DEFAULT 'PROCESSING',
    sender_email VARCHAR(320),
    email_subject VARCHAR(500),
    extraction_warnings JSON,
    rejection_reason TEXT,
    reviewed_at DATETIME(6),
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    po_number VARCHAR(100),
    po_date DATE,
    currency CHAR(3),
    buyer_name VARCHAR(255),
    buyer_address TEXT,
    buyer_gstin VARCHAR(20),
    supplier_name VARCHAR(255),
    supplier_address TEXT,
    supplier_gstin VARCHAR(20),
    bill_to_name VARCHAR(255),
    bill_to_address TEXT,
    ship_to_name VARCHAR(255),
    ship_to_address TEXT,
    subtotal DECIMAL(18, 2),
    discount_amount DECIMAL(18, 2),
    tax_rate DECIMAL(7, 4),
    tax_amount DECIMAL(18, 2),
    grand_total DECIMAL(18, 2),
    requested_delivery_date DATE,
    delivery_instructions TEXT,
    payment_terms TEXT,
    notes TEXT,
    updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    CONSTRAINT pk_po_requests PRIMARY KEY (id),
    CONSTRAINT ck_po_requests_pr_status CHECK (status IN ('PROCESSING', 'PENDING_REVIEW', 'ACCEPTED', 'REJECTED', 'FAILED')),
    CONSTRAINT fk_po_requests_source_document_id_source_documents FOREIGN KEY(source_document_id) REFERENCES source_documents (id) ON DELETE RESTRICT,
    CONSTRAINT uq_pr_source_document UNIQUE (source_document_id)
)ENGINE=InnoDB;

CREATE INDEX idx_pr_po_number ON po_requests (po_number);

CREATE INDEX idx_pr_status_created ON po_requests (status, created_at);

CREATE TABLE processing_jobs (
    gmail_message_record_id BIGINT UNSIGNED,
    source_document_id BIGINT UNSIGNED,
    stage VARCHAR(24) NOT NULL,
    status VARCHAR(24) NOT NULL DEFAULT 'PENDING',
    attempt_count INTEGER UNSIGNED NOT NULL DEFAULT '0',
    max_attempts SMALLINT UNSIGNED NOT NULL DEFAULT '3',
    next_attempt_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    lease_expires_at DATETIME(6),
    last_error_code VARCHAR(100),
    last_error_message TEXT,
    completed_at DATETIME(6),
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    CONSTRAINT pk_processing_jobs PRIMARY KEY (id),
    CONSTRAINT ck_processing_jobs_pj_stage_subject CHECK ((stage = 'FETCH_MESSAGE' AND gmail_message_record_id IS NOT NULL AND source_document_id IS NULL) OR (stage IN ('DOWNLOAD', 'IDENTIFY', 'EXTRACT') AND source_document_id IS NOT NULL AND gmail_message_record_id IS NULL)),
    CONSTRAINT ck_processing_jobs_pj_status CHECK (status IN ('PENDING', 'RUNNING', 'RETRY_WAIT', 'SUCCEEDED', 'FAILED')),
    CONSTRAINT ck_processing_jobs_pj_max_attempts CHECK (max_attempts > 0),
    CONSTRAINT fk_processing_jobs_gmail_message_record_id_gmail_messages FOREIGN KEY(gmail_message_record_id) REFERENCES gmail_messages (id) ON DELETE CASCADE,
    CONSTRAINT fk_processing_jobs_source_document_id_source_documents FOREIGN KEY(source_document_id) REFERENCES source_documents (id) ON DELETE CASCADE,
    CONSTRAINT uq_pj_message_stage UNIQUE (gmail_message_record_id, stage),
    CONSTRAINT uq_pj_document_stage UNIQUE (source_document_id, stage)
)ENGINE=InnoDB;

CREATE INDEX idx_pj_due ON processing_jobs (status, next_attempt_at);

CREATE TABLE po_request_items (
    request_id BIGINT UNSIGNED NOT NULL,
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    line_number INTEGER UNSIGNED NOT NULL,
    product_code VARCHAR(100),
    description TEXT,
    hsn_code VARCHAR(20),
    quantity DECIMAL(18, 3),
    uom VARCHAR(40),
    pack_size VARCHAR(100),
    unit_price DECIMAL(18, 4),
    tax_rate DECIMAL(7, 4),
    line_amount DECIMAL(18, 2),
    CONSTRAINT pk_po_request_items PRIMARY KEY (id),
    CONSTRAINT ck_po_request_items_pri_line CHECK (line_number > 0),
    CONSTRAINT fk_po_request_items_request_id_po_requests FOREIGN KEY(request_id) REFERENCES po_requests (id) ON DELETE CASCADE,
    CONSTRAINT uq_pri_line UNIQUE (request_id, line_number)
)ENGINE=InnoDB;

CREATE TABLE processing_attempts (
    job_id BIGINT UNSIGNED NOT NULL,
    attempt_number INTEGER UNSIGNED NOT NULL,
    status VARCHAR(16) NOT NULL DEFAULT 'RUNNING',
    started_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    finished_at DATETIME(6),
    error_code VARCHAR(100),
    error_message TEXT,
    error_details JSON,
    is_retryable BOOL NOT NULL DEFAULT '0',
    http_status SMALLINT UNSIGNED,
    provider VARCHAR(64),
    model VARCHAR(128),
    provider_request_id VARCHAR(255),
    duration_ms INTEGER UNSIGNED,
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    CONSTRAINT pk_processing_attempts PRIMARY KEY (id),
    CONSTRAINT ck_processing_attempts_pa_status CHECK (status IN ('RUNNING', 'SUCCEEDED', 'FAILED')),
    CONSTRAINT ck_processing_attempts_pa_attempt_number CHECK (attempt_number > 0),
    CONSTRAINT fk_processing_attempts_job_id_processing_jobs FOREIGN KEY(job_id) REFERENCES processing_jobs (id) ON DELETE CASCADE,
    CONSTRAINT uq_pa_job_attempt UNIQUE (job_id, attempt_number)
)ENGINE=InnoDB;

CREATE TABLE purchase_orders (
    source_request_id BIGINT UNSIGNED NOT NULL,
    po_number VARCHAR(100) NOT NULL,
    po_date DATE NOT NULL,
    buyer_name VARCHAR(255) NOT NULL,
    supplier_name VARCHAR(255) NOT NULL,
    accepted_at DATETIME(6) NOT NULL,
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    currency CHAR(3),
    buyer_address TEXT,
    buyer_gstin VARCHAR(20),
    supplier_address TEXT,
    supplier_gstin VARCHAR(20),
    bill_to_name VARCHAR(255),
    bill_to_address TEXT,
    ship_to_name VARCHAR(255),
    ship_to_address TEXT,
    subtotal DECIMAL(18, 2),
    discount_amount DECIMAL(18, 2),
    tax_rate DECIMAL(7, 4),
    tax_amount DECIMAL(18, 2),
    grand_total DECIMAL(18, 2),
    requested_delivery_date DATE,
    delivery_instructions TEXT,
    payment_terms TEXT,
    notes TEXT,
    updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    CONSTRAINT pk_purchase_orders PRIMARY KEY (id),
    CONSTRAINT fk_purchase_orders_source_request_id_po_requests FOREIGN KEY(source_request_id) REFERENCES po_requests (id) ON DELETE RESTRICT,
    CONSTRAINT uq_po_source_request UNIQUE (source_request_id)
)ENGINE=InnoDB;

CREATE INDEX idx_po_accepted_at ON purchase_orders (accepted_at);

CREATE INDEX idx_po_date ON purchase_orders (po_date);

CREATE INDEX idx_po_number ON purchase_orders (po_number);

CREATE TABLE purchase_order_items (
    purchase_order_id BIGINT UNSIGNED NOT NULL,
    description TEXT NOT NULL,
    quantity DECIMAL(18, 3) NOT NULL,
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    line_number INTEGER UNSIGNED NOT NULL,
    product_code VARCHAR(100),
    hsn_code VARCHAR(20),
    uom VARCHAR(40),
    pack_size VARCHAR(100),
    unit_price DECIMAL(18, 4),
    tax_rate DECIMAL(7, 4),
    line_amount DECIMAL(18, 2),
    CONSTRAINT pk_purchase_order_items PRIMARY KEY (id),
    CONSTRAINT ck_purchase_order_items_poi_line CHECK (line_number > 0),
    CONSTRAINT ck_purchase_order_items_poi_quantity CHECK (quantity > 0),
    CONSTRAINT fk_purchase_order_items_purchase_order_id_purchase_orders FOREIGN KEY(purchase_order_id) REFERENCES purchase_orders (id) ON DELETE CASCADE,
    CONSTRAINT uq_poi_line UNIQUE (purchase_order_id, line_number)
)ENGINE=InnoDB;

INSERT INTO alembic_version (version_num) VALUES ('0001_initial_schema');

-- Running upgrade 0001_initial_schema -> 0002_gmail_document_metadata

ALTER TABLE gmail_sync_runs ADD COLUMN next_page_token VARCHAR(2048) COLLATE utf8mb4_bin;

ALTER TABLE source_documents ADD COLUMN sender_email VARCHAR(320);

ALTER TABLE source_documents ADD COLUMN email_subject VARCHAR(500);

UPDATE alembic_version SET version_num='0002_gmail_document_metadata' WHERE alembic_version.version_num = '0001_initial_schema';

-- Running upgrade 0002_gmail_document_metadata -> 0003_fixed_inr_currency

UPDATE po_requests SET currency = 'INR', updated_at = updated_at WHERE currency IS NULL OR BINARY currency <> 'INR';

ALTER TABLE po_requests MODIFY currency CHAR(3) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'INR';

ALTER TABLE po_requests ADD CONSTRAINT ck_po_requests_pr_currency CHECK (currency = 'INR');

UPDATE purchase_orders SET currency = 'INR', updated_at = updated_at WHERE currency IS NULL OR BINARY currency <> 'INR';

ALTER TABLE purchase_orders MODIFY currency CHAR(3) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'INR';

ALTER TABLE purchase_orders ADD CONSTRAINT ck_purchase_orders_po_currency CHECK (currency = 'INR');

UPDATE alembic_version SET version_num='0003_fixed_inr_currency' WHERE alembic_version.version_num = '0002_gmail_document_metadata';

-- Running upgrade 0003_fixed_inr_currency -> 0004_random_request_references

ALTER TABLE po_requests ADD COLUMN reference VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin;

ALTER TABLE po_requests ADD CONSTRAINT uq_pr_reference UNIQUE (reference);

UPDATE po_requests SET reference = CONCAT('REQ-',
    SUBSTRING('23456789ABCDEFGHJKLMNPQRSTUVWXYZ', MOD(ORD(RANDOM_BYTES(1)), 32) + 1, 1),
    SUBSTRING('23456789ABCDEFGHJKLMNPQRSTUVWXYZ', MOD(ORD(RANDOM_BYTES(1)), 32) + 1, 1),
    SUBSTRING('23456789ABCDEFGHJKLMNPQRSTUVWXYZ', MOD(ORD(RANDOM_BYTES(1)), 32) + 1, 1),
    SUBSTRING('23456789ABCDEFGHJKLMNPQRSTUVWXYZ', MOD(ORD(RANDOM_BYTES(1)), 32) + 1, 1),
    SUBSTRING('23456789ABCDEFGHJKLMNPQRSTUVWXYZ', MOD(ORD(RANDOM_BYTES(1)), 32) + 1, 1),
    SUBSTRING('23456789ABCDEFGHJKLMNPQRSTUVWXYZ', MOD(ORD(RANDOM_BYTES(1)), 32) + 1, 1),
    SUBSTRING('23456789ABCDEFGHJKLMNPQRSTUVWXYZ', MOD(ORD(RANDOM_BYTES(1)), 32) + 1, 1),
    SUBSTRING('23456789ABCDEFGHJKLMNPQRSTUVWXYZ', MOD(ORD(RANDOM_BYTES(1)), 32) + 1, 1),
    SUBSTRING('23456789ABCDEFGHJKLMNPQRSTUVWXYZ', MOD(ORD(RANDOM_BYTES(1)), 32) + 1, 1),
    SUBSTRING('23456789ABCDEFGHJKLMNPQRSTUVWXYZ', MOD(ORD(RANDOM_BYTES(1)), 32) + 1, 1),
    SUBSTRING('23456789ABCDEFGHJKLMNPQRSTUVWXYZ', MOD(ORD(RANDOM_BYTES(1)), 32) + 1, 1),
    SUBSTRING('23456789ABCDEFGHJKLMNPQRSTUVWXYZ', MOD(ORD(RANDOM_BYTES(1)), 32) + 1, 1)
), updated_at = updated_at WHERE reference IS NULL;

ALTER TABLE po_requests MODIFY reference VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL;

UPDATE alembic_version SET version_num='0004_random_request_references' WHERE alembic_version.version_num = '0003_fixed_inr_currency';

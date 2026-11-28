import type { APIEndpointNode, BaseNode, ClassNode, DBTableNode, ExternalPackageNode, FunctionNode, GraphNode, LineRange, NodeStore, ServiceNode } from './types';

// --- NORMALIZED NODE STORE BY ID (61-NODE SYNTHETIC DEMO GRAPH) ---
// Demo data is the fallback when no pipeline output has been loaded.
export const _demoStore: NodeStore = {
  'srv-1': {
    id: 'srv-1',
    name: 'gateway-api',
    type: 'Service',
    file_path: 'cmd/gateway/main.go',
    line_range: { start: 1, end: 145 },
    ai_analysis: 'High-performance edge reverse proxy and API Gateway written in Go (Gin Framework). Serves as the primary entry point for all external client traffic. Handles TLS 1.3 termination, CORS validation, IP-based sliding-window rate limiting (via Redis cluster), and JWT bearer token extraction. Routes authenticated HTTP requests to downstream internal microservices: auth-service (port 4000), payment-service (port 5000), notification-service (port 6000), and billing-worker. Acts as the zero-trust security boundary for the entire microservices architecture.',
    language: 'Go',
    port: 8080,
    git_repo: 'https://github.com/org/gateway-api',
    commit_history: [
      {
        sha: 'gw-9a8b',
        author: 'dev_alex',
        timestamp: '2026-07-22T10:00:00Z',
        message: 'Feat: Add TLS 1.3 listener to gateway',
        ai_commit_analysis: 'Upgraded network listener to enforce TLS 1.3 protocol and added sliding-window rate-limiting headers to prevent DDOS traffic.'
      }
    ],
    direct_dependents: [],
    direct_dependencies: [
      { id: 'api-1', name: 'POST /v1/checkout', type: 'APIEndpoint', relationship: 'HANDLES' },
      { id: 'api-2', name: 'POST /v1/auth/login', type: 'APIEndpoint', relationship: 'HANDLES' },
      { id: 'api-3', name: 'POST /v1/auth/refresh', type: 'APIEndpoint', relationship: 'HANDLES' },
      { id: 'api-4', name: 'GET /v2/billing/invoices', type: 'APIEndpoint', relationship: 'HANDLES' }
    ]
  },
  'srv-2': {
    id: 'srv-2',
    name: 'auth-service',
    type: 'Service',
    file_path: 'services/auth/server.ts',
    line_range: { start: 1, end: 240 },
    ai_analysis: 'Centralized authentication and identity provider microservice implemented in Node.js/TypeScript (Express.js). Responsible for user credential verification (argon2id password hash verification), RS256/HS256 JWT access token generation, multi-factor authentication (TOTP/FCM push verification), and session lifecycle management. Interfaces directly with the PostgreSQL users_table for credentials and the Redis sessions_table cluster for real-time session revocation checks.',
    language: 'TypeScript',
    port: 4000,
    git_repo: 'https://github.com/org/auth-service',
    commit_history: [
      {
        sha: 'auth-3f4e',
        author: 'dev_alex',
        timestamp: '2026-07-20T14:30:00Z',
        message: 'Security: Enforce HS256 JWT verification',
        ai_commit_analysis: 'Updated token validator to strictly reject unverified algorithms ("none" attack mitigation) and enforced HMAC-SHA256 signature verification.'
      }
    ],
    direct_dependents: [
      { id: 'fn-1', name: 'authenticateRequest', type: 'Function', relationship: 'CALLS' }
    ],
    direct_dependencies: [
      { id: 'fn-5', name: 'validateToken', type: 'Function', relationship: 'CALLS' }
    ]
  },
  'srv-3': {
    id: 'srv-3',
    name: 'payment-service',
    type: 'Service',
    file_path: 'services/payment/app.py',
    line_range: { start: 1, end: 310 },
    ai_analysis: 'PCI-DSS compliant payment processing microservice written in Python (FastAPI/SQLAlchemy). Manages end-to-end checkout transactions, credit card tokenization via Stripe PaymentIntents API v14, double-entry financial ledger recording in PostgreSQL transactions_table, and asynchronous order completion event dispatching. Implements idempotency key verification to guarantee zero duplicate charges during network retries.',
    language: 'Python',
    port: 5000,
    git_repo: 'https://github.com/org/payment-service',
    commit_history: [
      {
        sha: 'pay-77b8',
        author: 'mike_k',
        timestamp: '2026-07-21T09:15:00Z',
        message: 'Refactor: Migrate Stripe Charge to PaymentIntent API',
        ai_commit_analysis: 'Migrated deprecated legacy charge API to asynchronous PaymentIntent confirmation supporting 3D-Secure 2.0 authentication.'
      }
    ],
    direct_dependents: [
      { id: 'fn-2', name: 'processPaymentFlow', type: 'Function', relationship: 'CALLS' }
    ],
    direct_dependencies: [
      { id: 'fn-4', name: 'chargeCreditCard', type: 'Function', relationship: 'CALLS' }
    ]
  },
  'srv-4': {
    id: 'srv-4',
    name: 'notification-service',
    type: 'Service',
    file_path: 'services/notification/main.go',
    line_range: { start: 1, end: 180 },
    ai_analysis: 'High-throughput asynchronous push notification and messaging worker built in Go. Consumes message payloads from Redis Pub/Sub queues and dispatches multi-channel alerts (Firebase Cloud Messaging for iOS/Android push alerts, SendGrid for transactional emails, and Twilio for SMS). Queries PostgreSQL push_tokens_table for device token mappings and rate-limits notifications per user device.',
    language: 'Go',
    port: 6000,
    git_repo: 'https://github.com/org/notification-service',
    commit_history: [],
    direct_dependents: [],
    direct_dependencies: [
      { id: 'fn-9', name: 'sendPushNotification', type: 'Function', relationship: 'CALLS' }
    ]
  },
  'srv-5': {
    id: 'srv-5',
    name: 'billing-worker',
    type: 'Service',
    file_path: 'workers/billing_worker.py',
    line_range: { start: 1, end: 220 },
    ai_analysis: 'Cron-driven background batch worker implemented in Python. Runs automated monthly billing runs, aggregates user API token consumption metrics, calculates tier pricing models, renders multi-page PDF invoices via InvoiceBuilder (pdfkit/wkhtmltopdf), uploads generated PDF assets to AWS S3 buckets, and updates PostgreSQL invoices_table.',
    language: 'Python',
    port: null,
    git_repo: 'https://github.com/org/billing-worker',
    commit_history: [],
    direct_dependents: [],
    direct_dependencies: [
      { id: 'fn-8', name: 'generateMonthlyInvoice', type: 'Function', relationship: 'CALLS' }
    ]
  },
  'api-1': {
    id: 'api-1',
    name: 'POST /v1/checkout',
    type: 'APIEndpoint',
    file_path: 'cmd/gateway/routes.go',
    line_range: { start: 45, end: 60 },
    ai_analysis: 'Primary customer checkout REST endpoint exposed on the API Gateway (/v1/checkout). Requires Bearer JWT authentication and JSON payload { order_id, amount_cents, card_token }. Validates input schema using OpenAPI v3 specs, verifies active user session claims, and delegates execution to processPaymentFlow in payment-service. Response returns 200 OK with payment_intent_id and order receipt confirmation.',
    method: 'POST',
    path: '/v1/checkout',
    commit_history: [],
    direct_dependents: [
      { id: 'srv-1', name: 'gateway-api', type: 'Service', relationship: 'HANDLES' }
    ],
    direct_dependencies: [
      { id: 'fn-2', name: 'processPaymentFlow', type: 'Function', relationship: 'HANDLES' }
    ]
  },
  'api-2': {
    id: 'api-2',
    name: 'POST /v1/auth/login',
    type: 'APIEndpoint',
    file_path: 'cmd/gateway/routes.go',
    line_range: { start: 15, end: 30 },
    ai_analysis: 'Public credential authentication endpoint exposed on /v1/auth/login. Accepts JSON payload containing { email, password }. Performs rate-limiting (max 10 attempts/15 min), invokes AuthHandler.authenticateRequest, verifies password hash via argon2id, generates RS256-signed JWT access token (1-hour expiry) and 64-character hex refresh token. Returns Set-Cookie HttpOnly secure session header.',
    method: 'POST',
    path: '/v1/auth/login',
    commit_history: [],
    direct_dependents: [
      { id: 'srv-1', name: 'gateway-api', type: 'Service', relationship: 'HANDLES' }
    ],
    direct_dependencies: [
      { id: 'fn-1', name: 'authenticateRequest', type: 'Function', relationship: 'HANDLES' }
    ]
  },
  'api-3': {
    id: 'api-3',
    name: 'POST /v1/auth/refresh',
    type: 'APIEndpoint',
    file_path: 'cmd/gateway/routes.go',
    line_range: { start: 32, end: 44 },
    ai_analysis: 'Session extension endpoint exposed on /v1/auth/refresh. Accepts valid, unexpired refresh token payload or HttpOnly refresh cookie. Validates token signature against sessions_table in Redis, checks if user account is active, revokes previous refresh token string (rotation), and returns newly minted 1-hour access JWT token.',
    method: 'POST',
    path: '/v1/auth/refresh',
    commit_history: [],
    direct_dependents: [
      { id: 'srv-1', name: 'gateway-api', type: 'Service', relationship: 'HANDLES' }
    ],
    direct_dependencies: [
      { id: 'fn-6', name: 'issueRefreshToken', type: 'Function', relationship: 'HANDLES' }
    ]
  },
  'api-4': {
    id: 'api-4',
    name: 'GET /v2/billing/invoices',
    type: 'APIEndpoint',
    file_path: 'cmd/gateway/routes.go',
    line_range: { start: 62, end: 78 },
    ai_analysis: 'Authenticated customer statement endpoint on /v2/billing/invoices. Accepts pagination params ?page=1&limit=20. Extracts user_id from JWT session claims, queries invoices_table in PostgreSQL, generates presigned S3 URLs for PDF invoice downloads, and returns JSON array of past billing records.',
    method: 'GET',
    path: '/v2/billing/invoices',
    commit_history: [],
    direct_dependents: [
      { id: 'srv-1', name: 'gateway-api', type: 'Service', relationship: 'HANDLES' }
    ],
    direct_dependencies: [
      { id: 'fn-8', name: 'generateMonthlyInvoice', type: 'Function', relationship: 'HANDLES' }
    ]
  },
  'cls-1': {
    id: 'cls-1',
    name: 'AuthHandler',
    type: 'Class',
    file_path: 'src/controllers/auth_controller.go',
    line_range: { start: 10, end: 110 },
    ai_analysis: 'Go controller class (AuthHandler) handling HTTP transport parsing, payload deserialization, and error response formatting for authentication routes. Encapsulates session validation, header parsing (Authorization: Bearer), and claims context binding before delegating business logic to auth-service.',
    visibility: 'public',
    extends: null,
    commit_history: [],
    direct_dependents: [],
    direct_dependencies: [
      { id: 'fn-1', name: 'authenticateRequest', type: 'Function', relationship: 'HAS_METHOD' }
    ]
  },
  'cls-2': {
    id: 'cls-2',
    name: 'PaymentProcessor',
    type: 'Class',
    file_path: 'services/payment_service.py',
    line_range: { start: 20, end: 220 },
    ai_analysis: 'Python domain class (PaymentProcessor) wrapping transaction execution logic. Implements payment intent initialization, automatic retry strategies with exponential backoff for transient Stripe 5xx errors, database transaction scoping, and audit event dispatching.',
    visibility: 'public',
    extends: 'BaseProcessor',
    commit_history: [],
    direct_dependents: [],
    direct_dependencies: [
      { id: 'fn-2', name: 'processPaymentFlow', type: 'Function', relationship: 'HAS_METHOD' }
    ]
  },
  'cls-3': {
    id: 'cls-3',
    name: 'InvoiceBuilder',
    type: 'Class',
    file_path: 'services/billing/invoice_builder.py',
    line_range: { start: 15, end: 140 },
    ai_analysis: 'Python PDF rendering engine class (InvoiceBuilder). Loads Jinja2 HTML invoice templates, populates customer transaction line items from PostgreSQL, compiles CSS styles, and invokes pdfkit (wkhtmltopdf) to output binary PDF byte streams.',
    visibility: 'public',
    extends: null,
    commit_history: [],
    direct_dependents: [],
    direct_dependencies: [
      { id: 'fn-8', name: 'generateMonthlyInvoice', type: 'Function', relationship: 'HAS_METHOD' }
    ]
  },
  'cls-4': {
    id: 'cls-4',
    name: 'NotificationRouter',
    type: 'Class',
    file_path: 'services/notification/router.go',
    line_range: { start: 8, end: 95 },
    ai_analysis: 'Go notification routing class (NotificationRouter). Inspects user notification channel preferences (push notification vs email vs SMS), constructs protocol payloads, and dispatches tasks to FCM (sendPushNotification) or SendGrid APIs.',
    visibility: 'public',
    extends: null,
    commit_history: [],
    direct_dependents: [],
    direct_dependencies: [
      { id: 'fn-9', name: 'sendPushNotification', type: 'Function', relationship: 'HAS_METHOD' }
    ]
  },
  'fn-1': {
    id: 'fn-1',
    name: 'authenticateRequest',
    type: 'Function',
    file_path: 'src/controllers/auth_controller.go',
    line_range: { start: 24, end: 78 },
    ai_analysis: 'Critical authentication middleware function in auth_controller.go. Intercepts incoming Echo context, parses Bearer token from Authorization header, verifies RSA256 digital signature using Auth Service public key, checks claim expiration (exp), and binds UserIdentity struct to context.',
    signature: 'func authenticateRequest(ctx echo.Context) error',
    visibility: 'public',
    complexity: 12,
    tested_by: ['test_auth_controller.spec.ts'],
    commit_history: [],
    direct_dependents: [
      { id: 'api-2', name: 'POST /v1/auth/login', type: 'APIEndpoint', relationship: 'HANDLES' },
      { id: 'cls-1', name: 'AuthHandler', type: 'Class', relationship: 'HAS_METHOD' }
    ],
    direct_dependencies: [
      { id: 'fn-5', name: 'validateToken', type: 'Function', relationship: 'CALLS' },
      { id: 'srv-2', name: 'auth-service', type: 'Service', relationship: 'CALLS' }
    ]
  },
  'fn-2': {
    id: 'fn-2',
    name: 'processPaymentFlow',
    type: 'Function',
    file_path: 'services/payment_service.py',
    line_range: { start: 110, end: 185 },
    ai_analysis: 'Core Python orchestration function executing checkout payments. Receives order_id, amount_cents, and card_token. Initiates Stripe PaymentIntent, writes transaction record to transactions_table within DB transaction block, calls dispatchReceiptEmail asynchronously, and handles card declination exceptions.',
    signature: 'def process_payment_flow(order_id: str, amount: int) -> PaymentResult',
    visibility: 'public',
    complexity: 19,
    tested_by: ['test_payment_flow.py'],
    commit_history: [],
    direct_dependents: [
      { id: 'api-1', name: 'POST /v1/checkout', type: 'APIEndpoint', relationship: 'HANDLES' },
      { id: 'cls-2', name: 'PaymentProcessor', type: 'Class', relationship: 'HAS_METHOD' }
    ],
    direct_dependencies: [
      { id: 'fn-4', name: 'chargeCreditCard', type: 'Function', relationship: 'CALLS' },
      { id: 'fn-3', name: 'dispatchReceiptEmail', type: 'Function', relationship: 'CALLS' },
      { id: 'srv-3', name: 'payment-service', type: 'Service', relationship: 'CALLS' }
    ]
  },
  'fn-3': {
    id: 'fn-3',
    name: 'dispatchReceiptEmail',
    type: 'Function',
    file_path: 'workers/email_dispatcher.go',
    line_range: { start: 12, end: 55 },
    ai_analysis: 'Asynchronous Go worker helper function dispatchReceiptEmail. Formats HTML transactional receipt template using order details, attaches SendGrid API authorization header, and dispatches HTTP POST payload to SendGrid v3 mail API.',
    signature: 'func dispatchReceiptEmail(to string, txID string) error',
    visibility: 'private',
    complexity: 4,
    tested_by: ['test_email_worker.go'],
    commit_history: [],
    direct_dependents: [
      { id: 'fn-2', name: 'processPaymentFlow', type: 'Function', relationship: 'CALLS' }
    ],
    direct_dependencies: []
  },
  'fn-4': {
    id: 'fn-4',
    name: 'chargeCreditCard',
    type: 'Function',
    file_path: 'services/payment_service.py',
    line_range: { start: 45, end: 92 },
    ai_analysis: 'Python integration function wrapping the official Stripe SDK. Constructs stripe.PaymentIntent.create() request with idempotency key, handles card authentication (3D Secure), logs low-level API error codes (card_declined, insufficient_funds), and returns raw Stripe charge response object.',
    signature: 'def charge_credit_card(card_token: str, amount: int) -> StripeCharge',
    visibility: 'private',
    complexity: 8,
    tested_by: ['test_charge_card.py'],
    commit_history: [],
    direct_dependents: [
      { id: 'fn-2', name: 'processPaymentFlow', type: 'Function', relationship: 'CALLS' },
      { id: 'srv-3', name: 'payment-service', type: 'Service', relationship: 'CALLS' }
    ],
    direct_dependencies: [
      { id: 'db-2', name: 'transactions_table', type: 'DBTable', relationship: 'WRITES_TO' },
      { id: 'pkg-2', name: 'stripe_sdk_pkg', type: 'ExternalPackage', relationship: 'USES' }
    ]
  },
  'fn-5': {
    id: 'fn-5',
    name: 'validateToken',
    type: 'Function',
    file_path: 'utils/jwt_helper.ts',
    line_range: { start: 30, end: 65 },
    ai_analysis: 'TypeScript JWT validation function validateToken. Receives raw JWT token string, verifies signature against application secret key using jsonwebtoken library, queries PostgreSQL users_table to verify account status is active (not suspended/banned), and returns decoded claims object.',
    signature: 'export function validateToken(token: string): UserClaim',
    visibility: 'public',
    complexity: 5,
    tested_by: ['test_jwt_validation.ts'],
    commit_history: [],
    direct_dependents: [
      { id: 'fn-1', name: 'authenticateRequest', type: 'Function', relationship: 'CALLS' },
      { id: 'srv-2', name: 'auth-service', type: 'Service', relationship: 'CALLS' }
    ],
    direct_dependencies: [
      { id: 'db-1', name: 'users_table', type: 'DBTable', relationship: 'READS_FROM' },
      { id: 'pkg-1', name: 'jwt_helper_pkg', type: 'ExternalPackage', relationship: 'USES' }
    ]
  },
  'fn-6': {
    id: 'fn-6',
    name: 'issueRefreshToken',
    type: 'Function',
    file_path: 'services/auth/tokens.ts',
    line_range: { start: 10, end: 50 },
    ai_analysis: 'TypeScript token issuance function issueRefreshToken. Generates 64-byte cryptographically secure random token string using crypto.randomBytes(32).toString("hex"), computes SHA-256 hash, stores session record in Redis with 30-day TTL, and returns plaintext refresh token.',
    signature: 'export function issueRefreshToken(userID: string): string',
    visibility: 'public',
    complexity: 6,
    tested_by: [],
    commit_history: [],
    direct_dependents: [
      { id: 'api-3', name: 'POST /v1/auth/refresh', type: 'APIEndpoint', relationship: 'HANDLES' }
    ],
    direct_dependencies: [
      { id: 'fn-7', name: 'revokeUserSession', type: 'Function', relationship: 'CALLS' }
    ]
  },
  'fn-7': {
    id: 'fn-7',
    name: 'revokeUserSession',
    type: 'Function',
    file_path: 'services/auth/session.ts',
    line_range: { start: 40, end: 85 },
    ai_analysis: 'TypeScript session revocation function revokeUserSession. Deletes session key from Redis cache, records revocation timestamp in audit log, and invalidates active refresh token sequence to immediately terminate user sessions.',
    signature: 'export function revokeUserSession(sessionID: string): void',
    visibility: 'private',
    complexity: 4,
    tested_by: [],
    commit_history: [],
    direct_dependents: [
      { id: 'fn-6', name: 'issueRefreshToken', type: 'Function', relationship: 'CALLS' }
    ],
    direct_dependencies: [
      { id: 'db-3', name: 'sessions_table', type: 'DBTable', relationship: 'WRITES_TO' },
      { id: 'pkg-5', name: 'redis_client_pkg', type: 'ExternalPackage', relationship: 'USES' }
    ]
  },
  'fn-8': {
    id: 'fn-8',
    name: 'generateMonthlyInvoice',
    type: 'Function',
    file_path: 'services/billing/invoice.py',
    line_range: { start: 50, end: 140 },
    ai_analysis: 'Python invoice generation function generate_monthly_invoice. Queries PostgreSQL transactions_table for all customer charges in billing cycle, aggregates subtotal, applies regional tax rules, compiles PDF document via InvoiceBuilder, uploads PDF to S3, and returns public asset URL.',
    signature: 'def generate_monthly_invoice(customer_id: str) -> PDFBuffer',
    visibility: 'public',
    complexity: 14,
    tested_by: [],
    commit_history: [],
    direct_dependents: [
      { id: 'api-4', name: 'GET /v2/billing/invoices', type: 'APIEndpoint', relationship: 'HANDLES' },
      { id: 'cls-3', name: 'InvoiceBuilder', type: 'Class', relationship: 'HAS_METHOD' },
      { id: 'srv-5', name: 'billing-worker', type: 'Service', relationship: 'CALLS' }
    ],
    direct_dependencies: [
      { id: 'db-5', name: 'invoices_table', type: 'DBTable', relationship: 'WRITES_TO' },
      { id: 'pkg-3', name: 'pdfkit_pkg', type: 'ExternalPackage', relationship: 'USES' }
    ]
  },
  'fn-9': {
    id: 'fn-9',
    name: 'sendPushNotification',
    type: 'Function',
    file_path: 'services/notification/fcm.go',
    line_range: { start: 20, end: 75 },
    ai_analysis: 'Go notification function sendPushNotification. Fetches active FCM device tokens for target user_id from PostgreSQL push_tokens_table, constructs FCM message payload with title/body/data attributes, and dispatches HTTP/2 request to Firebase FCM endpoint.',
    signature: 'func sendPushNotification(userID string, payload FCMMessage) error',
    visibility: 'public',
    complexity: 7,
    tested_by: [],
    commit_history: [],
    direct_dependents: [
      { id: 'srv-4', name: 'notification-service', type: 'Service', relationship: 'CALLS' },
      { id: 'cls-4', name: 'NotificationRouter', type: 'Class', relationship: 'HAS_METHOD' }
    ],
    direct_dependencies: [
      { id: 'db-6', name: 'push_tokens_table', type: 'DBTable', relationship: 'READS_FROM' },
      { id: 'pkg-4', name: 'firebase_admin_pkg', type: 'ExternalPackage', relationship: 'USES' }
    ]
  },
  'fn-10': {
    id: 'fn-10',
    name: 'auditSecurityEvent',
    type: 'Function',
    file_path: 'utils/audit.ts',
    line_range: { start: 10, end: 35 },
    ai_analysis: 'TypeScript security auditing utility auditSecurityEvent. Formats security audit log entry containing event_type, user_id, ip_address, user_agent, and timestamp, and asynchronously inserts row into PostgreSQL audit_logs_table.',
    signature: 'export function auditSecurityEvent(event: AuditPayload): void',
    visibility: 'public',
    complexity: 3,
    tested_by: [],
    commit_history: [],
    direct_dependents: [],
    direct_dependencies: [
      { id: 'db-4', name: 'audit_logs_table', type: 'DBTable', relationship: 'WRITES_TO' }
    ]
  },
  'db-1': {
    id: 'db-1',
    name: 'users_table',
    type: 'DBTable',
    file_path: 'migrations/001_create_users.sql',
    line_range: { start: 1, end: 35 },
    ai_analysis: 'PostgreSQL database table storing primary user accounts. Columns: id (UUID PK), email (VARCHAR 255 UNIQUE), password_hash (VARCHAR 255), is_active (BOOLEAN), mfa_enabled (BOOLEAN), created_at (TIMESTAMP). Read-heavy workloads; indexed on email and id.',
    engine: 'PostgreSQL',
    columns: [
      { name: 'id', data_type: 'uuid' },
      { name: 'email', data_type: 'varchar(255)' },
      { name: 'password_hash', data_type: 'varchar(255)' }
    ],
    commit_history: [],
    direct_dependents: [
      { id: 'fn-5', name: 'validateToken', type: 'Function', relationship: 'READS_FROM' }
    ],
    direct_dependencies: []
  },
  'db-2': {
    id: 'db-2',
    name: 'transactions_table',
    type: 'DBTable',
    file_path: 'migrations/002_create_transactions.sql',
    line_range: { start: 1, end: 45 },
    ai_analysis: 'PostgreSQL database table storing billing transactions and credit card charge logs. Columns: id (UUID PK), user_id (UUID FK -> users), stripe_intent_id (VARCHAR 255 UNIQUE), amount (BIGINT in cents), currency (VARCHAR 3), status (VARCHAR 50), created_at (TIMESTAMP).',
    engine: 'PostgreSQL',
    columns: [
      { name: 'id', data_type: 'uuid' },
      { name: 'amount', data_type: 'bigint' }
    ],
    commit_history: [],
    direct_dependents: [
      { id: 'fn-4', name: 'chargeCreditCard', type: 'Function', relationship: 'WRITES_TO' }
    ],
    direct_dependencies: []
  },
  'db-3': {
    id: 'db-3',
    name: 'sessions_table',
    type: 'DBTable',
    file_path: 'migrations/003_create_sessions.sql',
    line_range: { start: 1, end: 30 },
    ai_analysis: 'PostgreSQL / Redis hybrid table tracking active user refresh sessions. Columns: session_id (UUID PK), user_id (UUID FK -> users), token_hash (VARCHAR 255), expires_at (TIMESTAMP), ip_address (VARCHAR 45), is_revoked (BOOLEAN).',
    engine: 'PostgreSQL',
    columns: [
      { name: 'session_id', data_type: 'uuid' },
      { name: 'expires_at', data_type: 'timestamp' }
    ],
    commit_history: [],
    direct_dependents: [
      { id: 'fn-7', name: 'revokeUserSession', type: 'Function', relationship: 'WRITES_TO' }
    ],
    direct_dependencies: []
  },
  'db-4': {
    id: 'db-4',
    name: 'audit_logs_table',
    type: 'DBTable',
    file_path: 'migrations/004_create_audit_logs.sql',
    line_range: { start: 1, end: 40 },
    ai_analysis: 'Immutable PostgreSQL audit trail table recording security events, login attempts, password changes, and privilege escalations. Columns: event_id (UUID PK), user_id (UUID), ip_address (VARCHAR 45), action (VARCHAR 100), created_at (TIMESTAMP).',
    engine: 'PostgreSQL',
    columns: [
      { name: 'event_id', data_type: 'uuid' },
      { name: 'ip_address', data_type: 'varchar(45)' }
    ],
    commit_history: [],
    direct_dependents: [
      { id: 'fn-10', name: 'auditSecurityEvent', type: 'Function', relationship: 'WRITES_TO' }
    ],
    direct_dependencies: []
  },
  'db-5': {
    id: 'db-5',
    name: 'invoices_table',
    type: 'DBTable',
    file_path: 'migrations/005_create_invoices.sql',
    line_range: { start: 1, end: 35 },
    ai_analysis: 'PostgreSQL database table storing customer billing statements and PDF invoice references. Columns: invoice_id (UUID PK), user_id (UUID FK -> users), total_amount (BIGINT), pdf_url (TEXT), period_start (TIMESTAMP), period_end (TIMESTAMP).',
    engine: 'PostgreSQL',
    columns: [
      { name: 'invoice_id', data_type: 'uuid' },
      { name: 'pdf_url', data_type: 'text' }
    ],
    commit_history: [],
    direct_dependents: [
      { id: 'fn-8', name: 'generateMonthlyInvoice', type: 'Function', relationship: 'WRITES_TO' }
    ],
    direct_dependencies: []
  },
  'db-6': {
    id: 'db-6',
    name: 'push_tokens_table',
    type: 'DBTable',
    file_path: 'migrations/006_create_push_tokens.sql',
    line_range: { start: 1, end: 25 },
    ai_analysis: 'PostgreSQL database table mapping FCM push notification registration tokens to user accounts. Columns: token_id (UUID PK), user_id (UUID FK -> users), device_token (TEXT), platform (VARCHAR 20 - ios/android), updated_at (TIMESTAMP).',
    engine: 'PostgreSQL',
    columns: [
      { name: 'token_id', data_type: 'uuid' },
      { name: 'device_token', data_type: 'text' }
    ],
    commit_history: [],
    direct_dependents: [
      { id: 'fn-9', name: 'sendPushNotification', type: 'Function', relationship: 'READS_FROM' }
    ],
    direct_dependencies: []
  },
  'pkg-1': {
    id: 'pkg-1',
    name: 'jwt_helper_pkg',
    type: 'ExternalPackage',
    file_path: null,
    line_range: null,
    ai_analysis: 'External Go module golang.org/x/crypto. Provides cryptographic primitives, password hash comparison (bcrypt/argon2), and public key signature verification functions for authentication services.',
    package_name: 'golang.org/x/crypto',
    version: 'v2.4.1',
    registry: 'go modules',
    commit_history: [],
    direct_dependents: [
      { id: 'fn-5', name: 'validateToken', type: 'Function', relationship: 'USES' }
    ],
    direct_dependencies: []
  },
  'pkg-2': {
    id: 'pkg-2',
    name: 'stripe_sdk_pkg',
    type: 'ExternalPackage',
    file_path: null,
    line_range: null,
    ai_analysis: 'Official PyPI package stripe-python (v11.2.0). Provides complete Python client bindings for Stripe REST APIs, including PaymentIntents, Webhook signatures, and customer charge management.',
    package_name: 'stripe-python',
    version: 'v11.2.0',
    registry: 'pip',
    commit_history: [],
    direct_dependents: [
      { id: 'fn-4', name: 'chargeCreditCard', type: 'Function', relationship: 'USES' }
    ],
    direct_dependencies: []
  },
  'pkg-3': {
    id: 'pkg-3',
    name: 'pdfkit_pkg',
    type: 'ExternalPackage',
    file_path: null,
    line_range: null,
    ai_analysis: 'PyPI package pdfkit (v0.6.1). Python wrapper for wkhtmltopdf command-line utility used by billing-worker to convert HTML/CSS templates into PDF invoice documents.',
    package_name: 'pdfkit',
    version: 'v0.6.1',
    registry: 'pip',
    commit_history: [],
    direct_dependents: [
      { id: 'fn-8', name: 'generateMonthlyInvoice', type: 'Function', relationship: 'USES' }
    ],
    direct_dependencies: []
  },
  'pkg-4': {
    id: 'pkg-4',
    name: 'firebase_admin_pkg',
    type: 'ExternalPackage',
    file_path: null,
    line_range: null,
    ai_analysis: 'Official Go module firebase.google.com/go/v4. Firebase Admin SDK used by notification-service to authenticate and dispatch push notifications via FCM.',
    package_name: 'firebase-admin-go',
    version: 'v4.12.0',
    registry: 'go modules',
    commit_history: [],
    direct_dependents: [
      { id: 'fn-9', name: 'sendPushNotification', type: 'Function', relationship: 'USES' }
    ],
    direct_dependencies: []
  },
  'pkg-5': {
    id: 'pkg-5',
    name: 'redis_client_pkg',
    type: 'ExternalPackage',
    file_path: null,
    line_range: null,
    ai_analysis: 'npm package ioredis (v5.3.2). Robust, full-featured Redis client for Node.js supporting Sentinel, Cluster, Lua scripting, and pub/sub messaging used in auth-service.',
    package_name: 'ioredis',
    version: 'v5.3.2',
    registry: 'npm',
    commit_history: [],
    direct_dependents: [
      { id: 'fn-7', name: 'revokeUserSession', type: 'Function', relationship: 'USES' }
    ],
    direct_dependencies: []
  }
};

// --- Expanded synthetic reference graph --------------------------------------
// This is intentionally realistic but fully synthetic. It gives the demo
// enough depth to exercise multi-hop dependency, event, search, and webhook
// questions without implying that these services belong to a real customer.
const demoBaseNode = (
  id: string,
  name: string,
  file_path: string | null,
  line_range: LineRange | null,
  ai_analysis: string,
): BaseNode => ({
  id,
  name,
  file_path,
  line_range,
  ai_analysis,
  commit_history: [],
  direct_dependents: [],
  direct_dependencies: [],
});

const demoServiceNode = (
  id: string,
  name: string,
  language: string,
  port: number | null,
  file_path: string,
  ai_analysis: string,
): ServiceNode => ({
  ...demoBaseNode(id, name, file_path, { start: 1, end: 260 }, ai_analysis),
  type: 'Service', language, port,
  git_repo: `https://github.com/devgraph-ai/${name}`,
});

const demoEndpointNode = (
  id: string,
  name: string,
  method: APIEndpointNode['method'],
  path: string,
  file_path: string,
  start: number,
  end: number,
  ai_analysis: string,
): APIEndpointNode => ({
  ...demoBaseNode(id, name, file_path, { start, end }, ai_analysis),
  type: 'APIEndpoint', method, path,
});

const demoClassNode = (
  id: string,
  name: string,
  file_path: string,
  start: number,
  end: number,
  extendsName: string | null,
  ai_analysis: string,
): ClassNode => ({
  ...demoBaseNode(id, name, file_path, { start, end }, ai_analysis),
  type: 'Class', visibility: 'public', extends: extendsName,
});

const demoFunctionNode = (
  id: string,
  name: string,
  file_path: string,
  start: number,
  end: number,
  signature: string,
  complexity: number,
  visibility: FunctionNode['visibility'],
  ai_analysis: string,
  tested_by: string[] = [],
): FunctionNode => ({
  ...demoBaseNode(id, name, file_path, { start, end }, ai_analysis),
  type: 'Function', signature, complexity, visibility, tested_by,
});

const demoTableNode = (
  id: string,
  name: string,
  file_path: string,
  columns: { name: string; data_type: string }[],
  ai_analysis: string,
): DBTableNode => ({
  ...demoBaseNode(id, name, file_path, { start: 1, end: 60 }, ai_analysis),
  type: 'DBTable', engine: 'PostgreSQL', columns,
});

const demoPackageNode = (
  id: string,
  name: string,
  package_name: string,
  version: string,
  registry: string,
  ai_analysis: string,
): ExternalPackageNode => ({
  ...demoBaseNode(id, name, null, null, ai_analysis),
  type: 'ExternalPackage', package_name, version, registry,
});

const _demoExpansionNodes: GraphNode[] = [
  demoServiceNode('srv-6', 'profile-service', 'TypeScript', 4100, 'services/profile/server.ts', 'Account profile and preference service. Applies authorization claims, validates profile mutations, and emits profile.updated events consumed by analytics and notification workflows.'),
  demoServiceNode('srv-7', 'search-service', 'Python', 7000, 'services/search/app.py', 'Catalog search service backed by Elasticsearch. Normalizes queries, applies tenant-aware filters, ranks documents, and exposes operational search metrics.'),
  demoServiceNode('srv-8', 'event-worker', 'Node.js', null, 'workers/events/consumer.ts', 'Asynchronous domain-event consumer. Reads Kafka topics, dispatches idempotent handlers, rebuilds search projections, and records delivery attempts for replay.'),

  demoEndpointNode('api-5', 'GET /v1/profile/me', 'GET', '/v1/profile/me', 'services/profile/routes.ts', 18, 34, 'Authenticated profile read endpoint. Resolves the subject from gateway claims and returns the account profile with preference flags.'),
  demoEndpointNode('api-6', 'PATCH /v1/profile/preferences', 'PATCH', '/v1/profile/preferences', 'services/profile/routes.ts', 36, 58, 'Preference mutation endpoint. Validates a partial preference document, writes the user_preferences row, and publishes a profile.updated event.'),
  demoEndpointNode('api-7', 'GET /v1/search', 'GET', '/v1/search', 'services/search/routes.py', 22, 48, 'Tenant-scoped search endpoint. Parses query, filters unsafe operators, and delegates ranking to the search orchestration layer.'),
  demoEndpointNode('api-8', 'POST /v1/webhooks/stripe', 'POST', '/v1/webhooks/stripe', 'services/payment/webhooks.ts', 70, 104, 'Stripe webhook ingress. Verifies the signature, deduplicates event IDs, and emits payment lifecycle events for asynchronous consumers.'),

  demoClassNode('cls-5', 'ProfileController', 'services/profile/controller.ts', 12, 150, null, 'HTTP controller for profile reads and preference updates. Keeps transport validation separate from profile persistence and event publication.'),
  demoClassNode('cls-6', 'SearchOrchestrator', 'services/search/orchestrator.py', 10, 180, 'BaseSearchStrategy', 'Coordinates query parsing, tenant filters, ranking, and result hydration for the search API.'),
  demoClassNode('cls-7', 'WebhookProcessor', 'services/payment/webhooks.ts', 18, 160, null, 'Webhook processor that verifies Stripe signatures, enforces idempotency, and translates provider payloads into internal domain events.'),

  demoFunctionNode('fn-11', 'getCurrentProfile', 'services/profile/controller.ts', 42, 76, 'async function getCurrentProfile(ctx: RequestContext): Promise<Profile>', 5, 'public', 'Loads the authenticated profile and preference projection for the current subject. Reads profiles_table and user_preferences_table through the profile repository.', ['profile_controller.test.ts']),
  demoFunctionNode('fn-12', 'updatePreferences', 'services/profile/controller.ts', 82, 134, 'async function updatePreferences(ctx: RequestContext, input: PreferencePatch): Promise<void>', 9, 'public', 'Validates and persists preference changes, then publishes a profile.updated event so downstream projections converge asynchronously.', ['profile_controller.test.ts']),
  demoFunctionNode('fn-13', 'searchCatalog', 'services/search/orchestrator.py', 38, 92, 'def search_catalog(query: SearchQuery, tenant_id: str) -> SearchPage', 11, 'public', 'Builds a tenant-safe search request, reads search_documents_table for fallback metadata, and delegates scoring to rankSearchResults.', ['test_search.py']),
  demoFunctionNode('fn-14', 'rankSearchResults', 'services/search/ranking.py', 20, 88, 'def rank_search_results(query: str, hits: list[SearchHit]) -> list[SearchHit]', 7, 'private', 'Applies business boosts, availability constraints, and deterministic tie-breaking to external search hits.', ['test_ranking.py']),
  demoFunctionNode('fn-15', 'handleStripeWebhook', 'services/payment/webhooks.ts', 44, 118, 'export async function handleStripeWebhook(request: Request): Promise<void>', 13, 'public', 'Verifies provider signatures, records webhook_events_table for idempotency, and emits payment events without performing customer-facing work inline.', ['webhooks.test.ts']),
  demoFunctionNode('fn-16', 'publishDomainEvent', 'platform/events/publisher.ts', 12, 52, 'export async function publishDomainEvent(event: DomainEvent): Promise<void>', 4, 'public', 'Serializes a versioned domain event and publishes it to Kafka with a stable aggregate key for ordered consumption.', ['publisher.test.ts']),
  demoFunctionNode('fn-17', 'consumeOrderEvents', 'workers/events/consumer.ts', 30, 110, 'async function consumeOrderEvents(message: KafkaMessage): Promise<void>', 10, 'private', 'Consumes order and payment lifecycle events, applies idempotency checks, and routes projection work to the appropriate handler.'),
  demoFunctionNode('fn-18', 'rebuildSearchIndex', 'workers/search/rebuild.ts', 18, 96, 'async function rebuildSearchIndex(event: ProfileUpdatedEvent): Promise<void>', 8, 'private', 'Refreshes the denormalized search document after profile changes and writes the projection checkpoint for replay safety.'),

  demoTableNode('db-7', 'profiles_table', 'migrations/007_create_profiles.sql', [
    { name: 'profile_id', data_type: 'uuid' },
    { name: 'user_id', data_type: 'uuid' },
    { name: 'display_name', data_type: 'varchar(120)' },
    { name: 'avatar_url', data_type: 'text' },
  ], 'Profile projection table joined to users_table by user_id. Updated by profile-service and read by authenticated account endpoints.'),
  demoTableNode('db-8', 'user_preferences_table', 'migrations/008_create_user_preferences.sql', [
    { name: 'user_id', data_type: 'uuid' },
    { name: 'email_opt_in', data_type: 'boolean' },
    { name: 'locale', data_type: 'varchar(12)' },
  ], 'Per-user notification and locale preferences. Writes are guarded by account ownership and produce profile.updated events.'),
  demoTableNode('db-9', 'search_documents_table', 'migrations/009_create_search_documents.sql', [
    { name: 'document_id', data_type: 'uuid' },
    { name: 'tenant_id', data_type: 'uuid' },
    { name: 'search_version', data_type: 'integer' },
  ], 'Denormalized search projection and rebuild checkpoint. Maintained by event-worker and used as a local fallback when search is degraded.'),
  demoTableNode('db-10', 'domain_events_table', 'migrations/010_create_domain_events.sql', [
    { name: 'event_id', data_type: 'uuid' },
    { name: 'aggregate_type', data_type: 'varchar(80)' },
    { name: 'payload', data_type: 'jsonb' },
  ], 'Durable outbox for replayable domain events. Stores publication state and correlation IDs for audit and incident recovery.'),
  demoTableNode('db-11', 'webhook_events_table', 'migrations/011_create_webhook_events.sql', [
    { name: 'provider_event_id', data_type: 'varchar(255)' },
    { name: 'provider', data_type: 'varchar(40)' },
    { name: 'processed_at', data_type: 'timestamp' },
  ], 'Idempotency ledger for external payment webhooks. Prevents duplicate event processing during provider retries.'),

  demoPackageNode('pkg-6', 'opentelemetry_pkg', '@opentelemetry/api', '1.9.0', 'npm', 'Tracing and metrics API used to correlate gateway, profile, search, and event-worker operations.'),
  demoPackageNode('pkg-7', 'elasticsearch_pkg', 'elasticsearch', '8.15.0', 'pip', 'Official Elasticsearch client used by search-service for indexed catalog queries and document refreshes.'),
  demoPackageNode('pkg-8', 'kafka_client_pkg', 'kafkajs', '2.2.4', 'npm', 'Kafka client used by the domain-event publisher and worker consumer for ordered, replayable event delivery.'),
  demoPackageNode('pkg-9', 'zod_validation_pkg', 'zod', '3.23.8', 'npm', 'Runtime schema validation for profile patches, webhook envelopes, and API boundary payloads.'),
];

for (const node of _demoExpansionNodes) _demoStore[node.id] = node;

// --- Expanded v2 demo nodes: one exemplar per new structural type -----------
const _demoV2Nodes: GraphNode[] = [
  {
    ...demoBaseNode('mod-demo-utils', 'helpers.ts', 'utils/helpers.ts', { start: 1, end: 64 },
      'Shared TypeScript helpers module. Exports validation and formatting utilities consumed by auth and payment flows; three outbound imports to framework libraries.'),
    type: 'Module', language: 'TypeScript', importCount: 3, exportCount: 2,
  },
  {
    ...demoBaseNode('mod-demo-routes', 'routes.ts', 'api/routes.ts', { start: 1, end: 48 },
      'Route registration module. Imports the shared helpers module and wires endpoint handlers onto the gateway router.'),
    type: 'Module', language: 'TypeScript', importCount: 4, exportCount: 1,
  },
  {
    ...demoBaseNode('typ-demo-config', 'AppConfig', 'shared/types.ts', { start: 12, end: 31 },
      'Application configuration contract. Strongly-typed interface describing gateway, service, and telemetry settings used across services.'),
    type: 'Type', kind: 'interface', exported: true, extendsName: null,
  },
  {
    ...demoBaseNode('cmp-demo-card', 'SummaryCard', 'components/SummaryCard.tsx', { start: 18, end: 72 },
      'React summary card component. Composes StatusButton and renders analytics chips; receives metric props from dashboard screens.'),
    type: 'Component', framework: 'react', exported: true, signature: 'function SummaryCard(props: SummaryCardProps): JSX.Element', complexity: 6,
  },
  {
    ...demoBaseNode('cmp-demo-button', 'StatusButton', 'components/StatusButton.tsx', { start: 10, end: 34 },
      'Reusable status button component. Renders a color-coded pill for service health states.'),
    type: 'Component', framework: 'react', exported: true, signature: 'function StatusButton(props: StatusButtonProps): JSX.Element', complexity: 3,
  },
  {
    ...demoBaseNode('doc-demo-readme', 'DevGraph Overview', 'README.md', { start: 1, end: 58 },
      'Repository overview document describing the platform, architecture, and contribution workflow.'),
    type: 'Document', docKind: 'markdown', title: 'DevGraph Overview',
  },
  {
    ...demoBaseNode('dec-demo-note', 'auth flow is centralized', 'src/controllers/auth_controller.go', { start: 24, end: 24 },
      'WHY: the auth flow is centralized in authenticateRequest so rate limiting and MFA stay consistent across endpoints.'),
    type: 'Decision', source: 'comment', title: 'WHY: auth flow is centralized in authenticateRequest',
  },
  {
    ...demoBaseNode('ass-demo-logo', 'devgraph-logo.png', 'assets/branding/devgraph-logo.png', null,
      'Branding asset referenced by the marketing pages and README.'),
    type: 'Asset', assetKind: 'image',
  },
  {
    ...demoBaseNode('auth-demo-alex', 'dev_alex', null, null,
      'Core contributor owning the auth helpers module and session revocation flow (42 commits on tracked files).'),
    type: 'Author', displayName: 'dev_alex', commitCount: 42,
  },
  {
    ...demoBaseNode('sub-demo-core', 'services/core', null, null,
      'Community cluster of strongly-coupled nodes: the gateway, auth, and payment core services and their handlers.'),
    type: 'Subsystem', label: 'services/core', memberCount: 12,
  },
  {
    ...demoBaseNode('job-demo-cron', 'cron 0 2 * * *', 'services/billing/invoice.py', { start: 140, end: 152 },
      'Nightly cron entrypoint that triggers the monthly invoice generator at 02:00.'),
    type: 'Job', jobKind: 'cron', schedule: '0 2 * * *',
  },
  {
    ...demoBaseNode('inf-demo-compose', 'docker-compose.yml', 'docker-compose.yml', null,
      'Compose stack provisioning the gateway, auth, payment, and telemetry containers with their network and volume wiring.'),
    type: 'Infra', infraKind: 'compose', resources: ['service'],
  },
  {
    ...demoBaseNode('wrk-demo-api', 'api-gateway', 'packages/api-gateway/package.json', { start: 1, end: 24 },
      'Internal npm workspace package for the gateway deployable, versioned and released independently.'),
    type: 'Package', manager: 'npm', version: '1.0.0',
  },
];
for (const node of _demoV2Nodes) _demoStore[node.id] = node;

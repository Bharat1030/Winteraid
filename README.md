# WinterAid: Blanket Run

Coordinating winter-relief supplies between **collection points**, **volunteers** and **shelters**, so the same blanket is never promised twice.

Built for the WeMakeDevs **AWS Winter Hacks** (theme: *Blanket Run*).

**Live demo:** https://winteraid.amplify.app (no account needed to browse)

## The problem

Winter relief fails in the gaps: one place holds spare blankets while a shelter nearby is short, and volunteers can't tell which pickups are still needed. When several volunteers act at once, the same stock can be promised twice.

## What WinterAid does

| Who | What they can do |
|---|---|
| **Anyone (no login)** | Browse live collection points, shelter needs, volunteer opportunities and dashboard statistics. Only general areas are shown. |
| **Volunteer** (any signed-in user) | Claim a quantity of supplies for a shelter, then track the pickup: collected, delivered, cancelled (before collection) or problem reported. Sees full addresses only while the pickup is active. |
| **Collection manager** | Register collection points, edit details, add or remove stock. |
| **Shelter representative** | Post and edit supply requests, close or reopen them. |
| **Administrator** | Monitor all pickups and resolve problems after supplies were collected. |

Supports many item types (blankets, jackets, sweaters, shawls, socks, gloves, caps, thermal wear, and any new category) with no schema change.

## Architecture

```mermaid
flowchart LR
  B[Browser<br/>React + Vite] -->|static files| AM[AWS Amplify Hosting]
  B -->|sign up / sign in| CG[Amazon Cognito<br/>user pool + groups]
  B -->|HTTPS + JWT| AG[API Gateway HTTP API<br/>JWT authorizer, CORS, throttling]
  AG -->|verifies token| CG
  AG --> LF[AWS Lambda<br/>Python 3.12]
  LF --> T1[(DynamoDB<br/>CollectionPoints)]
  LF --> T2[(DynamoDB<br/>ShelterRequests)]
  LF --> T3[(DynamoDB<br/>Pickups)]
```

| Service | Role |
|---|---|
| **AWS Amplify** | Hosts the React frontend and rebuilds on every push to `main`. |
| **API Gateway (HTTP API)** | Public entry point. Verifies Cognito JWTs before Lambda runs, applies CORS and rate limits. |
| **AWS Lambda** | One Python function routes all requests, validates input, enforces roles and ownership, and runs the atomic inventory logic. |
| **Amazon DynamoDB** | Three on-demand tables. Transactions and conditional writes keep inventory consistent. |
| **Amazon Cognito** | Sign-up and sign-in, plus the `admin`, `collection-manager` and `shelter-rep` groups. |

Everything is serverless and pay-per-use, so nothing runs idle. No EC2, NAT Gateway or RDS.

## The core problem: no double-claiming

Claiming supplies must change three things together: the collection point's stock, the shelter's outstanding need, and a new pickup record. WinterAid does this in **one DynamoDB `TransactWriteItems` call**:

1. Decrease stock, only if `quantityAvailable >= quantity`.
2. Increase the shelter's allocated amount and decrease its outstanding amount, only if the request is active, matches the item type and `quantityOutstanding >= quantity`.
3. Create the pickup, only if its ID doesn't already exist.

If any condition fails, **nothing is written**. The code never reads a value and then writes it back.

**Example (verified by the automated tests):** a point holds 20 blankets and a shelter needs 15. Two volunteers each claim 12 at the same instant. DynamoDB serializes the transactions: one succeeds (`201`), the other is rejected (`409`), and stock ends at exactly 8.

Other safeguards:

- **Idempotency:** every claim needs an `Idempotency-Key`. The pickup ID is a hash of the user and key, so a retried request returns the original pickup instead of creating a second one. Reusing a key with different details is rejected (`422`).
- **Stock is changed by `delta`, never set to an absolute number**, so an edit can't overwrite a concurrent claim.
- **A request can't be reduced below what volunteers already claimed.**
- **Cancellation** is allowed only before collection, and restores stock and the shelter's need in a single transaction. After collection, a volunteer reports an issue and an administrator resolves it as delivered, returned (stock restored) or lost (need restored).
- **Transaction conflicts** are retried a few times with jitter, then reported as `409` so the client can retry safely with the same key.

## Privacy and security

- **Public endpoints return only an explicit allow-list of fields** (`backend/src/views.py`). A new database attribute stays hidden until it is added there on purpose.
- Anonymous users never receive full addresses, phone numbers, contact names, notes or user IDs.
- **Private details** are served from separate authenticated endpoints, and only to the record's owner, an administrator, or a volunteer with an **active** pickup on that record. Access ends when the pickup is cancelled or delivered.
- **Identity comes only from the verified JWT.** Request bodies never supply who you are.
- **Roles and ownership are enforced in the backend.** Hiding buttons in the UI is a convenience, not security. Ownership checks on stock changes run inside the same DynamoDB transaction.
- **Secure by default:** the JWT authorizer is the API default, and only eight read-only routes opt out.
- Pickup records the caller cannot see return `404`, so existence isn't revealed.
- Input is validated on the server (quantities, item names, IDs, the required `area` field).
- Logs record only method, path and status, never bodies or tokens.

## API

See [docs/API.md](docs/API.md).

## Project structure

```text
winteraid/
├── backend/
│   ├── template.yaml        # SAM: DynamoDB, Lambda, API Gateway, Cognito
│   ├── samconfig.toml
│   ├── src/                 # Lambda code (router, auth, views, claims, ...)
│   └── tests/               # API test suite, demo seed, cleanup, race demo
├── frontend/                # React + Vite app
├── docs/                    # API reference and demo script
└── amplify.yml              # Amplify build settings
```

## Run it yourself

**Prerequisites:** AWS account, AWS CLI v2, AWS SAM CLI, Python 3.12, Node.js 18+.

**Backend**

```powershell
cd backend
sam build
sam deploy --guided
```

Set the `AllowedOrigins` parameter to your frontend URLs, for example `http://localhost:5173,https://your-app.amplifyapp.com`. The stack outputs `ApiEndpoint`, `UserPoolId` and `UserPoolClientId`.

**Frontend**

Create `frontend/.env.local` (these are public identifiers, not secrets):

```text
VITE_API_URL=https://<api-id>.execute-api.<region>.amazonaws.com
VITE_USER_POOL_ID=<region>_<id>
VITE_USER_POOL_CLIENT_ID=<client id>
```

```powershell
cd frontend
npm install
npm run dev
```

For hosting, connect the repo to Amplify with `frontend` as the app root and set the same three variables.

**Granting roles.** Anyone who signs up is a volunteer. An administrator grants other roles:

```powershell
aws cognito-idp admin-add-user-to-group --user-pool-id <POOL_ID> --username <email> --group-name collection-manager --region <region>
```

Groups: `admin`, `collection-manager`, `shelter-rep`. The user must sign in again to get a token containing the new role.

## Testing

`backend/tests/run-tests.ps1` runs 101 checks against the live API: authentication, role rules, ownership, privacy (anonymous and unauthorized users cannot read private data), validation, claims, idempotency, cancellation, delivery, admin resolution, and two concurrency races.

```powershell
cd backend
powershell -ExecutionPolicy Bypass -File .\tests\run-tests.ps1 -PoolId <POOL_ID> -ClientId <CLIENT_ID>
```

It creates temporary Cognito users and deletes them at the end.

## Known limitations and future work

- Listings use DynamoDB `Scan`, which suits demo scale. At production scale these would become index queries (for example a GSI on volunteer ID and on item type and area), with pagination.
- Roles beyond volunteer are granted through the AWS CLI or console. A role-request and approval screen is future work.
- Authentication relies on Cognito's default email sender, which has low daily limits. A production launch needs Amazon SES.
- No SMS, push notifications or map view yet. Delivery is coordinated through the pickup status flow.
- Volunteer display names are visible to the owners of the point and shelter involved in a pickup, so they can coordinate. Emails are never stored on pickups.
- Single region (`ap-south-1`).
- Demo records are prefixed `DEMO` and labelled in the UI.

## Cost

On-demand DynamoDB, serverless compute and Cognito's free tier mean there are no idle servers. A budget alert is configured in the AWS account.
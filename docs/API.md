# WinterAid API reference

Base URL: `https://<api-id>.execute-api.<region>.amazonaws.com`

## Conventions

- JSON in and out. Success: `{ "data": ..., "count"?: n }`.
- Errors: `{ "error": { "code": "...", "message": "...", "details"?: [...] } }`.
- **Public** routes need no token. **Protected** routes need `Authorization: Bearer <Cognito ID token>`. A missing or invalid token returns `401` from API Gateway.
- Responses are sent with `Cache-Control: no-store`.
- Quantities are whole numbers from 1 to 100000. Item types are lowercase slugs such as `blanket` or `woolen-cap` (2 to 30 characters).
- `area` is required on collection points and shelter requests: a general locality such as `Rishikesh, Uttarakhand`. Street addresses, phone numbers, emails and links are rejected.

## Public endpoints

| Method and path | Description |
|---|---|
| `GET /health` | Health check |
| `GET /item-types` | Suggested item types (any valid slug is accepted) |
| `GET /stats` | Dashboard totals, per-item totals, pickup counts |
| `GET /collection-points` | Public listing. Query: `itemType` |
| `GET /collection-points/{pointId}` | One collection point (name, area, stock) |
| `GET /shelter-requests` | Public listing. Query: `itemType`, `status`, `openOnly=true` |
| `GET /shelter-requests/{requestId}` | One request with quantities and `fulfillment` |
| `GET /opportunities` | Open shelter needs matched with stocked collection points. Query: `itemType` |

Public responses never include addresses, contact details, notes or user IDs.

## Protected endpoints

| Method and path | Who | Description |
|---|---|---|
| `GET /me` | Any signed-in user | Your ID, name and roles |
| `POST /collection-points` | collection-manager, admin | Create a point with starting stock |
| `PUT /collection-points/{pointId}` | Owner, admin | Edit name, area, address, contacts |
| `PUT /collection-points/{pointId}/inventory` | Owner, admin | Add or remove stock by `delta` |
| `GET /collection-points/{pointId}/private` | Owner, admin, volunteer with an active claim | Full address and contacts |
| `GET /my/collection-points` | collection-manager, admin | Your points with private details |
| `POST /shelter-requests` | shelter-rep, admin | Create a request |
| `PUT /shelter-requests/{requestId}` | Owner, admin | Edit fields, quantity, urgency, status |
| `GET /shelter-requests/{requestId}/private` | Owner, admin, volunteer with an active claim | Full address, contacts, notes |
| `GET /my/shelter-requests` | shelter-rep, admin | Your requests with private details |
| `POST /pickups/claim` | Any signed-in user | Claim supplies (atomic). Needs `Idempotency-Key` |
| `GET /pickups` | Any signed-in user | Pickups you may see: your own, ones on your points or requests, all for admin. Query: `status`, `pointId`, `requestId` |
| `GET /pickups/{pickupId}` | Volunteer, owners involved, admin | One pickup (`404` if you may not see it) |
| `PUT /pickups/{pickupId}/status` | Assigned volunteer, admin | `PICKED_UP`, `DELIVERED`, `CANCELLED`, `ISSUE_REPORTED` |
| `POST /admin/pickups/{pickupId}/resolve` | admin | `DELIVERED`, `RETURNED` or `LOST` after collection |

## Examples

**Claim**

```http
POST /pickups/claim
Authorization: Bearer <token>
Idempotency-Key: 6f1c2d9e-3b7a-4c58-9a10-2d4f8e1b7c33
Content-Type: application/json

{ "pointId": "cp_...", "requestId": "sr_...", "itemType": "blanket", "quantity": 12 }
```

- `201`: pickup created.
- `200` with `"idempotentReplay": true`: the same claim was already recorded.
- `409`: `INSUFFICIENT_STOCK` or `REQUEST_QUANTITY_EXCEEDED` (the details include the available or outstanding amount).

**Adjust stock**

```http
PUT /collection-points/{pointId}/inventory
{ "itemType": "jacket", "delta": -5 }
```

`delta` is a non-zero whole number. Removing more than is available returns `409 INSUFFICIENT_STOCK`.

## Pickup lifecycle

```text
CLAIMED ──► PICKED_UP ──► DELIVERED
   │            └──► ISSUE_REPORTED ──► (admin) DELIVERED / RETURNED / LOST
   └──► CANCELLED   (only before collection; restores stock and the shelter's need)
```

## Error codes

| Status | Codes |
|---|---|
| 400 | `VALIDATION_ERROR`, `INVALID_JSON`, `IDEMPOTENCY_KEY_REQUIRED` |
| 401 | `UNAUTHENTICATED` (and API Gateway's `Unauthorized` for a bad token) |
| 403 | `FORBIDDEN` |
| 404 | `NOT_FOUND`, `POINT_NOT_FOUND`, `REQUEST_NOT_FOUND`, `PICKUP_NOT_FOUND`, `STOCK_NOT_FOUND` |
| 405 | `METHOD_NOT_ALLOWED` |
| 409 | `INSUFFICIENT_STOCK`, `REQUEST_QUANTITY_EXCEEDED`, `ITEM_TYPE_MISMATCH`, `REQUEST_CLOSED`, `QUANTITY_BELOW_ALLOCATED`, `CANCELLATION_NOT_ALLOWED`, `INVALID_TRANSITION`, `STATE_CHANGED`, `CLAIM_CONFLICT`, `CONFLICT`, `DATA_INCONSISTENT` |
| 422 | `IDEMPOTENCY_KEY_REUSED` |
| 500 | `INTERNAL_ERROR` |

## Data model

| Table | Key | Contents |
|---|---|---|
| `WinterAidCollectionPoints` | `pointId` (partition), `itemType` (sort) | One `#PROFILE` row per point (name, area, address, contacts, owner) plus one row per item type holding `quantityAvailable`. Each stock count is a single atomic counter. |
| `WinterAidShelterRequests` | `requestId` | Shelter, area, address, item type, `quantityNeeded`, `quantityAllocated`, `quantityDelivered`, `quantityOutstanding`, urgency, `status` (`ACTIVE` or `CLOSED`), owner. The progress label is computed when the response is built. |
| `WinterAidPickups` | `pickupId` | Point, request, item type, quantity, volunteer, status, history, owner IDs of the point and request (copied at claim time, never returned). |
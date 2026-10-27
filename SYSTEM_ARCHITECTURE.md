# System Architecture

> **Project Standard:** This document describes the current architecture of the fitness management platform and acts as the shared reference for all future development.

**Scope:** Current implementation only. Fingerprint integration is not implemented yet; the document defines the boundary and extension points for it.

---

## 1) System Overview

The system is a two-tier web application:

- **Frontend:** React + TypeScript single-page app for operators/admins.
- **Backend:** Node.js + Express + TypeScript REST API.
- **Database:** MySQL, accessed through a shared connection pool.

The platform currently manages:

- Members
- Packages
- Membership assignments
- Check-in records
- Health checks for backend/database readiness

The design keeps the frontend thin and pushes all business rules into backend services.

---

## 2) Architecture Diagram

```text
[Browser / Frontend SPA]
        |
        |  HTTP JSON (REST)
        v
[Express API Layer]
        |
        +--> Member Module
        +--> Package Module
        +--> Membership Module
        +--> Check-in Module
        |
        v
[Service Layer]
        |
        +--> Repository Layer
        +--> MySQL Pool
        |
        v
[MySQL Database]
```

### Current request flow

```text
UI Page -> Route Handler -> Controller -> Service -> Repository -> MySQL
                                   ^
                                   |
                         validation / error mapping
```

---

## 3) Module Catalog

### Backend modules

- `members`
  - Create, update, list, and fetch members
- `packages`
  - Package catalog management
- `memberships`
  - Assign package subscriptions to members
  - Track active/current membership
- `checkins`
  - Preview eligibility
  - Create check-in records
  - List check-in history
- `db`
  - MySQL pool and connection ping
- `config`
  - Environment loading

### Frontend modules / pages

- `DashboardPage` in `frontend/src/App.tsx`
- `MembersPage`
- `PackagesPage`
- `MembershipAssignmentPage`
- `CheckInPage`
- `Reports` placeholder page
- `Settings` placeholder page

---

## 4) Folder Structure

```text
backend/
  src/
    app.ts
    server.ts
    config/
      env.ts
    db/
      mysql.ts
    modules/
      members/
        member.controller.ts
        member.entity.ts
        member.repository.ts
        member.routes.ts
        member.service.ts
        member.types.ts
        member.validation.ts
        index.ts
      packages/
        package.controller.ts
        package.entity.ts
        package.repository.ts
        package.routes.ts
        package.service.ts
        package.types.ts
        package.validation.ts
        index.ts
      memberships/
        membership.controller.ts
        membership.entity.ts
        membership.repository.ts
        membership.routes.ts
        membership.service.ts
        membership.types.ts
        membership.validation.ts
        index.ts
      checkins/
        checkin.controller.ts
        checkin.repository.ts
        checkin.routes.ts
        checkin.service.ts
        checkin.types.ts
        checkin.validation.ts
        index.ts
  tests/
    ...module tests...

frontend/
  src/
    App.tsx
    CheckInPage.tsx
    MembershipAssignmentPage.tsx
    PackagesPage.tsx
    main.tsx
    index.css
    member-form.helpers.ts
  tests/
    ...frontend tests...
```

> Note: build output exists in `backend/dist` and `frontend/dist`, but source-of-truth lives in `src/`.

---

## 5) Service Responsibility

### MemberService

Responsible for:

- Loading members
- Creating members
- Updating members
- Returning a normalized member shape for the UI and other services

Not responsible for:

- Membership eligibility
- Check-in authorization
- Package pricing logic

### PackageService

Responsible for:

- Managing package catalog data
- Reading package definitions used by membership creation

Not responsible for:

- Member status
- Check-in decisions

### MembershipService

Responsible for:

- Creating memberships
- Updating memberships
- Deleting memberships
- Finding current membership for a member
- Deriving expiry/remaining-days/remaining-visits fields

Business rule owned here:

- A member should not have more than one active membership at the same time

### CheckInService

Responsible for:

- Loading member and current membership
- Evaluating check-in eligibility
- Writing check-in history
- Updating last check-in timestamp
- Updating remaining visits when applicable

Business rule owned here:

- Check-in permission is decided only here
- Fingerprint or UI may identify the member, but they do not decide eligibility

### Repository layer

Responsible for:

- SQL queries
- Schema bootstrap / table creation
- Persistence mapping
- Pagination / filtering queries

Not responsible for:

- Business rules
- UI formatting

---

## 6) Business Flow

### Member management flow

1. Operator opens member page
2. Frontend requests member list
3. Backend validates query
4. MemberService reads from repository
5. API returns normalized member data
6. Frontend renders list / details / form

### Membership assignment flow

1. Operator selects member and package
2. Frontend sends membership request
3. MembershipService validates member/package existence
4. MembershipService checks active-membership conflict
5. Repository creates or updates the record
6. Service returns derived membership summary

### Check-in flow

1. Operator searches for a member on the check-in page
2. Frontend loads preview for that member
3. CheckInService loads member + current membership + recent check-ins
4. CheckInService evaluates eligibility
5. If allowed, the service creates a check-in record
6. Remaining visits and last check-in are updated
7. Frontend refreshes preview and history

### Error flow

1. Validation fails or business rule blocks the action
2. Backend returns a typed error response
3. Frontend shows a readable message
4. No partial success is treated as complete success

---

## 7) Identity Flow

The current system identifies a person by **memberId** at the API layer.

### Current identity chain

```text
UI selection / URL / request payload
  -> memberId
  -> MemberService / MembershipService
  -> CheckInService
```

### Identity rules

- `memberId` is the canonical identity inside the application
- `memberCode` is a human-readable business code
- `fullName` is display-only
- `phone` is secondary lookup / verification data

### Fingerprint boundary for future integration

Fingerprint integration must only resolve **identity**.
It must not decide if a user can enter.

Planned chain:

```text
Fingerprint device
  -> FingerprintService
  -> resolved memberId
  -> CheckInService(memberId)
  -> eligibility decision
```

---

## 8) Check-in Flow

### Preview flow

The preview endpoint shows what would happen before creating the record.

1. Frontend requests preview by `memberId`
2. Backend loads member data
3. Backend loads current membership
4. Backend loads recent check-ins
5. Backend evaluates eligibility
6. Frontend renders current status and allowed/blocked reason

### Create flow

1. Frontend submits `memberId` and optional remark
2. Backend re-runs preview/eligibility logic
3. If eligibility fails, API returns a conflict response with reason
4. If eligibility passes, API inserts a check-in row
5. Backend updates remaining visits when relevant
6. Backend updates member last check-in
7. Backend returns created record plus refreshed preview

### Eligibility examples

A check-in can be blocked when:

- Member does not exist
- Member status is `Deleted`
- Member status is `Paused`
- No active membership exists
- Membership is not `Active`
- Membership is expired
- Session-limited package has no visits left

---

## 9) Database Overview

### Current tables in use

- `members`
- `packages`
- `memberships`
- `check_ins`

### Responsibilities by table

#### `members`
Stores master member profile data:

- member code
- first/last name
- phone
- gender
- birth date
- branch
- membership label / display state
- last check-in timestamp
- status flags

#### `packages`
Stores package catalog data:

- package code
- package name
- price
- duration days
- session limit
- unlimited flag
- color / UI metadata

#### `memberships`
Stores member subscription records:

- member id
- package id
- start date
- expiry date
- status
- remaining days
- remaining visits
- remarks

#### `check_ins`
Stores check-in history:

- member id
- membership id
- member snapshot fields
- package snapshot fields
- checked-in timestamp
- status
- remaining visits after check-in
- remark

### Database bootstrap behavior

The backend initializes required schema during startup via service `ensureReady()` calls.

---

## 10) API Overview

All API routes are mounted under `/api/v1`.

### Health

- `GET /api/health`
- `GET /api/health/db`

### Members

- `GET /api/v1/members`
- `GET /api/v1/members/:id`
- `POST /api/v1/members`
- `PUT /api/v1/members/:id`

### Packages

- `GET /api/v1/packages`
- `GET /api/v1/packages/:id`
- `POST /api/v1/packages`
- `PUT /api/v1/packages/:id`
- `DELETE /api/v1/packages/:id`

### Memberships

- `GET /api/v1/memberships`
- `GET /api/v1/memberships/:id`
- `POST /api/v1/memberships`
- `PUT /api/v1/memberships/:id`
- `DELETE /api/v1/memberships/:id`
- `GET /api/v1/members/:memberId/memberships/current`

### Check-ins

- `GET /api/v1/checkins`
  - list history
  - supports query filters: `q`, `memberId`, `page`, `limit`
- `GET /api/v1/checkins/preview/:memberId`
  - load member, current membership, and eligibility preview
- `POST /api/v1/checkins`
  - create a check-in record for a member

### Response style

- Success responses return `{ data: ... }` or `{ data, meta }`
- Errors return `{ error: { code, message, details, requestId } }`

---

## 11) Coding Rules

- Keep business logic in services
- Keep SQL in repositories
- Keep request parsing in validation helpers
- Keep controllers thin
- Keep frontend components focused on rendering + UI events
- Use consistent typed response shapes
- Prefer explicit field mapping over passing raw DB rows to the UI
- Preserve API compatibility when adding fields
- Validate input before touching the database
- Return readable error reasons, not stack traces

---

## 12) Design Principles

### Separation of concerns

Each layer has one job:

- UI = interaction
- Controller = transport
- Service = business rules
- Repository = persistence

### Single source of truth

- `memberId` is the internal identity anchor
- `CheckInService` is the only authority for check-in eligibility
- Current membership comes from membership services, not from the UI

### Defensive design

- Validate before write
- Re-check eligibility at the moment of check-in
- Store history snapshots so past records remain readable even if member data changes later

### Extensibility

- Hardware integration can be added without rewriting business rules
- New access methods can reuse the same `CheckInService`
- New reports can read from `check_ins` without changing the check-in workflow

### Stability

- Frontend should never assume database internals
- Backend should never assume UI state is correct
- API contracts should remain explicit and typed

---

## 13) Future Extension

### Fingerprint integration

Planned extension point:

- Add `DeviceService` for ZKTeco ZK9500 communication
- Add `FingerprintService` for identity resolution only
- Keep `CheckInService(memberId)` as the authorization gate

### Why this boundary matters

This prevents hardware code from leaking into business logic and makes the system easier to test, replace, and scale.

### Other likely future extensions

- QR / barcode check-in
- Face recognition
- Multiple branches and branch-level permissions
- Rich attendance reports
- Offline device sync
- Event logging / audit trails
- Access control rules by membership type

---

## 14) Standard Reference Rule

This document is the canonical architecture reference for the project.

When implementing new features:

- follow these boundaries
- do not bypass service layers
- do not move business rules into UI code
- update this document when the architecture changes materially

---

*Last updated: current codebase state at the time of writing.*

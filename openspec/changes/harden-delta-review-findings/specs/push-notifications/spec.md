## ADDED Requirements

### Requirement: Push Device Id Hidden In The Access Log

The access log SHALL replace the identifier in `/api/push/subscriptions/<id>`, and in any path below it, with `:id`, in the same way as the existing replacements for admin, Chat and Gmail identifiers.

#### Scenario: Device removal logged without the id

- **WHEN** a student sends `DELETE /api/push/subscriptions/<64 hex>`
- **THEN** the access log path is `/api/push/subscriptions/:id`
- **AND** no log line contains the 64-hex id

#### Scenario: Path below the device id

- **WHEN** a request reaches `/api/push/subscriptions/<id>/x`
- **THEN** the access log path is `/api/push/subscriptions/:id/x`

### Requirement: Renewal Repeat Guard

After a renewal in which an item had result `ok`, or whose result is unknown (`502 pergamum_renew_unknown`), the same item SHALL be locked for 30 seconds for that student, counted from the end of the renewal. While a renewal of an item is in progress, the item SHALL also be locked. A renewal request with a locked item SHALL answer 409 `renew_too_soon` without calling Meu Pergamum, even when the other items are not locked. The lock SHALL NOT be set for `pergamum_unavailable`, `pergamum_reconnect` or for an item whose result was not `ok`. The lock SHALL belong to one student: another student with the same item code is not affected. The lock SHALL live only in memory, and an expired entry SHALL be removed. The page SHALL show "Você acabou de renovar esse empréstimo. Espere um pouco para renovar de novo." for `renew_too_soon`.

#### Scenario: Repeated renewal refused

- **GIVEN** a renewal of item X answered 200 with X `ok`
- **WHEN** a renewal request with X is sent within 30 seconds
- **THEN** the response is 409 `renew_too_soon`
- **AND** no renewal request reaches Meu Pergamum

#### Scenario: Request with one locked item

- **GIVEN** item X is locked and item Y is renewable and not locked
- **WHEN** a renewal request with X and Y is sent
- **THEN** the response is 409 `renew_too_soon` and nothing is renewed

#### Scenario: Two requests at the same time

- **GIVEN** item X is renewable and not locked
- **WHEN** two renewal requests with X arrive at the same time
- **THEN** one reaches Meu Pergamum and the other answers 409 `renew_too_soon`

#### Scenario: Lock expires

- **GIVEN** a renewal of item X answered 200 with X `ok`
- **WHEN** 30 seconds have passed and X is still renewable
- **THEN** a renewal request with X reaches Meu Pergamum

#### Scenario: Unknown result locks

- **GIVEN** Meu Pergamum timed out on the renewal of item X
- **WHEN** a renewal request with X is sent within 30 seconds
- **THEN** the response is 409 `renew_too_soon`

#### Scenario: Failure without renewal does not lock

- **GIVEN** a renewal of item X answered `pergamum_unavailable`, or answered 200 with X not `ok`
- **WHEN** a renewal request with X is sent right away
- **THEN** the request reaches Meu Pergamum

#### Scenario: Another student is not affected

- **GIVEN** student A renewed item X with result `ok`
- **WHEN** student B, with a loan of the same item code, asks to renew it
- **THEN** B's request reaches Meu Pergamum
